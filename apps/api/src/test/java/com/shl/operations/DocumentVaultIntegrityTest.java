package com.shl.operations;

import com.shl.operations.documents.vault.DocumentVaultController;
import com.shl.operations.documents.vault.DocumentVaultQuarantineService;
import com.shl.operations.documents.vault.DocumentVaultService;
import com.shl.operations.documents.vault.SecurityAuditException;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * PostgreSQL integration tests for audit durability and the crash-safe purge lifecycle. Faults are
 * injected for real: audit inserts fail through a database trigger, and binary deletion fails
 * because the stored file is replaced by a non-empty directory.
 */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=admin-integrity",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "COMMISSION_AUTHORIZED_USERS=int-commission,int-ceo",
    "shl.storage.root=target/vault-integrity-storage",
    "shl.vault.purge-recovery.enabled=false",
    "shl.vault.purge-lease-minutes=15"
})
class DocumentVaultIntegrityTest
{

    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17.6");
    static
    {
        postgres.start();
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry)
    {
        registry.add("DB_URL", postgres::getJdbcUrl);
        registry.add("DB_USERNAME", postgres::getUsername);
        registry.add("DB_PASSWORD", postgres::getPassword);
    }

    private static final byte[] PDF_V1 = "%PDF-1.7\n1 0 obj\n<< /Title (Integrity v1) >>\nendobj\ntrailer\n<<>>\n%%EOF".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] PDF_V2 = "%PDF-1.7\n1 0 obj\n<< /Title (Integrity v2) >>\nendobj\ntrailer\n<<>>\n%%EOF".getBytes(StandardCharsets.US_ASCII);

    @Autowired DocumentVaultController controller;
    @Autowired DocumentVaultService service;
    @Autowired DocumentVaultQuarantineService quarantineService;
    @Autowired JdbcTemplate db;
    @Autowired PlatformTransactionManager txManager;
    @Autowired MeterRegistry meters;

    @Value("${shl.storage.root}")
    String storageRoot;

    @BeforeEach
    void seed()
    {
        seedUser("int-admin", "ADMIN", true);
        seedUser("int-sourcing", "SOURCING", true);
        seedUser("int-commission", "FINANCE", true);
        seedUser("int-ceo", "MANAGEMENT", true);

        allow("int-commission", "document.file.delete");
        allow("int-commission", "document.file.permanent_delete");
    }

    @AfterEach
    void cleanup()
    {
        db.execute("DROP TRIGGER IF EXISTS test_fail_audit ON document_audit_logs");
        SecurityContextHolder.clearContext();
    }


    // P0 - Security audit integrity


    @Test
    void integrityQuarantineAndCriticalAuditSurviveOuterTransactionRollback() throws IOException
    {
        as("int-sourcing", "SOURCING");
        DocumentVaultService.DocumentDto doc = upload("Outer_Rollback.pdf", "SOURCING", "SUPPLIER", "INTERNAL", "int-sourcing");
        String token = token(doc.id(), "int-sourcing");
        String spareToken = token(doc.id(), "int-sourcing");
        tamperOnDisk(doc.id());


        UUID marker = UUID.randomUUID();
        TransactionTemplate outer = new TransactionTemplate(txManager);
        Throwable downloadFailure = outer.execute(status ->
        {
            db.update("INSERT INTO document_audit_logs (id, document_id, actor, action, detail) VALUES (?, ?, 'test', 'OUTER_MARKER', 'x')",
                marker, doc.id());
            Throwable failure = null;
            try
            {
                service.retrieveByToken(token);
            } catch (Exception e)
            {
                failure = e;
            }
            status.setRollbackOnly();
            return failure;
        });

        assertThat(downloadFailure).isInstanceOf(SecurityException.class)
            .hasMessageContaining("Cryptographic integrity failure");

        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE id = ?", marker)).isZero();

        assertThat(db.queryForObject("SELECT is_quarantined FROM document_records WHERE id = ?", Boolean.class, doc.id())).isTrue();
        assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, doc.id())).isEqualTo("QUARANTINED");
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'INTEGRITY_BREACH' AND severity = 'CRITICAL'", doc.id())).isEqualTo(1);
        // Every outstanding token was revoked, the presented one was not consumed, nothing was downloaded.
        assertThat(count("SELECT count(*) FROM document_access_tokens WHERE document_id = ? AND revoked = false", doc.id())).isZero();
        assertThat(count("SELECT count(*) FROM document_access_tokens WHERE document_id = ? AND used = true", doc.id())).isZero();
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'DOWNLOAD'", doc.id())).isZero();
        assertThatThrownBy(() -> controller.downloadFile(spareToken))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.GONE));
    }

    @Test
    void auditInsertFailureDuringQuarantineIsSurfacedWhileContainmentPersists() throws IOException
    {
        as("int-sourcing", "SOURCING");
        DocumentVaultService.DocumentDto doc = upload("Audit_Store_Down.pdf", "SOURCING", "SUPPLIER", "INTERNAL", "int-sourcing");
        String token = token(doc.id(), "int-sourcing");
        tamperOnDisk(doc.id());
        double failuresBefore = auditFailures("INTEGRITY_BREACH");
        failAuditInsertsFor("INTEGRITY_BREACH");

        assertThatThrownBy(() -> service.retrieveByToken(token))
            .isInstanceOf(SecurityException.class)
            .hasMessageContaining("Cryptographic integrity failure")
            .satisfies(e -> assertThat(e.getSuppressed())
                .anySatisfy(s -> assertThat(s).isInstanceOf(SecurityAuditException.class)
                    .hasMessageContaining("INTEGRITY_BREACH audit record could not be persisted")));


        assertThat(auditFailures("INTEGRITY_BREACH")).isEqualTo(failuresBefore + 1);
        assertThat(db.queryForObject("SELECT is_quarantined FROM document_records WHERE id = ?", Boolean.class, doc.id())).isTrue();
        assertThat(db.queryForObject("SELECT quarantine_reason FROM document_records WHERE id = ?", String.class, doc.id()))
            .contains("[audit persistence failed]");
        assertThat(count("SELECT count(*) FROM document_access_tokens WHERE document_id = ? AND revoked = false", doc.id())).isZero();
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'INTEGRITY_BREACH'", doc.id())).isZero();
    }

    @Test
    void durableAuditFailureIsNeverSwallowed()
    {
        failAuditInsertsFor("PURGE_FAILED");
        UUID documentId = UUID.randomUUID();
        assertThatThrownBy(() -> quarantineService.recordAuditDurable(documentId, "int-admin", "PURGE_FAILED", "probe"))
            .isInstanceOf(SecurityAuditException.class)
            .hasStackTraceContaining("injected audit failure for PURGE_FAILED");
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ?", documentId)).isZero();
    }

    @Test
    void inTransactionAuditFailureRollsBackTheAuditedAction()
    {
        as("int-sourcing", "SOURCING");
        DocumentVaultService.DocumentDto doc = upload("Unaudited_Delete.pdf", "SOURCING", "SUPPLIER", "INTERNAL", "int-sourcing");
        allow("int-sourcing", "document.file.delete");
        failAuditInsertsFor("DELETE");

        assertThatThrownBy(() -> controller.deleteDocument(doc.id(), () -> "int-sourcing"))
            .isInstanceOf(SecurityAuditException.class);

        assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, doc.id())).isEqualTo("ACTIVE");
        assertThat(db.queryForObject("SELECT deleted_at FROM document_records WHERE id = ?", Timestamp.class, doc.id())).isNull();
    }

    @Test
    void denialAuditCommitsEvenThoughTheDeniedOperationRollsBack()
    {
        as("int-commission", "FINANCE");
        DocumentVaultService.DocumentDto doc = upload("Commission_Denied.pdf", "FINANCE", "COMMISSION", "CONFIDENTIAL", "int-commission");

        as("int-admin", "ADMIN");
        assertThatThrownBy(() -> controller.deleteDocument(doc.id(), () -> "int-admin"))
            .isInstanceOf(ResponseStatusException.class);
        assertThat(count("""
            SELECT count(*) FROM document_audit_logs
            WHERE document_id = ? AND action = 'ACCESS_DENIED' AND actor = 'int-admin' AND commission_scoped = true
            """, doc.id())).isEqualTo(1);
    }

    @Test
    void repeatedAndConcurrentQuarantineAttemptsAreIdempotent() throws Exception
    {
        as("int-sourcing", "SOURCING");
        DocumentVaultService.DocumentDto doc = upload("Repeat_Quarantine.pdf", "SOURCING", "SUPPLIER", "INTERNAL", "int-sourcing");
        token(doc.id(), "int-sourcing");

        quarantineService.quarantineDocumentDurable(doc.id(), "manual hold", "int-admin", "first");
        quarantineService.quarantineDocumentDurable(doc.id(), "manual hold", "int-admin", "second");

        ExecutorService pool = Executors.newFixedThreadPool(4);
        try
        {
            List<Callable<Void>> attempts = new ArrayList<>();
            for (int i = 0; i < 4; i++)
            {
                String detail = "concurrent-" + i;
                attempts.add(() ->
                {
                    quarantineService.quarantineDocumentDurable(doc.id(), "manual hold", "int-admin", detail);
                    return null;
                });
            }
            for (Future<Void> f : pool.invokeAll(attempts, 60, TimeUnit.SECONDS))
            {
                f.get();
            }
        }
        finally
        {
            pool.shutdownNow();
        }

        assertThat(db.queryForObject("SELECT is_quarantined FROM document_records WHERE id = ?", Boolean.class, doc.id())).isTrue();
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'INTEGRITY_BREACH' AND severity = 'CRITICAL'", doc.id())).isEqualTo(6);
        assertThat(count("SELECT count(*) FROM document_access_tokens WHERE document_id = ? AND revoked = false", doc.id())).isZero();
        assertThatThrownBy(() -> controller.createDownloadToken(doc.id(), new DocumentVaultController.TokenRequest(5, null, true), () -> "int-sourcing"))
            .isInstanceOf(ResponseStatusException.class)
            .hasMessageContaining("quarantined");
    }





    @Test
    void partialBinaryDeletionFailureIsRecoverableAndRetryIsIdempotent() throws IOException
    {
        as("int-admin", "ADMIN");
        DocumentVaultService.DocumentDto doc = upload("Partial_Failure.pdf", "GLOBAL", "GENERAL", "INTERNAL", "int-admin");
        controller.uploadVersionJson(doc.id(), new DocumentVaultController.JsonVersionRequest(
            "Partial_Failure_v2.pdf", "application/pdf", Base64.getEncoder().encodeToString(PDF_V2), "v2"), () -> "int-admin");
        List<Path> binaries = binaries(doc.id());
        assertThat(binaries).hasSize(2).allSatisfy(p -> assertThat(p).exists());
        controller.deleteDocument(doc.id(), () -> "int-admin");


        Path blocked = binaries.get(1);
        Files.delete(blocked);
        Files.createDirectories(blocked);
        Files.writeString(blocked.resolve("pin"), "x");

        assertThatThrownBy(() -> service.permanentlyDeleteDocument(doc.id(), "int-admin"))
            .isInstanceOf(IOException.class)
            .hasMessageContaining("PURGE_FAILED");


        assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, doc.id())).isEqualTo("PURGE_FAILED");
        assertThat(db.queryForObject("SELECT purge_attempts FROM document_records WHERE id = ?", Integer.class, doc.id())).isEqualTo(1);
        assertThat(db.queryForObject("SELECT purge_last_error FROM document_records WHERE id = ?", String.class, doc.id())).contains("Failed to delete 1 of 2");
        assertThat(binaries.get(0)).doesNotExist();
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'PURGE_FAILED' AND severity = 'CRITICAL'", doc.id())).isEqualTo(1);


        assertThatThrownBy(() -> controller.restoreDocument(doc.id(), () -> "int-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
        assertThatThrownBy(() -> controller.createDownloadToken(doc.id(), new DocumentVaultController.TokenRequest(5, null, true), () -> "int-admin"))
            .isInstanceOf(ResponseStatusException.class);


        Files.delete(blocked.resolve("pin"));
        Files.delete(blocked);
        controller.permanentlyDeleteDocument(doc.id(), () -> "int-admin");

        assertThat(count("SELECT count(*) FROM document_records WHERE id = ?", doc.id())).isZero();
        assertThat(count("SELECT count(*) FROM document_versions WHERE document_id = ?", doc.id())).isZero();
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'PURGE_STARTED'", doc.id())).isEqualTo(2);
        assertThat(db.queryForObject("SELECT detail FROM document_audit_logs WHERE document_id = ? AND action = 'PERMANENT_DELETE'", String.class, doc.id()))
            .contains("attempt 2");


        assertThatThrownBy(() -> controller.permanentlyDeleteDocument(doc.id(), () -> "int-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void purgeInterruptedByCrashIsResumedByRecovery() throws IOException
    {
        as("int-admin", "ADMIN");
        DocumentVaultService.DocumentDto doc = upload("Crash_Mid_Purge.pdf", "GLOBAL", "GENERAL", "INTERNAL", "int-admin");
        controller.deleteDocument(doc.id(), () -> "int-admin");
        List<Path> binaries = binaries(doc.id());


        db.update("""
            UPDATE document_records SET status = 'PURGING', purge_requested_by = 'int-admin',
                   purge_requested_at = now() - interval '2 hours', purge_attempts = 1
            WHERE id = ?
            """, doc.id());
        Files.deleteIfExists(binaries.get(0));

        assertThat(service.recoverInterruptedPurges()).isGreaterThanOrEqualTo(1);
        assertThat(count("SELECT count(*) FROM document_records WHERE id = ?", doc.id())).isZero();
        assertThat(db.queryForObject("SELECT actor FROM document_audit_logs WHERE document_id = ? AND action = 'PERMANENT_DELETE'", String.class, doc.id()))
            .isEqualTo("system:purge-recovery");
        assertThat(service.recoverInterruptedPurges()).isZero();
    }

    @Test
    void inFlightPurgeIsNotStolenAndBlocksRestore()
    {
        as("int-admin", "ADMIN");
        DocumentVaultService.DocumentDto doc = upload("In_Flight.pdf", "GLOBAL", "GENERAL", "INTERNAL", "int-admin");
        controller.deleteDocument(doc.id(), () -> "int-admin");
        db.update("""
            UPDATE document_records SET status = 'PURGING', purge_requested_by = 'int-admin',
                   purge_requested_at = now(), purge_attempts = 1
            WHERE id = ?
            """, doc.id());

        assertThat(service.recoverInterruptedPurges()).isZero();
        assertThatThrownBy(() -> controller.permanentlyDeleteDocument(doc.id(), () -> "int-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .hasMessageContaining("already in progress");
        assertThatThrownBy(() -> controller.restoreDocument(doc.id(), () -> "int-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .hasMessageContaining("cannot be restored");
        assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, doc.id())).isEqualTo("PURGING");
    }

    @Test
    void recoveryReauthorizesTheOriginalRequesterAndHonoursRetention()
    {
        as("int-admin", "ADMIN");
        DocumentVaultService.DocumentDto revokedDoc = upload("Requester_Disabled.pdf", "GLOBAL", "GENERAL", "INTERNAL", "int-admin");
        DocumentVaultService.DocumentDto heldDoc = upload("Retention_Extended.pdf", "GLOBAL", "GENERAL", "INTERNAL", "int-admin");
        controller.deleteDocument(revokedDoc.id(), () -> "int-admin");
        controller.deleteDocument(heldDoc.id(), () -> "int-admin");

        seedUser("int-departed", "ADMIN", false);
        db.update("""
            UPDATE document_records SET status = 'PURGE_FAILED', purge_requested_by = 'int-departed',
                   purge_requested_at = now() - interval '1 hour', purge_attempts = 1
            WHERE id = ?
            """, revokedDoc.id());
        db.update("""
            UPDATE document_records SET status = 'PURGE_FAILED', purge_requested_by = 'int-admin',
                   purge_requested_at = now() - interval '1 hour', purge_attempts = 1, retention_until = ?
            WHERE id = ?
            """, Timestamp.from(Instant.now().plus(30, ChronoUnit.DAYS)), heldDoc.id());

        service.recoverInterruptedPurges();

        assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, revokedDoc.id())).isEqualTo("PURGE_FAILED");
        assertThat(db.queryForObject("SELECT purge_last_error FROM document_records WHERE id = ?", String.class, revokedDoc.id()))
            .contains("no longer authorized");
        assertThat(db.queryForObject("SELECT purge_attempts FROM document_records WHERE id = ?", Integer.class, revokedDoc.id())).isEqualTo(2);
        assertThat(count("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'ACCESS_DENIED'", revokedDoc.id())).isEqualTo(1);

        assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, heldDoc.id())).isEqualTo("PURGE_FAILED");
        assertThat(db.queryForObject("SELECT purge_last_error FROM document_records WHERE id = ?", String.class, heldDoc.id()))
            .contains("retention policy");
    }

    @Test
    void commissionIsolationHoldsThroughoutThePurgeLifecycle()
    {
        as("int-commission", "FINANCE");
        DocumentVaultService.DocumentDto doc = upload("Commission_Purge.pdf", "FINANCE", "COMMISSION", "CONFIDENTIAL", "int-commission");
        controller.deleteDocument(doc.id(), () -> "int-commission");


        as("int-admin", "ADMIN");
        assertThatThrownBy(() -> controller.permanentlyDeleteDocument(doc.id(), () -> "int-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, doc.id())).isEqualTo("DELETED");

        as("int-commission", "FINANCE");
        controller.permanentlyDeleteDocument(doc.id(), () -> "int-commission");
        assertThat(count("SELECT count(*) FROM document_records WHERE id = ?", doc.id())).isZero();


        as("int-admin", "ADMIN");
        assertThat(controller.getGlobalAuditLogs(() -> "int-admin")).noneMatch(a -> doc.id().equals(a.documentId()));
        assertThat(controller.getAuditLogs(doc.id(), () -> "int-admin")).isEmpty();
        as("int-ceo", "MANAGEMENT");
        assertThat(controller.getAuditLogs(doc.id(), () -> "int-ceo"))
            .anyMatch(a -> "PERMANENT_DELETE".equals(a.action()))
            .anyMatch(a -> "ACCESS_DENIED".equals(a.action()) && "int-admin".equals(a.actor()));


        as("int-sourcing", "SOURCING");
        assertThatThrownBy(() -> controller.getAuditLogs(doc.id(), () -> "int-sourcing"))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }



    private void as(String username, String role)
    {
        // Mirrors BearerSessionFilter: a real session carries only the role authority.
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken(username, null, List.of(new SimpleGrantedAuthority("ROLE_" + role))));
    }

    private DocumentVaultService.DocumentDto upload(String name, String dept, String entity, String classification, String actor)
    {
        return controller.uploadJson(new DocumentVaultController.JsonUploadRequest(
            name, "application/pdf", Base64.getEncoder().encodeToString(PDF_V1), null, dept, entity, null, classification
        ), () -> actor).getBody();
    }

    private String token(UUID documentId, String actor)
    {
        return (String) controller.createDownloadToken(documentId, new DocumentVaultController.TokenRequest(15, null, true), () -> actor).get("token");
    }

    private List<Path> binaries(UUID documentId)
    {
        Path root = Paths.get(storageRoot).toAbsolutePath().normalize();
        return db.queryForList("SELECT storage_path FROM document_versions WHERE document_id = ? ORDER BY version_number", String.class, documentId)
            .stream().map(root::resolve).toList();
    }

    private void tamperOnDisk(UUID documentId) throws IOException
    {
        Files.write(binaries(documentId).getLast(), "%PDF-1.7\n% tampered on disk\n%%EOF".getBytes(StandardCharsets.US_ASCII));
    }

    private void failAuditInsertsFor(String action)
    {
        db.execute("""
            CREATE OR REPLACE FUNCTION test_fail_audit() RETURNS trigger AS $$
            BEGIN
              IF NEW.action = TG_ARGV[0] THEN
                RAISE EXCEPTION 'injected audit failure for %', NEW.action;
              END IF;
              RETURN NEW;
            END $$ LANGUAGE plpgsql
            """);
        db.execute("DROP TRIGGER IF EXISTS test_fail_audit ON document_audit_logs");
        db.execute("CREATE TRIGGER test_fail_audit BEFORE INSERT ON document_audit_logs FOR EACH ROW EXECUTE FUNCTION test_fail_audit('" + action + "')");
    }

    private double auditFailures(String action)
    {
        Counter counter = meters.find("shl.vault.audit.failures").tag("action", action).counter();
        return counter == null ? 0 : counter.count();
    }

    private long count(String sql, Object... args)
    {
        Long value = db.queryForObject(sql, Long.class, args);
        return value == null ? 0 : value;
    }

    private void seedUser(String username, String role, boolean enabled)
    {
        db.update("""
            INSERT INTO staff_users (id, username, password_hash, role, enabled)
            VALUES (gen_random_uuid(), ?, 'hash', ?, ?)
            ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role, enabled = EXCLUDED.enabled
            """, username, role, enabled);
    }

    private void allow(String username, String permission)
    {
        db.update("""
            INSERT INTO user_permission_overrides (id, staff_id, permission_id, grant_type, granted_by, reason)
            SELECT gen_random_uuid(), id, ?, 'ALLOW', 'test', 'integration test grant' FROM staff_users WHERE username = ?
            ON CONFLICT (staff_id, permission_id) DO UPDATE SET grant_type = 'ALLOW'
            """, permission, username);
    }
}
