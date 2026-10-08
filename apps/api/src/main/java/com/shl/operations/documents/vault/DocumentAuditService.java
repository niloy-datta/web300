package com.shl.operations.documents.vault;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Single writer for {@code document_audit_logs}. Audit failures are never swallowed:
 *
 * <ul>
 *   <li>{@link #record} joins the caller's transaction, so a business change and its audit row
 *       commit or roll back together - an action can never complete unaudited.</li>
 *   <li>{@link #recordDurable} commits in an independent {@code REQUIRES_NEW} transaction, for
 *       denials and security events that must survive the caller's rollback.</li>
 * </ul>
 *
 * Every failure is logged at ERROR, counted in {@code shl.vault.audit.failures} and rethrown as
 * {@link SecurityAuditException}.
 */
@Service
public class DocumentAuditService
{

    static final int MAX_ACTOR = 80;
    static final int MAX_ACTION = 40;
    static final int MAX_DETAIL = 2000;

    private static final Logger log = LoggerFactory.getLogger(DocumentAuditService.class);

    private final JdbcTemplate db;
    private final TransactionTemplate requiresNew;
    private final ObjectProvider<MeterRegistry> meters;

    public DocumentAuditService(JdbcTemplate db, PlatformTransactionManager txManager, ObjectProvider<MeterRegistry> meters)
    {
        this.db = db;
        this.meters = meters;
        this.requiresNew = new TransactionTemplate(txManager);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /** Writes inside the caller's transaction (or auto-commits when there is none). */
    public void record(UUID documentId, String actor, String action, String detail, String severity)
    {
        try
        {
            insert(documentId, actor, action, detail, severity);
        } catch (RuntimeException e)
        {
            throw failure(documentId, action, false, e);
        }
    }

    /** Commits independently of the caller; survives a rollback of the surrounding transaction. */
    public void recordDurable(UUID documentId, String actor, String action, String detail, String severity)
    {
        try
        {
            requiresNew.executeWithoutResult(status -> insert(documentId, actor, action, detail, severity));
        } catch (RuntimeException e)
        {
            throw failure(documentId, action, true, e);
        }
    }

    void insert(UUID documentId, String actor, String action, String detail, String severity)
    {


        db.update("""
            INSERT INTO document_audit_logs (id, document_id, actor, action, detail, severity, commission_scoped, created_at)
            VALUES (gen_random_uuid(), ?, ?, ?, ?, ?,
                    coalesce((SELECT entity_type = 'COMMISSION' FROM document_records WHERE id = ?), false),
                    now())
            """,
            documentId,
            truncate(actor == null || actor.isBlank() ? "system" : actor, MAX_ACTOR),
            truncate(action, MAX_ACTION),
            truncate(detail, MAX_DETAIL),
            severity == null ? "INFO" : severity,
            documentId);
    }

    private SecurityAuditException failure(UUID documentId, String action, boolean durable, RuntimeException cause)
    {
        meters.ifAvailable(registry -> Counter.builder("shl.vault.audit.failures")
            .description("Document Vault audit records that could not be persisted")
            .tag("action", action == null ? "unknown" : action)
            .tag("durable", Boolean.toString(durable))
            .register(registry)
            .increment());
        log.error("SECURITY AUDIT WRITE FAILED action={} documentId={} durable={}", action, documentId, durable, cause);
        return new SecurityAuditException(
            "Security audit record could not be persisted (action=" + action + ", document=" + documentId + ")", cause);
    }

    static String truncate(String value, int max)
    {
        if (value == null)
        {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max - 3) + "...";
    }
}
