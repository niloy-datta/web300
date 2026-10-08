package com.shl.operations.documents.vault;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Security containment for Document Vault integrity failures.
 *
 * <p>Containment (quarantine flag + revocation of every download token) and its CRITICAL audit
 * record commit together in an independent {@code REQUIRES_NEW} transaction, so they persist even
 * when the caller's download transaction rolls back. If that atomic commit fails - for example
 * because the audit row cannot be written - containment is re-applied on its own so the document
 * is never left downloadable because of an audit problem, and the failure is rethrown as a
 * {@link SecurityAuditException}. Nothing is swallowed.
 */
@Service
public class DocumentVaultQuarantineService
{

    private static final Logger log = LoggerFactory.getLogger(DocumentVaultQuarantineService.class);

    private final JdbcTemplate db;
    private final DocumentAuditService audit;
    private final TransactionTemplate requiresNew;

    public DocumentVaultQuarantineService(JdbcTemplate db, DocumentAuditService audit, PlatformTransactionManager txManager)
    {
        this.db = db;
        this.audit = audit;
        this.requiresNew = new TransactionTemplate(txManager);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    public void quarantineDocumentDurable(UUID documentId, String reason, String actor, String detail)
    {
        if (documentId == null)
        {
            throw new IllegalArgumentException("Document id is required for quarantine");
        }
        try
        {
            requiresNew.executeWithoutResult(status ->
            {
                applyContainment(documentId, reason);
                audit.record(documentId, actor, "INTEGRITY_BREACH", detail, "CRITICAL");
            });
            log.warn("Document {} quarantined: {}", documentId, reason);
            return;
        } catch (RuntimeException atomicFailure)
        {
            log.error("SECURITY: atomic quarantine + audit commit failed for document {}; re-applying containment alone",
                documentId, atomicFailure);
            try
            {
                requiresNew.executeWithoutResult(status ->
                    applyContainment(documentId, DocumentAuditService.truncate(reason + " [audit persistence failed]", 255)));
            } catch (RuntimeException containmentFailure)
            {
                atomicFailure.addSuppressed(containmentFailure);
                throw new SecurityAuditException(
                    "Quarantine containment and its audit record could not be persisted for document " + documentId,
                    atomicFailure);
            }
            throw new SecurityAuditException(
                "Document " + documentId + " was quarantined but its INTEGRITY_BREACH audit record could not be persisted",
                atomicFailure);
        }
    }

    /** Durable audit that survives a rollback of the caller's transaction. Failures propagate. */
    public void recordAuditDurable(UUID documentId, String actor, String action, String detail)
    {
        String severity = "INTEGRITY_BREACH".equals(action) || "PURGE_FAILED".equals(action) ? "CRITICAL" : "INFO";
        audit.recordDurable(documentId, actor, action, detail, severity);
    }

    private void applyContainment(UUID documentId, String reason)
    {
        db.update("""
            UPDATE document_records
            SET is_quarantined = true,
                quarantine_reason = ?,
                status = 'QUARANTINED',
                updated_at = now(),
                updated_by = 'system'
            WHERE id = ?
            """, DocumentAuditService.truncate(reason, 255), documentId);
        db.update("UPDATE document_access_tokens SET revoked = true WHERE document_id = ?", documentId);
    }
}
