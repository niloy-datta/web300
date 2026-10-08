package com.shl.operations.documents.vault;

import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class DocumentVaultService
{

    private static final Logger log = LoggerFactory.getLogger(DocumentVaultService.class);
    static final String PURGE_RECOVERY_ACTOR = "system:purge-recovery";
    static final int MAX_AUTOMATIC_PURGE_ATTEMPTS = 10;
    /** Advisory lock key shared with scripts/backup-vault-bundle.sh (VAULT_BACKUP_LOCK_KEY). */
    static final long VAULT_BACKUP_LOCK_KEY = 1397247062L;

    private final JdbcTemplate db;
    private final StorageEngine storage;
    private final FileSecurityValidator validator;
    private final DocumentAccessPolicy accessPolicy;
    private final DocumentVaultQuarantineService quarantineService;
    private final DocumentAuditService audit;
    private final TransactionTemplate requiresNew;
    private final long purgeLeaseMinutes;
    private final SecureRandom secureRandom = new SecureRandom();

    public DocumentVaultService(
        JdbcTemplate db,
        StorageEngine storage,
        FileSecurityValidator validator,
        DocumentAccessPolicy accessPolicy,
        DocumentVaultQuarantineService quarantineService,
        DocumentAuditService audit,
        PlatformTransactionManager txManager,
        @Value("${shl.vault.purge-lease-minutes:15}") long purgeLeaseMinutes
    )
    {
        this.db = db;
        this.storage = storage;
        this.validator = validator;
        this.accessPolicy = accessPolicy;
        this.quarantineService = quarantineService;
        this.audit = audit;
        this.requiresNew = new TransactionTemplate(txManager);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.purgeLeaseMinutes = Math.max(1, purgeLeaseMinutes);
    }

    public record FolderRecord(
        UUID id,
        String name,
        UUID parentId,
        String departmentScope,
        String createdBy,
        Instant createdAt
    )
    {}

    public record ShareRecord(
        UUID id,
        UUID documentId,
        String granteeType,
        String granteeId,
        String permissionLevel,
        String grantedBy,
        Instant grantedAt,
        Instant expiresAt,
        boolean revoked
    )
    {}

    public record DocumentRecord(
        UUID id,
        UUID folderId,
        String department,
        String entityType,
        UUID entityId,
        String fileName,
        String storagePath,
        String contentType,
        long sizeBytes,
        String checksumSha256,
        String classification,
        int versionCount,
        boolean isQuarantined,
        String quarantineReason,
        String uploadedBy,
        Instant createdAt,
        Instant updatedAt,
        String updatedBy,
        Instant retentionUntil,
        Instant deletedAt,
        String status
    )
    {}


    public record DocumentDto(
        UUID id,
        UUID folderId,
        String department,
        String entityType,
        UUID entityId,
        String fileName,
        String contentType,
        long sizeBytes,
        String checksumSha256,
        String classification,
        int versionCount,
        boolean isQuarantined,
        String quarantineReason,
        String uploadedBy,
        Instant createdAt,
        Instant updatedAt,
        String updatedBy,
        Instant retentionUntil,
        Instant deletedAt,
        String status
    )
    {
        public static DocumentDto from(DocumentRecord r)
        {
            return new DocumentDto(
                r.id(), r.folderId(), r.department(), r.entityType(), r.entityId(),
                r.fileName(), r.contentType(), r.sizeBytes(), r.checksumSha256(),
                r.classification(), r.versionCount(), r.isQuarantined(), r.quarantineReason(),
                r.uploadedBy(), r.createdAt(), r.updatedAt(), r.updatedBy(), r.retentionUntil(), r.deletedAt(),
                r.status()
            );
        }
    }

    public record DocumentDownload(
        String fileName,
        String contentType,
        long sizeBytes,
        byte[] content
    )
    {}

    public record VersionRecord(
        UUID id,
        UUID documentId,
        int versionNumber,
        String fileName,
        String contentType,
        long sizeBytes,
        String checksumSha256,
        String createdBy,
        Instant createdAt,
        String comment
    )
    {}

    public record DocumentAuditEntry(
        UUID id,
        UUID documentId,
        String actor,
        String action,
        String detail,
        Instant createdAt
    )
    {}

    public record DocumentPage(
        List<DocumentDto> items,
        int page,
        int size,
        long total
    )
    {}

    public record DocumentMetrics(
        long totalDocuments,
        long totalStorageBytes,
        Map<String, Long> byDepartment,
        Map<String, Long> byClassification,
        long totalVersions,
        long totalFolders,
        long totalDownloads,
        long accessDeniedCount
    )
    {}





    public List<FolderRecord> listFolders(String actor, String departmentScope)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);

        String sql = """
            SELECT id, name, parent_id, department_scope, created_by, created_at
            FROM document_folders
            ORDER BY name ASC
            """;
        List<FolderRecord> all = db.query(sql, (rs, rowNum) -> new FolderRecord(
            (UUID) rs.getObject("id"),
            rs.getString("name"),
            (UUID) rs.getObject("parent_id"),
            rs.getString("department_scope"),
            rs.getString("created_by"),
            rs.getTimestamp("created_at").toInstant()
        ));


        return all.stream()
            .filter(f -> accessPolicy.checkFolderAccess(user, f.departmentScope(), DocumentAccessPolicy.FolderAction.READ).allowed())
            .toList();
    }

    @Transactional
    public FolderRecord createFolder(String name, UUID parentId, String departmentScope, String actor)
    {
        if (name == null || name.trim().isEmpty())
        {
            throw new IllegalArgumentException("Folder name cannot be blank");
        }
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        String requestedScope = (departmentScope != null && !departmentScope.isBlank())
            ? departmentScope.trim().toUpperCase(Locale.ROOT)
            : null;

        String effectiveScope = requestedScope != null ? requestedScope : "GLOBAL";

        if (parentId != null)
        {
            FolderRecord parent = getFolder(parentId)
                .orElseThrow(() -> new IllegalArgumentException("Parent folder not found: " + parentId));


            var parentDecision = accessPolicy.checkFolderAccess(user, parent.departmentScope(), DocumentAccessPolicy.FolderAction.CREATE);
            if (!parentDecision.allowed())
            {
                recordDenial(null, actor, "Create folder under parent denied: " + parentDecision.reason());
                throw new SecurityException("Cannot create child folder: parent folder access denied: " + parentDecision.reason());
            }


            if (!"GLOBAL".equalsIgnoreCase(parent.departmentScope()))
            {
                if (requestedScope != null && !requestedScope.equalsIgnoreCase(parent.departmentScope()))
                {
                    throw new IllegalArgumentException("Child folder scope '" + requestedScope + "' conflicts with parent department scope '" + parent.departmentScope() + "'");
                }
                effectiveScope = parent.departmentScope();
            }
        }

        var decision = accessPolicy.checkFolderAccess(user, effectiveScope, DocumentAccessPolicy.FolderAction.CREATE);
        if (!decision.allowed())
        {
            recordDenial(null, actor, "Create folder denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO document_folders (id, name, parent_id, department_scope, created_by)
            VALUES (?, ?, ?, ?, ?)
            """, id, name.trim(), parentId, effectiveScope, actor);

        recordAudit(null, actor, "FOLDER_CREATED", "Created directory '" + name.trim() + "' with scope " + effectiveScope);
        return new FolderRecord(id, name.trim(), parentId, effectiveScope, actor, Instant.now());
    }

    @Transactional
    public FolderRecord renameFolder(UUID folderId, String newName, String actor)
    {
        if (newName == null || newName.trim().isEmpty())
        {
            throw new IllegalArgumentException("Folder name cannot be blank");
        }
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        FolderRecord folder = getFolder(folderId)
            .orElseThrow(() -> new IllegalArgumentException("Folder not found: " + folderId));

        var decision = accessPolicy.checkFolderAccess(user, folder.departmentScope(), DocumentAccessPolicy.FolderAction.UPDATE);
        if (!decision.allowed())
        {
            recordDenial(null, actor, "Rename folder denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        db.update("UPDATE document_folders SET name = ? WHERE id = ?", newName.trim(), folderId);
        recordAudit(null, actor, "FOLDER_RENAMED", "Renamed folder from '" + folder.name() + "' to '" + newName.trim() + "'");
        return new FolderRecord(folder.id(), newName.trim(), folder.parentId(), folder.departmentScope(), folder.createdBy(), folder.createdAt());
    }

    @Transactional
    public void moveFolder(UUID folderId, UUID newParentId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        FolderRecord folder = getFolder(folderId)
            .orElseThrow(() -> new IllegalArgumentException("Folder not found: " + folderId));

        var decision = accessPolicy.checkFolderAccess(user, folder.departmentScope(), DocumentAccessPolicy.FolderAction.UPDATE);
        if (!decision.allowed())
        {
            recordDenial(null, actor, "Move folder denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }


        if (newParentId != null)
        {
            if (newParentId.equals(folderId))
            {
                throw new IllegalArgumentException("Cannot move a folder into itself");
            }

            FolderRecord targetParent = getFolder(newParentId)
                .orElseThrow(() -> new IllegalArgumentException("Target parent folder not found: " + newParentId));


            var targetDecision = accessPolicy.checkFolderAccess(user, targetParent.departmentScope(), DocumentAccessPolicy.FolderAction.UPDATE);
            if (!targetDecision.allowed())
            {
                throw new SecurityException("Cannot move folder: target parent folder access denied: " + targetDecision.reason());
            }



            if (!"GLOBAL".equalsIgnoreCase(targetParent.departmentScope()) &&
                !targetParent.departmentScope().equalsIgnoreCase(folder.departmentScope()))
                {
                throw new SecurityException("Cross-department folder move forbidden: cannot move " + folder.departmentScope() + " folder under " + targetParent.departmentScope() + " parent");
            }


            UUID current = newParentId;
            while (current != null)
            {
                if (current.equals(folderId))
                {
                    throw new IllegalArgumentException("Cannot move a folder into one of its own subfolders (cycle detected)");
                }
                Optional<FolderRecord> parentOpt = getFolder(current);
                current = parentOpt.map(FolderRecord::parentId).orElse(null);
            }
        }

        db.update("UPDATE document_folders SET parent_id = ? WHERE id = ?", newParentId, folderId);
        recordAudit(null, actor, "FOLDER_MOVED", "Moved folder '" + folder.name() + "' to parent " + newParentId);
    }

    @Transactional
    public void deleteFolder(UUID folderId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        FolderRecord folder = getFolder(folderId)
            .orElseThrow(() -> new IllegalArgumentException("Folder not found: " + folderId));

        var decision = accessPolicy.checkFolderAccess(user, folder.departmentScope(), DocumentAccessPolicy.FolderAction.DELETE);
        if (!decision.allowed())
        {
            recordDenial(null, actor, "Delete folder denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        Long activeDocCount = db.queryForObject(
            "SELECT count(*) FROM document_records WHERE folder_id = ? AND deleted_at IS NULL",
            Long.class, folderId
        );
        Long childCount = db.queryForObject(
            "SELECT count(*) FROM document_folders WHERE parent_id = ?",
            Long.class, folderId
        );
        long docCount = activeDocCount != null ? activeDocCount : 0;
        long subfolderCount = childCount != null ? childCount : 0;
        if (docCount > 0)
        {
            throw new IllegalStateException("Cannot delete folder containing " + docCount + " active document(s); move or delete documents first");
        }
        if (subfolderCount > 0)
        {
            throw new IllegalStateException("Cannot delete folder containing " + subfolderCount + " child directories; remove child directories first");
        }

        db.update("DELETE FROM document_folders WHERE id = ?", folderId);
        recordAudit(null, actor, "FOLDER_DELETED", "Deleted folder '" + folder.name() + "' (" + folderId + ")");
    }

    public List<FolderRecord> getFolderBreadcrumbs(UUID folderId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        Optional<FolderRecord> opt = getFolder(folderId);
        if (opt.isEmpty()) return Collections.emptyList();

        FolderRecord target = opt.get();
        var decision = accessPolicy.checkFolderAccess(user, target.departmentScope(), DocumentAccessPolicy.FolderAction.READ);
        if (!decision.allowed())
        {
            recordDenial(null, actor, "Breadcrumb metadata disclosure denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        List<FolderRecord> breadcrumbs = new ArrayList<>();
        UUID current = folderId;
        while (current != null)
        {
            Optional<FolderRecord> folderOpt = getFolder(current);
            if (folderOpt.isEmpty()) break;
            FolderRecord f = folderOpt.get();
            breadcrumbs.add(0, f);
            current = f.parentId();
        }
        return breadcrumbs;
    }

    public List<FolderRecord> getFolderBreadcrumbs(UUID folderId)
    {
        return getFolderBreadcrumbs(folderId, "system");
    }

    public Optional<FolderRecord> getFolder(UUID folderId)
    {
        if (folderId == null) return Optional.empty();
        List<FolderRecord> res = db.query("""
            SELECT id, name, parent_id, department_scope, created_by, created_at
            FROM document_folders WHERE id = ?
            """, (rs, rowNum) -> new FolderRecord(
                (UUID) rs.getObject("id"),
                rs.getString("name"),
                (UUID) rs.getObject("parent_id"),
                rs.getString("department_scope"),
                rs.getString("created_by"),
                rs.getTimestamp("created_at").toInstant()
            ), folderId);
        return res.stream().findFirst();
    }





    public DocumentPage listDocuments(
        UUID folderId,
        String department,
        String entityType,
        UUID entityId,
        String classification,
        String query,
        boolean includeDeleted,
        int page,
        int size,
        String actor
    )
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        if (!user.enabled())
        {
            if ("MISMATCHED".equals(user.role()))
                {
                    throw new SecurityException("Security context authentication does not match principal: " + user.username());
                }
            if ("STALE_SESSION".equals(user.role()))
                {
                    throw new SecurityException("Stale session detected: authority role does not match database record");
                }
            throw new SecurityException("User account is disabled or unauthenticated: " + user.username());
        }

        int safePage = Math.max(1, page);
        int safeSize = Math.min(100, Math.max(1, size));
        int offset = (safePage - 1) * safeSize;

        StringBuilder whereClause = new StringBuilder(" WHERE 1=1 ");
        List<Object> params = new ArrayList<>();

        if (includeDeleted)
            {
                whereClause.append(" AND d.deleted_at IS NOT NULL ");
            }
            else
            {
                whereClause.append(" AND d.deleted_at IS NULL ");
            }

        if (folderId != null)
            {
                whereClause.append(" AND d.folder_id = ? ");
                params.add(folderId);
            }
        if (department != null && !department.isBlank())
        {
            whereClause.append(" AND d.department = ? ");
            params.add(department.trim().toUpperCase(Locale.ROOT));
        }
        if (entityType != null && !entityType.isBlank())
        {
            whereClause.append(" AND d.entity_type = ? ");
            params.add(entityType.trim().toUpperCase(Locale.ROOT));
        }
        if (entityId != null)
        {
            whereClause.append(" AND d.entity_id = ? ");
            params.add(entityId);
        }
        if (classification != null && !classification.isBlank())
        {
            whereClause.append(" AND d.classification = ? ");
            params.add(classification.trim().toUpperCase(Locale.ROOT));
        }
        if (query != null && !query.trim().isEmpty())
        {

            String term = query.trim().toLowerCase(Locale.ROOT)
                .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
            whereClause.append(" AND LOWER(d.file_name) LIKE ? ESCAPE '\\' ");
            params.add("%" + term + "%");
        }

        // Authorization is evaluated by PostgreSQL, so only authorized rows are read, counted and


        DocumentVisibilityQuery.Predicate visible = DocumentVisibilityQuery.forListing(
            user, includeDeleted, accessPolicy.isCommissionAuthorized(user.username()));
        whereClause.append(" AND ").append(visible.sql());
        params.addAll(visible.params());

        Long total = db.queryForObject("SELECT count(*) FROM document_records d" + whereClause, Long.class, params.toArray());

        List<Object> pageParams = new ArrayList<>(params);
        pageParams.add(safeSize);
        pageParams.add(offset);
        List<DocumentRecord> pageRows = db.query("""
            SELECT d.id, d.folder_id, d.department, d.entity_type, d.entity_id, d.file_name,
                   d.storage_path, d.content_type, d.size_bytes, d.checksum_sha256,
                   d.classification, d.version_count, d.is_quarantined, d.quarantine_reason,
                   d.uploaded_by, d.created_at, d.updated_at, d.updated_by, d.retention_until, d.deleted_at,
                   d.status
            FROM document_records d
            """ + whereClause + " ORDER BY d.created_at DESC, d.id DESC LIMIT ? OFFSET ?",
            new DocumentRowMapper(), pageParams.toArray());


        DocumentAccessPolicy.DocumentAction targetAction = includeDeleted
            ? DocumentAccessPolicy.DocumentAction.RESTORE
            : DocumentAccessPolicy.DocumentAction.READ;
        List<DocumentDto> pageItems = new ArrayList<>();
        for (DocumentRecord d : pageRows)
        {
            var decision = accessPolicy.checkDocumentAccess(
                user, d.folderId(), d.department(), d.classification(), d.entityType(),
                d.deletedAt() != null, d.isQuarantined(), d.id(), targetAction);
            if (decision.allowed())
            {
                pageItems.add(DocumentDto.from(d));
            } else
            {
                log.error("SECURITY: listing predicate admitted document {} that the policy denies for {} ({}); row withheld",
                    d.id(), user.username(), decision.reason());
            }
        }

        return new DocumentPage(pageItems, safePage, safeSize, total == null ? 0 : total);
    }

    public Optional<DocumentDto> getDocument(UUID id, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        if (!user.enabled())
        {
            if ("MISMATCHED".equals(user.role()))
            {
                throw new SecurityException("Security context authentication does not match principal: " + user.username());
            }
            if ("STALE_SESSION".equals(user.role()))
            {
                throw new SecurityException("Stale session detected: authority role does not match database record");
            }
            throw new SecurityException("User account is disabled or unauthenticated: " + user.username());
        }

        Optional<DocumentRecord> opt = getInternalRecord(id);
        if (opt.isEmpty()) return Optional.empty();

        DocumentRecord d = opt.get();
        var decision = accessPolicy.checkDocumentAccess(
            user, d.folderId(), d.department(), d.classification(), d.entityType(),
            d.deletedAt() != null, d.isQuarantined(), d.id(), DocumentAccessPolicy.DocumentAction.READ
        );
        if (!decision.allowed())
        {
            recordDenial(d.id(), actor, "Get document denied: " + decision.reason());
            return Optional.empty();
        }
        return Optional.of(DocumentDto.from(d));
    }

    private static final String DOCUMENT_COLUMNS_SQL = """
        SELECT id, folder_id, department, entity_type, entity_id, file_name, storage_path,
               content_type, size_bytes, checksum_sha256, classification, version_count,
               is_quarantined, quarantine_reason, uploaded_by, created_at, updated_at,
               updated_by, retention_until, deleted_at, status
        FROM document_records
        """;

    private Optional<DocumentRecord> getInternalRecord(UUID id)
    {
        return db.query(DOCUMENT_COLUMNS_SQL + " WHERE id = ?", new DocumentRowMapper(), id).stream().findFirst();
    }





    @Transactional
    public DocumentDto uploadDocument(
        String originalFileName,
        String contentType,
        byte[] content,
        UUID folderId,
        String department,
        String entityType,
        UUID entityId,
        String classification,
        String actor
    ) throws IOException
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);

        String safeDept = (department != null && !department.isBlank())
            ? department.trim().toUpperCase(Locale.ROOT)
            : ("GLOBAL".equalsIgnoreCase(user.role()) || user.isManagement() ? "GLOBAL" : user.role());

        String safeClass = (classification != null && !classification.isBlank())
            ? classification.trim().toUpperCase(Locale.ROOT)
            : "INTERNAL";

        String safeEntity = (entityType != null && !entityType.isBlank())
            ? entityType.trim().toUpperCase(Locale.ROOT)
            : "GENERAL";

        var decision = accessPolicy.checkDocumentAccess(
            user, folderId, safeDept, safeClass, safeEntity, false, false, null, DocumentAccessPolicy.DocumentAction.UPLOAD
        );
        if (!decision.allowed())
        {
            recordDenial(null, actor, "Upload document denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }


        if (folderId != null)
        {
            FolderRecord folder = getFolder(folderId)
                .orElseThrow(() -> new IllegalArgumentException("Folder not found: " + folderId));
            var folderDecision = accessPolicy.checkFolderAccess(user, folder.departmentScope(), DocumentAccessPolicy.FolderAction.PLACE_DOCUMENT);
            if (!folderDecision.allowed())
            {
                recordDenial(null, actor, "Upload into folder denied: " + folderDecision.reason());
                throw new SecurityException("Cannot upload document: folder access denied: " + folderDecision.reason());
            }
            if (!"GLOBAL".equalsIgnoreCase(folder.departmentScope()) && !folder.departmentScope().equalsIgnoreCase(safeDept))
            {
                throw new IllegalArgumentException("Document department '" + safeDept + "' conflicts with target folder scope '" + folder.departmentScope() + "'");
            }
            if ("COMMISSION".equalsIgnoreCase(safeEntity) && !"COMMISSION".equalsIgnoreCase(folder.departmentScope()))
            {
                throw new SecurityException("Confidential commission documents can only be placed in commission-scoped folders");
            }
        }


        validateBusinessEntity(safeEntity, entityId);

        validator.validateFile(originalFileName, contentType, content);
        String sanitizedName = validator.sanitizeFileName(originalFileName);
        String checksum = computeSha256(content);

        UUID docId = UUID.randomUUID();
        String relativePath = newStorageKey(docId, 1, sanitizedName);


        storeWithinTransaction(relativePath, content);

        Instant now = Instant.now();
        db.update("""
            INSERT INTO document_records (
                id, folder_id, department, entity_type, entity_id, file_name,
                storage_path, content_type, size_bytes, checksum_sha256,
                classification, version_count, uploaded_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
            """,
            docId, folderId, safeDept, safeEntity, entityId, sanitizedName,
            relativePath, contentType, content.length, checksum,
            safeClass, actor, Timestamp.from(now), Timestamp.from(now)
        );


        db.update("""
            INSERT INTO document_versions (
                id, document_id, version_number, file_name, storage_path,
                content_type, size_bytes, checksum_sha256, created_by, created_at, comment
            ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'Initial version')
            """,
            UUID.randomUUID(), docId, sanitizedName, relativePath,
            contentType, content.length, checksum, actor, Timestamp.from(now)
        );

        recordAudit(docId, actor, "UPLOAD", "Uploaded initial version of '" + sanitizedName + "' (" + content.length + " bytes, SHA-256: " + checksum.substring(0, 12) + "...)");

        return DocumentDto.from(getInternalRecord(docId).orElseThrow());
    }

    /**
     * Unique, immutable storage key. Concurrent writers (even with identical file names and the
     * same version number) can never resolve to the same path, so a binary is never overwritten
     * or deleted by another transaction's cleanup.
     */
    private static String newStorageKey(UUID documentId, int versionNumber, String sanitizedName)
    {
        return "vault/" + Instant.now().toString().substring(0, 10) + "/" + documentId
            + "/v" + versionNumber + "-" + UUID.randomUUID() + "-" + sanitizedName;
    }

    /**
     * Writes the binary and, when a transaction is active, deletes it again if that transaction
     * rolls back (including failures at commit time, which a try/catch around the inserts cannot
     * observe). A failed cleanup is logged as an orphan for reconciliation, never ignored.
     */
    private void storeWithinTransaction(String relativePath, byte[] content) throws IOException
    {
        storage.store(relativePath, content);
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive())
        {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization()
                {
                    @Override
                    public void afterCompletion(int status)
                    {
                        if (status != STATUS_COMMITTED)
                        {
                            try
                            {
                                storage.delete(relativePath);
                            } catch (IOException | RuntimeException e)
                            {
                                log.error("ORPHANED VAULT BINARY: could not remove {} after rollback", relativePath, e);
                            }
                        }
                    }
                });
        }
    }

    @Transactional
    public DocumentDto uploadNewVersion(
        UUID documentId,
        String originalFileName,
        String contentType,
        byte[] content,
        String comment,
        String actor
    ) throws IOException
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        validator.validateFile(originalFileName, contentType, content);

        // Serialize writers on the document row: authorization, lifecycle state and the next

        DocumentRecord doc = db.query(DOCUMENT_COLUMNS_SQL + " WHERE id = ? FOR UPDATE", new DocumentRowMapper(), documentId)
            .stream().findFirst()
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.UPDATE
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "Upload version denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }
        if (!"ACTIVE".equals(doc.status()))
        {
            throw new IllegalStateException("Cannot add a version to a document in lifecycle state " + doc.status());
        }

        String sanitizedName = validator.sanitizeFileName(originalFileName);
        String checksum = computeSha256(content);

        int newVersionNumber = doc.versionCount() + 1;
        String relativePath = newStorageKey(doc.id(), newVersionNumber, sanitizedName);


        storeWithinTransaction(relativePath, content);

        Instant now = Instant.now();

        db.update("""
            INSERT INTO document_versions (
                id, document_id, version_number, file_name, storage_path,
                content_type, size_bytes, checksum_sha256, created_by, created_at, comment
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            UUID.randomUUID(), doc.id(), newVersionNumber, sanitizedName, relativePath,
            contentType, content.length, checksum, actor, Timestamp.from(now),
            comment != null ? comment.trim() : ("Version " + newVersionNumber)
        );


        db.update("""
            UPDATE document_records
            SET file_name = ?, storage_path = ?, content_type = ?, size_bytes = ?,
                checksum_sha256 = ?, version_count = ?, updated_at = ?, updated_by = ?
            WHERE id = ?
            """,
            sanitizedName, relativePath, contentType, content.length,
            checksum, newVersionNumber, Timestamp.from(now), actor, doc.id()
        );

        // Revoke active download tokens since document content changed
        db.update("UPDATE document_access_tokens SET revoked = true WHERE document_id = ?", doc.id());

        recordAudit(doc.id(), actor, "VERSION_UPLOAD", "Uploaded version " + newVersionNumber + " ('" + sanitizedName + "', " + content.length + " bytes)");

        return DocumentDto.from(getInternalRecord(doc.id()).orElseThrow());
    }

    public List<VersionRecord> listVersions(UUID documentId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.READ
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "List versions denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        return db.query("""
            SELECT id, document_id, version_number, file_name, content_type,
                   size_bytes, checksum_sha256, created_by, created_at, comment
            FROM document_versions
            WHERE document_id = ?
            ORDER BY version_number DESC
            """, (rs, rowNum) -> new VersionRecord(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("document_id"),
                rs.getInt("version_number"),
                rs.getString("file_name"),
                rs.getString("content_type"),
                rs.getLong("size_bytes"),
                rs.getString("checksum_sha256"),
                rs.getString("created_by"),
                rs.getTimestamp("created_at").toInstant(),
                rs.getString("comment")
            ), documentId);
    }


    // Secure Download Token Lifecycle (Hashed & Atomic)


    @Transactional
    public String generateDownloadToken(UUID documentId, Integer versionNumber, int expiryMinutes, boolean singleUse, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.DOWNLOAD
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "Download token issuance denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        UUID versionId = null;
        if (versionNumber != null)
        {
            List<UUID> versionIds = db.query(
                "SELECT id FROM document_versions WHERE document_id = ? AND version_number = ?",
                (rs, rowNum) -> (UUID) rs.getObject("id"),
                doc.id(), versionNumber
            );
            if (versionIds.isEmpty())
            {
                throw new IllegalArgumentException("Version " + versionNumber + " does not exist for document " + doc.id());
            }
            versionId = versionIds.get(0);
        }

        // 32-byte crypto random bearer token (64 hex characters)
        byte[] raw = new byte[32];
        secureRandom.nextBytes(raw);
        String rawToken = HexFormat.of().formatHex(raw);
        String tokenHash = computeSha256(rawToken.getBytes(java.nio.charset.StandardCharsets.UTF_8));

        int safeExpiry = Math.max(1, Math.min(60, expiryMinutes));
        Instant expiresAt = Instant.now().plus(safeExpiry, ChronoUnit.MINUTES);

        // Hash-only persistence: raw bearer token is never persisted in database
        db.update("""
            INSERT INTO document_access_tokens (
                token_hash, document_id, version_id, issued_to,
                expires_at, used, is_single_use, created_at
            ) VALUES (?, ?, ?, ?, ?, false, ?, now())
            """,
            tokenHash, doc.id(), versionId, actor,
            Timestamp.from(expiresAt), singleUse
        );

        recordAudit(doc.id(), actor, "TOKEN_GENERATED", "Issued download token (expires in " + safeExpiry + "m, single-use: " + singleUse + ")");
        return rawToken;
    }

    @Transactional
    public DocumentDownload retrieveByToken(String rawToken) throws IOException
    {
        if (rawToken == null || rawToken.isBlank())
        {
            throw new IllegalArgumentException("Bearer download token is required");
        }

        String tokenHash = computeSha256(rawToken.getBytes(java.nio.charset.StandardCharsets.UTF_8));

        // 1. Inspect token state first without taking an exclusive row-level lock during disk IO
        List<Map<String, Object>> existing = db.queryForList("""
            SELECT document_id, version_id, issued_to, is_single_use, used, revoked, expires_at
            FROM document_access_tokens
            WHERE token_hash = ?
            """, tokenHash);

        if (existing.isEmpty())
        {
            throw new IllegalArgumentException("Invalid or unrecognized download token");
        }

        Map<String, Object> tokenRow = existing.get(0);
        if (Boolean.TRUE.equals(tokenRow.get("revoked")))
        {
            throw new IllegalStateException("Download authorization was revoked");
        }
        if (Boolean.TRUE.equals(tokenRow.get("used")) && Boolean.TRUE.equals(tokenRow.get("is_single_use")))
        {
            throw new IllegalStateException("One-time download token has already been consumed");
        }
        Timestamp exp = (Timestamp) tokenRow.get("expires_at");
        if (exp != null && exp.toInstant().isBefore(Instant.now()))
        {
            throw new IllegalStateException("Download token has expired");
        }

        UUID docId = (UUID) tokenRow.get("document_id");
        UUID versionId = (UUID) tokenRow.get("version_id");
        String issuedTo = (String) tokenRow.get("issued_to");

        DocumentRecord doc = getInternalRecord(docId)
            .orElseThrow(() -> new IllegalStateException("Associated document was permanently removed"));

        if (doc.deletedAt() != null)
        {
            throw new IllegalStateException("Associated document has been soft-deleted");
        }
        if (doc.isQuarantined())
        {
            throw new SecurityException("Document is quarantined for security investigation");
        }
        if (!"ACTIVE".equals(doc.status()))
        {
            throw new IllegalStateException("Document is not available for download (lifecycle state " + doc.status() + ")");
        }

        // A bearer token is not a standing grant: re-authorize the issuer against CURRENT database

        DocumentAccessPolicy.UserContext issuer = accessPolicy.resolvePersistedUser(issuedTo);
        var issuerDecision = accessPolicy.checkDocumentAccess(
            issuer, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            false, false, doc.id(), DocumentAccessPolicy.DocumentAction.DOWNLOAD
        );
        if (!issuerDecision.allowed())
        {
            recordDenial(doc.id(), issuedTo, "Token download denied; issuer no longer authorized: " + issuerDecision.reason());
            throw new SecurityException("Download authorization is no longer valid for this token");
        }

        String filePath = doc.storagePath();
        String fileName = doc.fileName();
        String contentType = doc.contentType();
        String expectedChecksum = doc.checksumSha256();

        if (versionId != null)
        {
            List<Map<String, Object>> vRows = db.queryForList(
                "SELECT storage_path, file_name, content_type, checksum_sha256 FROM document_versions WHERE id = ? AND document_id = ?",
                versionId, doc.id()
            );
            if (vRows.isEmpty())
            {
                throw new IllegalStateException("Requested document version no longer exists");
            }
            Map<String, Object> vr = vRows.get(0);
            filePath = (String) vr.get("storage_path");
            fileName = (String) vr.get("file_name");
            contentType = (String) vr.get("content_type");
            expectedChecksum = (String) vr.get("checksum_sha256");
        }

        byte[] content = storage.retrieve(filePath);


        String actualChecksum = computeSha256(content);
        if (!actualChecksum.equalsIgnoreCase(expectedChecksum))
        {

            // This transaction holds no row locks on the document or its tokens at this point.
            SecurityException integrityFailure =
                new SecurityException("Cryptographic integrity failure: file content was modified on disk");
            try
            {
                quarantineService.quarantineDocumentDurable(
                    doc.id(),
                    "SHA-256 integrity mismatch",
                    "system",
                    "Document failed SHA-256 verification (stored: " + expectedChecksum + ", actual: " + actualChecksum + "); durably quarantined"
                );
            } catch (SecurityAuditException auditFailure)
            {
                // Already logged at ERROR and counted; keep it attached to the security failure.
                integrityFailure.addSuppressed(auditFailure);
            }
            throw integrityFailure;
        }


        List<Map<String, Object>> consumedRows = db.queryForList("""
            UPDATE document_access_tokens
            SET used = true, used_at = now()
            WHERE token_hash = ?
              AND (used = false OR is_single_use = false)
              AND revoked = false
              AND expires_at > now()
            RETURNING document_id
            """, tokenHash);

        if (consumedRows.isEmpty())
        {
            // Race condition: another concurrent thread consumed this single-use token in parallel
            throw new IllegalStateException("One-time download token has already been consumed");
        }

        recordAudit(doc.id(), issuedTo, "DOWNLOAD", "Downloaded '" + fileName + "' (" + content.length + " bytes) using access token");
        return new DocumentDownload(fileName, contentType, content.length, content);
    }





    @Transactional
    public void deleteDocument(UUID documentId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.DELETE
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "Delete document denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        int moved = db.update("""
            UPDATE document_records
            SET status = 'DELETED', deleted_at = now(), updated_at = now(), updated_by = ?
            WHERE id = ? AND status = 'ACTIVE'
            """, actor, doc.id());
        if (moved != 1)
        {
            throw new IllegalStateException("Document cannot be deleted from lifecycle state " + doc.status());
        }
        db.update("UPDATE document_access_tokens SET revoked = true WHERE document_id = ?", doc.id());
        recordAudit(doc.id(), actor, "DELETE", "Soft-deleted document '" + doc.fileName() + "'");
    }

    @Transactional
    public DocumentDto restoreDocument(UUID documentId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.RESTORE
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "Restore document denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }


        int restored = db.update("""
            UPDATE document_records
            SET status = 'ACTIVE', deleted_at = NULL, updated_at = now(), updated_by = ?
            WHERE id = ? AND status = 'DELETED'
            """, actor, doc.id());
        if (restored != 1)
        {
            throw new IllegalStateException("Document cannot be restored from lifecycle state " + doc.status()
                + "; permanent deletion may be in progress");
        }
        recordAudit(doc.id(), actor, "RESTORE", "Restored document '" + doc.fileName() + "' from trash");
        return DocumentDto.from(getInternalRecord(doc.id()).orElseThrow());
    }

    /** Binaries to remove, captured when a purge is claimed. */
    record PurgeClaim(UUID documentId, String fileName, String requestedBy, int attempt, List<String> paths)
    {}

    /**
     * Permanently purges a soft-deleted document through an explicit, crash-safe lifecycle.
     * PostgreSQL cannot roll back filesystem deletes, so the database never claims more than the
     * filesystem has done:
     *
     * <ol>
     *   <li><b>Claim</b> (own committed transaction, row locked): authorize, enforce retention and
     *       the DELETED/PURGE_FAILED precondition, move to {@code PURGING}, audit.</li>
     *   <li><b>Delete binaries</b> outside any transaction. {@code deleteIfExists} is idempotent, so
     *       repeating this after a crash or partial failure is safe.</li>
     *   <li><b>Finalize</b> (own committed transaction): every binary gone -> audit and delete the
     *       row; otherwise -> {@code PURGE_FAILED} with the error, retryable.</li>
     * </ol>
     *
     * A crash after the claim leaves the row in {@code PURGING}; {@link #recoverInterruptedPurges()}
     * resumes it once the lease expires. Restore is impossible once a purge has been claimed.
     */
    public void permanentlyDeleteDocument(UUID documentId, String actor) throws IOException
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        PurgeClaim claim = claimPurge(documentId, user, actor, false);
        executePurge(claim, actor);
    }

    /**
     * Resumes purges interrupted by a crash (PURGING past its lease) or left in PURGE_FAILED.
     * Authorization is re-evaluated against the ORIGINAL requester's current database state, and
     * retention is re-checked, so recovery can never purge what that user could not purge today.
     */
    public int recoverInterruptedPurges()
    {
        List<UUID> pending = db.queryForList("""
            SELECT id FROM document_records
            WHERE (status = 'PURGE_FAILED'
                   OR (status = 'PURGING' AND purge_requested_at < now() - make_interval(mins => ?)))
              AND purge_attempts < ?
            ORDER BY purge_requested_at
            LIMIT 100
            """, UUID.class, (int) purgeLeaseMinutes, MAX_AUTOMATIC_PURGE_ATTEMPTS);
        int completed = 0;
        for (UUID id : pending)
        {
            try
            {
                String requester = db.queryForObject(
                    "SELECT purge_requested_by FROM document_records WHERE id = ?", String.class, id);
                PurgeClaim claim = claimPurge(id, accessPolicy.resolvePersistedUser(requester), PURGE_RECOVERY_ACTOR, true);
                executePurge(claim, PURGE_RECOVERY_ACTOR);
                completed++;
            } catch (EmptyResultDataAccessException | IllegalArgumentException alreadyGone)
            {
                log.info("Purge recovery: document {} no longer exists", id);
            } catch (Exception e)
            {


                log.error("Purge recovery attempt failed for document {}", id, e);
            }
        }
        return completed;
    }

    /** Either a claim, or the reason it was refused (thrown only after the claim transaction commits). */
    private record ClaimOutcome(PurgeClaim claim, RuntimeException rejection)
    {
        static ClaimOutcome rejected(RuntimeException rejection)
        {
            return new ClaimOutcome(null, rejection);
        }
    }

    private PurgeClaim claimPurge(UUID documentId, DocumentAccessPolicy.UserContext user, String actor, boolean recovery)
    {
        ClaimOutcome outcome = requiresNew.execute(status -> claimPurgeLocked(documentId, user, actor, recovery));
        if (outcome == null || outcome.rejection() != null)
        {
            throw outcome == null ? new IllegalStateException("Purge claim returned no outcome") : outcome.rejection();
        }
        return outcome.claim();
    }

    /**
     * Runs inside the claim transaction holding the row lock. Rejections are returned rather than
     * thrown so that recovery's PURGE_FAILED bookkeeping commits with this transaction; nesting
     * another transaction on the locked row would self-deadlock.
     */
    private ClaimOutcome claimPurgeLocked(UUID documentId, DocumentAccessPolicy.UserContext user, String actor, boolean recovery)
    {
        DocumentRecord doc = db.query(DOCUMENT_COLUMNS_SQL + " WHERE id = ? FOR UPDATE", new DocumentRowMapper(), documentId)
            .stream().findFirst().orElse(null);
        if (doc == null)
        {
            return ClaimOutcome.rejected(new IllegalArgumentException("Document not found: " + documentId));
        }

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.PERMANENT_DELETE
        );
        if (!decision.allowed())
        {


            recordDenial(doc.id(), user.username(),
                (recovery ? "Purge recovery denied for original requester: " : "Permanent delete denied: ") + decision.reason());
            if (recovery)
            {
                markPurgeFailed(doc.id(), "Original requester is no longer authorized: " + decision.reason(), true);
            }
            return ClaimOutcome.rejected(new SecurityException(decision.reason()));
        }

        switch (doc.status())
        {
            case "DELETED", "PURGE_FAILED" ->
            { }
            case "PURGING" ->
            {
                if (!recovery && !purgeLeaseExpired(doc.id()))
                {
                    return ClaimOutcome.rejected(
                        new IllegalStateException("Permanent deletion is already in progress for this document"));
                }
            }
            default ->
            {
                return ClaimOutcome.rejected(new IllegalStateException(
                    "Document must be in trash before permanent deletion (current lifecycle state " + doc.status() + ")"));
            }
        }

        if (doc.retentionUntil() != null && doc.retentionUntil().isAfter(Instant.now()))
        {
            String reason = "Document cannot be purged before retention policy date (Document retention policy active until: "
                + doc.retentionUntil() + ")";
            if (recovery)
            {
                markPurgeFailed(doc.id(), reason, true);
            }
            return ClaimOutcome.rejected(new IllegalStateException(reason));
        }

        // purge_requested_by is the most recent AUTHORIZED requester; recovery re-authorizes as them.
        db.update("""
            UPDATE document_records
            SET status = 'PURGING',
                purge_requested_at = now(),
                purge_requested_by = ?,
                purge_attempts = purge_attempts + 1,
                purge_last_error = NULL,
                updated_at = now(),
                updated_by = ?
            WHERE id = ?
            """, user.username(), actor, doc.id());
        db.update("UPDATE document_access_tokens SET revoked = true WHERE document_id = ?", doc.id());

        Integer attempt = db.queryForObject("SELECT purge_attempts FROM document_records WHERE id = ?", Integer.class, doc.id());


        List<String> paths = db.queryForList("""
            SELECT DISTINCT p.path FROM (
                SELECT storage_path AS path FROM document_versions WHERE document_id = ?
                UNION SELECT storage_path FROM document_records WHERE id = ?
            ) p
            WHERE p.path IS NOT NULL AND p.path <> ''
              AND NOT EXISTS (SELECT 1 FROM document_versions v WHERE v.storage_path = p.path AND v.document_id <> ?)
              AND NOT EXISTS (SELECT 1 FROM document_records r WHERE r.storage_path = p.path AND r.id <> ?)
            ORDER BY p.path
            """, String.class, doc.id(), doc.id(), doc.id(), doc.id());

        recordAudit(doc.id(), actor, "PURGE_STARTED",
            "Permanent purge attempt " + attempt + " claimed for '" + doc.fileName() + "' (" + paths.size() + " binaries)");
        return new ClaimOutcome(
            new PurgeClaim(doc.id(), doc.fileName(), user.username(), attempt == null ? 1 : attempt, paths), null);
    }

    private void executePurge(PurgeClaim claim, String actor) throws IOException
    {
        List<String> failedPaths = new ArrayList<>();
        IOException[] errorHolder = {null};



        Boolean coordinated = requiresNew.execute(status ->
        {
            Boolean acquired = db.queryForObject(
                "SELECT pg_try_advisory_xact_lock_shared(?)", Boolean.class, VAULT_BACKUP_LOCK_KEY);
            if (!Boolean.TRUE.equals(acquired))
            {
                return false;
            }
            for (String path : claim.paths())
            {
                try
                {
                    storage.delete(path);
                } catch (IOException | RuntimeException e)
                {
                    failedPaths.add(path);
                    if (errorHolder[0] == null)
                    {
                        errorHolder[0] = e instanceof IOException io ? io : new IOException(e.getMessage(), e);
                    }
                }
            }
            return true;
        });
        if (!Boolean.TRUE.equals(coordinated))
        {
            deferPurgeDuringBackup(claim, actor);
            throw new IllegalStateException(
                "A vault backup is in progress; permanent deletion was deferred and will resume automatically");
        }
        IOException firstError = errorHolder[0];

        if (!failedPaths.isEmpty())
        {
            String error = "Failed to delete " + failedPaths.size() + " of " + claim.paths().size()
                + " binaries on attempt " + claim.attempt() + ": " + firstError.getMessage();
            IOException failure = new IOException("Permanent purge of document " + claim.documentId()
                + " did not complete; it remains in PURGE_FAILED state and can be retried", firstError);
            try
            {
                requiresNew.executeWithoutResult(status ->
                {
                    markPurgeFailed(claim.documentId(), error, false);
                    audit.record(claim.documentId(), actor, "PURGE_FAILED", error + "; paths=" + failedPaths, "CRITICAL");
                });
            } catch (RuntimeException stateFailure)
            {

                log.error("Could not record PURGE_FAILED for document {}", claim.documentId(), stateFailure);
                failure.addSuppressed(stateFailure);
            }
            throw failure;
        }

        requiresNew.executeWithoutResult(status ->
        {

            recordAudit(claim.documentId(), actor, "PERMANENT_DELETE",
                "Permanently purged document '" + claim.fileName() + "' and " + claim.paths().size()
                    + " binaries (requested by " + claim.requestedBy() + ", attempt " + claim.attempt() + ")");
            int deleted = db.update("DELETE FROM document_records WHERE id = ? AND status = 'PURGING'", claim.documentId());
            if (deleted != 1)
            {
                throw new IllegalStateException("Purge claim for document " + claim.documentId() + " was lost before finalization");
            }
        });
    }

    /**
     * A purge that meets a running backup deletes nothing: it is parked as PURGE_FAILED without
     * consuming an automatic attempt, audited, and completed later by the recovery job.
     */
    private void deferPurgeDuringBackup(PurgeClaim claim, String actor)
    {
        requiresNew.executeWithoutResult(status ->
        {
            markPurgeFailed(claim.documentId(), "Deferred: a vault backup was in progress; no binary was deleted", false);
            db.update("UPDATE document_records SET purge_attempts = greatest(purge_attempts - 1, 0) WHERE id = ?",
                claim.documentId());
            recordAudit(claim.documentId(), actor, "PURGE_DEFERRED",
                "Permanent purge deferred because a vault backup holds the coordination lock");
        });
    }

    private void markPurgeFailed(UUID documentId, String error, boolean incrementAttempts)
    {
        db.update("""
            UPDATE document_records
            SET status = 'PURGE_FAILED',
                purge_last_error = ?,
                purge_attempts = purge_attempts + ?,
                updated_at = now()
            WHERE id = ? AND status IN ('PURGING', 'PURGE_FAILED')
            """, DocumentAuditService.truncate(error, 1000), incrementAttempts ? 1 : 0, documentId);
    }

    private boolean purgeLeaseExpired(UUID documentId)
    {
        Boolean expired = db.queryForObject("""
            SELECT purge_requested_at IS NULL OR purge_requested_at < now() - make_interval(mins => ?)
            FROM document_records WHERE id = ?
            """, Boolean.class, (int) purgeLeaseMinutes, documentId);
        return Boolean.TRUE.equals(expired);
    }

    @Transactional
    public void moveDocument(UUID documentId, UUID newFolderId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.UPDATE
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "Move document denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        if (newFolderId != null)
        {
            FolderRecord folder = getFolder(newFolderId)
                .orElseThrow(() -> new IllegalArgumentException("Target folder not found: " + newFolderId));
            var folderDecision = accessPolicy.checkFolderAccess(user, folder.departmentScope(), DocumentAccessPolicy.FolderAction.PLACE_DOCUMENT);
            if (!folderDecision.allowed())
            {
                recordDenial(doc.id(), actor, "Move into folder denied: " + folderDecision.reason());
                throw new SecurityException("Cannot move document to folder outside department authority: " + folderDecision.reason());
            }

            if (!"GLOBAL".equalsIgnoreCase(folder.departmentScope()) && !folder.departmentScope().equalsIgnoreCase(doc.department()))
            {
                throw new SecurityException("Cross-department document move forbidden: cannot move " + doc.department() + " document into " + folder.departmentScope() + " folder");
            }
            if ("COMMISSION".equalsIgnoreCase(doc.entityType()) && !"COMMISSION".equalsIgnoreCase(folder.departmentScope()))
            {
                throw new SecurityException("Confidential commission documents can only be placed in commission-scoped folders");
            }
        }

        db.update("UPDATE document_records SET folder_id = ?, updated_at = now(), updated_by = ? WHERE id = ?", newFolderId, actor, doc.id());
        recordAudit(doc.id(), actor, "MOVE", "Moved document to folder " + newFolderId);
    }

    @Transactional
    public void shareDocument(UUID documentId, String granteeType, String granteeId, String permissionLevel, Integer expiryDays, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        String safeType = granteeType != null ? granteeType.trim().toUpperCase(Locale.ROOT) : "";
        if (!List.of("USER", "DEPARTMENT", "ROLE").contains(safeType))
        {
            throw new IllegalArgumentException("Invalid grantee type: " + granteeType);
        }
        if (granteeId == null || granteeId.trim().isBlank())
        {
            throw new IllegalArgumentException("Grantee ID cannot be blank");
        }
        String safeLevel = permissionLevel != null ? permissionLevel.trim().toUpperCase(Locale.ROOT) : "VIEW";
        if (!List.of("VIEW", "DOWNLOAD", "EDIT", "ADMIN").contains(safeLevel))
        {
            throw new IllegalArgumentException("Invalid permission level: " + permissionLevel);
        }


        validateSharePrivilegeEscalation(user, doc, safeLevel);

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.SHARE
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "Share document denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        // Strict Commission Boundary: commission documents can ONLY be shared with authorized commission members
        if ("COMMISSION".equalsIgnoreCase(doc.entityType()))
        {
            if (!"USER".equals(safeType))
            {
                throw new SecurityException("Confidential commission documents can only be shared with specific authorized individuals");
            }
            if (!accessPolicy.isCommissionAuthorized(granteeId.trim()))
            {
                throw new SecurityException("Cannot share confidential commission document with unauthorized individual: " + granteeId);
            }
        }


        if ("FINANCE".equalsIgnoreCase(doc.department()) && ("CONFIDENTIAL".equalsIgnoreCase(doc.classification()) || "RESTRICTED".equalsIgnoreCase(doc.classification())))
        {
            if (!user.isManagement() && !"FINANCE".equalsIgnoreCase(user.role()))
            {
                throw new SecurityException("Cross-department sharing of confidential finance documents requires Finance department authority or Management");
            }
        }

        int days = (expiryDays != null && expiryDays > 0) ? Math.min(365, expiryDays) : 30;
        Instant expiresAt = Instant.now().plus(days, ChronoUnit.DAYS);

        db.update("""
            INSERT INTO document_shares (
                id, document_id, grantee_type, grantee_id, permission_level,
                granted_by, granted_at, expires_at, revoked
            ) VALUES (?, ?, ?, ?, ?, ?, now(), ?, false)
            """,
            UUID.randomUUID(), doc.id(), safeType, granteeId.trim(),
            safeLevel, actor, Timestamp.from(expiresAt)
        );

        recordAudit(doc.id(), actor, "SHARE", "Shared document with " + safeType + ":" + granteeId.trim() + " (" + safeLevel + ", expires in " + days + "d)");
    }

    private String getHighestPermissionLevel(DocumentAccessPolicy.UserContext user, DocumentRecord doc)
    {
        if (user.isAdmin() || user.isManagement())
        {
            return "ADMIN";
        }


        List<String> shareLevels = db.queryForList("""
            SELECT permission_level FROM document_shares
            WHERE document_id = ? AND revoked = false
              AND (expires_at IS NULL OR expires_at > now())
              AND (
                (grantee_type = 'USER' AND lower(grantee_id) = ?)
                OR (grantee_type = 'DEPARTMENT' AND upper(grantee_id) = ?)
                OR (grantee_type = 'ROLE' AND upper(grantee_id) = ?)
              )
            """, String.class, doc.id(), user.username().toLowerCase(Locale.ROOT), user.role(), user.role());

        if (shareLevels.contains("ADMIN")) return "ADMIN";
        if (shareLevels.contains("EDIT")) return "EDIT";
        if (shareLevels.contains("DOWNLOAD")) return "DOWNLOAD";
        if (shareLevels.contains("VIEW")) return "VIEW";


        var canAdmin = accessPolicy.checkDocumentAccess(user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.DELETE);
        if (canAdmin.allowed())
        {
            return "ADMIN";
        }
        var canEdit = accessPolicy.checkDocumentAccess(user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.UPDATE);
        if (canEdit.allowed())
        {
            return "EDIT";
        }
        var canDownload = accessPolicy.checkDocumentAccess(user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.DOWNLOAD);
        if (canDownload.allowed())
        {
            return "DOWNLOAD";
        }
        var canRead = accessPolicy.checkDocumentAccess(user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.READ);
        if (canRead.allowed())
        {
            return "VIEW";
        }
        return "NONE";
    }

    private void validateSharePrivilegeEscalation(DocumentAccessPolicy.UserContext user, DocumentRecord doc, String requestedLevel)
    {
        if (user.isManagement() || user.isAdmin())
        {
            return;
        }

        if ("ADMIN".equals(requestedLevel))
        {
            throw new SecurityException("Cannot grant ADMIN level: requires administrative privileges");
        }

        String grantorLevel = getHighestPermissionLevel(user, doc);
        if ("NONE".equals(grantorLevel))
        {
            throw new SecurityException("Cannot share document without having read permissions on this document");
        }

        int requestedRank = switch (requestedLevel)
        {
            case "ADMIN" -> 4;
            case "EDIT" -> 3;
            case "DOWNLOAD" -> 2;
            case "VIEW" -> 1;
            default -> 0;
        };

        int grantorRank = switch (grantorLevel)
        {
            case "ADMIN" -> 4;
            case "EDIT" -> 3;
            case "DOWNLOAD" -> 2;
            case "VIEW" -> 1;
            default -> 0;
        };

        if (grantorRank < 3)
        {
            throw new SecurityException("Cannot share document: grantor only has " + grantorLevel + " access; sharing requires at least EDIT or ADMIN authority");
        }

        if (requestedRank > grantorRank)
        {
            if ("ADMIN".equals(requestedLevel))
            {
                throw new SecurityException("Cannot grant ADMIN level: grantor only has " + grantorLevel);
            }
            throw new SecurityException("Cannot grant permission level " + requestedLevel + ": grantor only has " + grantorLevel);
        }
    }

    public List<ShareRecord> listShares(UUID documentId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.READ
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "List shares denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        return db.query("""
            SELECT id, document_id, grantee_type, grantee_id, permission_level,
                   granted_by, granted_at, expires_at, revoked
            FROM document_shares
            WHERE document_id = ?
            ORDER BY granted_at DESC
            """, (rs, rowNum) -> new ShareRecord(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("document_id"),
                rs.getString("grantee_type"),
                rs.getString("grantee_id"),
                rs.getString("permission_level"),
                rs.getString("granted_by"),
                rs.getTimestamp("granted_at").toInstant(),
                rs.getTimestamp("expires_at") != null ? rs.getTimestamp("expires_at").toInstant() : null,
                rs.getBoolean("revoked")
            ), documentId);
    }

    @Transactional
    public void revokeShare(UUID documentId, UUID shareId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        DocumentRecord doc = getInternalRecord(documentId)
            .orElseThrow(() -> new IllegalArgumentException("Document not found: " + documentId));

        var decision = accessPolicy.checkDocumentAccess(
            user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
            doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.SHARE
        );
        if (!decision.allowed())
        {
            recordDenial(doc.id(), actor, "Revoke share denied: " + decision.reason());
            throw new SecurityException(decision.reason());
        }

        int updated = db.update("""
            UPDATE document_shares
            SET revoked = true
            WHERE id = ? AND document_id = ?
            """, shareId, documentId);

        if (updated > 0)
        {
            recordAudit(doc.id(), actor, "SHARE_REVOKED", "Revoked document share " + shareId);
        }
    }





    public List<DocumentAuditEntry> getAuditLogs(UUID documentId, String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        if (!user.enabled())
        {
            throw new SecurityException("User account is disabled or unauthenticated: " + user.username());
        }

        // authorized commission members - never to IT administrators or management by role alone.
        boolean commissionReader = accessPolicy.isCommissionAuthorized(user.username());

        if (documentId != null)
        {
            Optional<DocumentRecord> docOpt = getInternalRecord(documentId);
            if (docOpt.isPresent())
            {
                DocumentRecord doc = docOpt.get();
                var decision = accessPolicy.checkDocumentAccess(
                    user, doc.folderId(), doc.department(), doc.classification(), doc.entityType(),
                    doc.deletedAt() != null, doc.isQuarantined(), doc.id(), DocumentAccessPolicy.DocumentAction.AUDIT_READ
                );
                if (!decision.allowed())
                {
                    recordDenial(doc.id(), actor, "Audit log read denied: " + decision.reason());
                    throw new SecurityException(decision.reason());
                }
            } else if (!user.isManagement() && !user.isAdmin())
            {

                throw new SecurityException("Audit trail of a purged document requires management or admin authority");
            }
            return db.query("""
                SELECT id, document_id, actor, action, detail, created_at
                FROM document_audit_logs
                WHERE document_id = ? AND ((commission_scoped = false AND provenance_unverified = false) OR ?)
                ORDER BY created_at DESC LIMIT 100
                """, new AuditRowMapper(), documentId, commissionReader);
        }


        if (!user.isManagement() && !user.isAdmin())
        {
            throw new SecurityException("Global document audit log requires management or admin authority");
        }
        return db.query("""
            SELECT id, document_id, actor, action, detail, created_at
            FROM document_audit_logs
            WHERE (commission_scoped = false AND provenance_unverified = false) OR ?
            ORDER BY created_at DESC LIMIT 100
            """, new AuditRowMapper(), commissionReader);
    }

    public DocumentMetrics getMetrics(String actor)
    {
        DocumentAccessPolicy.UserContext user = accessPolicy.resolveUser(actor);
        if (!user.enabled() || (!user.isManagement() && !user.isAdmin()))
        {
            throw new SecurityException("Document metrics require management or admin authority");
        }


        boolean commission = accessPolicy.isCommissionAuthorized(user.username());
        String scope = " AND (entity_type <> 'COMMISSION' OR " + commission + ")";
        String auditScope = " AND ((commission_scoped = false AND provenance_unverified = false) OR " + commission + ")";

        Long totalDocs = db.queryForObject("SELECT count(*) FROM document_records WHERE deleted_at IS NULL" + scope, Long.class);
        Long totalBytes = db.queryForObject("SELECT coalesce(sum(size_bytes), 0) FROM document_records WHERE deleted_at IS NULL" + scope, Long.class);
        Long totalVers = db.queryForObject("""
            SELECT count(*) FROM document_versions v JOIN document_records d ON d.id = v.document_id
            WHERE (d.entity_type <> 'COMMISSION' OR %s)
            """.formatted(commission), Long.class);
        Long totalFolds = db.queryForObject(
            "SELECT count(*) FROM document_folders WHERE (upper(department_scope) <> 'COMMISSION' OR " + commission + ")", Long.class);
        Long totalDl = db.queryForObject("SELECT count(*) FROM document_audit_logs WHERE action = 'DOWNLOAD'" + auditScope, Long.class);
        Long totalDenied = db.queryForObject("SELECT count(*) FROM document_audit_logs WHERE action = 'ACCESS_DENIED'" + auditScope, Long.class);

        Map<String, Long> byDept = new HashMap<>();
        db.query("SELECT department, count(*) as cnt FROM document_records WHERE deleted_at IS NULL" + scope + " GROUP BY department", rs ->
        {
            byDept.put(rs.getString("department"), rs.getLong("cnt"));
        });

        Map<String, Long> byClass = new HashMap<>();
        db.query("SELECT classification, count(*) as cnt FROM document_records WHERE deleted_at IS NULL" + scope + " GROUP BY classification", rs ->
        {
            byClass.put(rs.getString("classification"), rs.getLong("cnt"));
        });

        return new DocumentMetrics(
            totalDocs != null ? totalDocs : 0,
            totalBytes != null ? totalBytes : 0,
            byDept,
            byClass,
            totalVers != null ? totalVers : 0,
            totalFolds != null ? totalFolds : 0,
            totalDl != null ? totalDl : 0,
            totalDenied != null ? totalDenied : 0
        );
    }





    /** Entity types that can own a document, and the table backing those that reference a record. */
    static final Map<String, String> ENTITY_TABLES = Map.of(
        "CUSTOMER", "customers",
        "SUPPLIER", "suppliers",
        "RFQ", "rfqs",
        "QUOTE", "customer_line_quotes",
        "PURCHASE_ORDER", "purchase_orders",
        "SHIPMENT", "line_shipments"
    );
    /** Entity types that classify a document but never reference a business record. */
    static final java.util.Set<String> UNLINKED_ENTITY_TYPES = java.util.Set.of("GENERAL", "COMPLIANCE", "COMMISSION");

    /**
     * Fails closed: unknown entity types are rejected, unlinked types may not carry an id, and a
     * referenced record must provably exist. A database failure while checking propagates instead
     * of being treated as "valid" (the previous behaviour silently accepted the link).
     */
    private void validateBusinessEntity(String entityType, UUID entityId)
    {
        String type = entityType == null ? "GENERAL" : entityType.toUpperCase(Locale.ROOT);
        if (UNLINKED_ENTITY_TYPES.contains(type))
        {
            if (entityId != null)
            {
                throw new IllegalArgumentException("Entity type " + type + " cannot reference a business record");
            }
            return;
        }
        String table = ENTITY_TABLES.get(type);
        if (table == null)
        {
            throw new IllegalArgumentException("Unsupported entity type: " + entityType);
        }
        if (entityId == null)
        {
            return;
        }

        Long exists = db.queryForObject("SELECT count(*) FROM " + table + " WHERE id = ?", Long.class, entityId);
        if (exists == null || exists == 0)
        {
            throw new IllegalArgumentException("Referenced " + type + " (" + entityId + ") does not exist");
        }
    }

    /** Audits within the caller's transaction: the action and its audit row commit or fail together. */
    private void recordAudit(UUID documentId, String actor, String action, String detail)
    {
        audit.record(documentId, actor, action, detail, "INFO");
    }

    /**
     * Denials are followed by a SecurityException that rolls back the caller's transaction, so they
     * are committed independently. A failure to persist one is propagated, never swallowed.
     */
    private void recordDenial(UUID documentId, String actor, String detail)
    {
        audit.recordDurable(documentId, actor, "ACCESS_DENIED", detail, "WARNING");
    }

    private String computeSha256(byte[] data)
    {
        try
        {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(data));
        } catch (NoSuchAlgorithmException e)
        {
            throw new IllegalStateException("SHA-256 algorithm unavailable", e);
        }
    }

    private static class DocumentRowMapper implements RowMapper<DocumentRecord>
    {
        @Override
        public DocumentRecord mapRow(ResultSet rs, int rowNum) throws SQLException
        {
            Timestamp delTs = rs.getTimestamp("deleted_at");
            Timestamp updTs = rs.getTimestamp("updated_at");
            Timestamp retTs = rs.getTimestamp("retention_until");
            String status = rs.getString("status");
            return new DocumentRecord(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("folder_id"),
                rs.getString("department"),
                rs.getString("entity_type"),
                (UUID) rs.getObject("entity_id"),
                rs.getString("file_name"),
                rs.getString("storage_path"),
                rs.getString("content_type"),
                rs.getLong("size_bytes"),
                rs.getString("checksum_sha256"),
                rs.getString("classification"),
                rs.getInt("version_count"),
                rs.getBoolean("is_quarantined"),
                rs.getString("quarantine_reason"),
                rs.getString("uploaded_by"),
                rs.getTimestamp("created_at").toInstant(),
                updTs != null ? updTs.toInstant() : rs.getTimestamp("created_at").toInstant(),
                rs.getString("updated_by"),
                retTs != null ? retTs.toInstant() : null,
                delTs != null ? delTs.toInstant() : null,
                status
            );
        }
    }

    private static class AuditRowMapper implements RowMapper<DocumentAuditEntry>
    {
        @Override
        public DocumentAuditEntry mapRow(ResultSet rs, int rowNum) throws SQLException
        {
            return new DocumentAuditEntry(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("document_id"),
                rs.getString("actor"),
                rs.getString("action"),
                rs.getString("detail"),
                rs.getTimestamp("created_at").toInstant()
            );
        }
    }
}
