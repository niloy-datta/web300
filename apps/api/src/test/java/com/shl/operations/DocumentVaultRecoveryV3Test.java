package com.shl.operations;

import com.shl.operations.documents.vault.DocumentVaultController;
import com.shl.operations.documents.vault.DocumentVaultService;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Verify purge and backup coordination against PostgreSQL advisory locks. */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=admin-v3",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "COMMISSION_AUTHORIZED_USERS=",
    "shl.storage.root=target/vault-v3-storage",
    "shl.vault.purge-recovery.enabled=false"
})
class DocumentVaultRecoveryV3Test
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

    /** Must equal DocumentVaultService.VAULT_BACKUP_LOCK_KEY and scripts/backup-vault-bundle.sh. */
    static final long BACKUP_LOCK_KEY = 1397247062L;

    @Autowired DocumentVaultController controller;
    @Autowired DocumentVaultService service;
    @Autowired JdbcTemplate db;
    @Autowired DataSource dataSource;

    @Value("${shl.storage.root}")
    String storageRoot;

    @BeforeEach
    void seed()
    {
        for (String[] user : List.of(new String[] {"v3-admin", "ADMIN"}, new String[] {"v3-mgmt", "MANAGEMENT"}))
        {
            db.update("""
                INSERT INTO staff_users (id, username, password_hash, role, enabled)
                VALUES (gen_random_uuid(), ?, 'hash', ?, true)
                ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role, enabled = true
                """, user[0], user[1]);
        }
        db.update("DELETE FROM user_permission_overrides WHERE staff_id IN (SELECT id FROM staff_users WHERE username LIKE 'v3-%')");
    }

    @AfterEach
    void clear()
    {
        SecurityContextHolder.clearContext();
    }

    @Test
    void purgeDuringABackupDeletesNothingAndResumesAfterwards() throws Exception
    {
        as("v3-admin", "ADMIN");
        var doc = controller.uploadJson(new DocumentVaultController.JsonUploadRequest(
            "Backup_Window.pdf", "application/pdf", b64("backup window"), null, "GLOBAL", "GENERAL", null, "INTERNAL"),
            () -> "v3-admin").getBody();
        controller.deleteDocument(doc.id(), () -> "v3-admin");
        Path binary = Paths.get(storageRoot).toAbsolutePath().normalize().resolve(
            db.queryForObject("SELECT storage_path FROM document_records WHERE id = ?", String.class, doc.id()));
        assertThat(binary).exists();

        // A backup holds the exclusive coordination lock in its own session.
        try (Connection backup = dataSource.getConnection(); Statement st = backup.createStatement())
        {
            try (ResultSet rs = st.executeQuery("SELECT pg_try_advisory_lock(" + BACKUP_LOCK_KEY + ")"))
            {
                rs.next();
                assertThat(rs.getBoolean(1)).isTrue();
            }

            assertThatThrownBy(() -> controller.permanentlyDeleteDocument(doc.id(), () -> "v3-admin"))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.CONFLICT))
                .hasMessageContaining("backup is in progress");


            assertThat(binary).exists();
            assertThat(db.queryForObject("SELECT status FROM document_records WHERE id = ?", String.class, doc.id())).isEqualTo("PURGE_FAILED");
            assertThat(db.queryForObject("SELECT purge_last_error FROM document_records WHERE id = ?", String.class, doc.id())).startsWith("Deferred");
            assertThat(db.queryForObject("SELECT purge_attempts FROM document_records WHERE id = ?", Integer.class, doc.id())).isZero();
            assertThat(db.queryForObject("SELECT count(*) FROM document_audit_logs WHERE document_id = ? AND action = 'PURGE_DEFERRED'", Long.class, doc.id())).isEqualTo(1);


            service.recoverInterruptedPurges();
            assertThat(binary).exists();
            // Closing a pooled JDBC connection does not necessarily end its database session.
            // Explicitly release the session-level advisory lock before returning it to the pool.
            st.execute("SELECT pg_advisory_unlock(" + BACKUP_LOCK_KEY + ")");
        }

        // Backup finished (session closed, lock released): recovery completes the purge.
        service.recoverInterruptedPurges();
        assertThat(db.queryForObject("SELECT count(*) FROM document_records WHERE id = ?", Long.class, doc.id())).isZero();
        assertThat(Files.exists(binary)).isFalse();
    }

    @Test
    void folderAdministrationRequiresTheExplicitDatabasePermission()
    {
        as("v3-mgmt", "MANAGEMENT");
        assertThatThrownBy(() -> controller.createFolder(
            new DocumentVaultController.FolderRequest("Mgmt_" + UUID.randomUUID(), null, "GLOBAL"), () -> "v3-mgmt"))
            .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service.createFolder("Mgmt_Service_" + UUID.randomUUID(), null, "GLOBAL", "v3-mgmt"))
            .isInstanceOf(SecurityException.class)
            .hasMessageContaining("document.file.admin");
        db.update("""
            INSERT INTO user_permission_overrides (id, staff_id, permission_id, grant_type, granted_by, reason)
            SELECT gen_random_uuid(), id, 'document.file.admin', 'ALLOW', 'test', 'folder policy regression'
            FROM staff_users WHERE username = 'v3-mgmt'
            """);
        assertThat(controller.createFolder(
            new DocumentVaultController.FolderRequest("Mgmt_Granted_" + UUID.randomUUID(), null, "GLOBAL"), () -> "v3-mgmt")
            .getStatusCode()).isEqualTo(HttpStatus.CREATED);
    }

    private void as(String username, String role)
    {
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken(username, null, List.of(new SimpleGrantedAuthority("ROLE_" + role))));
    }

    private static String b64(String title)
    {
        return Base64.getEncoder().encodeToString(
            ("%PDF-1.7\n1 0 obj\n<< /Title (" + title + ") >>\nendobj\ntrailer\n<<>>\n%%EOF").getBytes(StandardCharsets.US_ASCII));
    }
}
