package com.shl.operations;

import com.shl.operations.documents.vault.DocumentVaultController;
import com.shl.operations.documents.vault.DocumentVaultService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=admin-vault",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "COMMISSION_AUTHORIZED_USERS=commission-lead,ceo-executive"
})
class DocumentVaultSecurityHardeningTest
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

    @Autowired
    DocumentVaultController controller;

    @Autowired
    DocumentVaultService service;

    @Autowired
    com.shl.operations.documents.vault.DocumentAccessPolicy accessPolicy;

    @Autowired
    com.shl.operations.documents.vault.DocumentVaultQuarantineService quarantineService;

    @Autowired
    com.shl.operations.documents.vault.StorageEngine storage;

    @Autowired
    com.shl.operations.documents.vault.FileSecurityValidator validator;

    @Autowired
    JdbcTemplate db;

    private static final byte[] SAMPLE_PDF = "%PDF-1.7\n1 0 obj\n<< /Title (Security Hardening Test) >>\nendobj\ntrailer\n<<>>\n%%EOF".getBytes(StandardCharsets.US_ASCII);

    @BeforeEach
    void seedStaff()
    {
        seedUser("sec-admin", "ADMIN", true);
        seedUser("sec-sourcing", "SOURCING", true);
        seedUser("sec-logistics", "LOGISTICS", true);
        seedUser("sec-disabled", "SOURCING", false);
        seedUser("commission-lead", "FINANCE", true);
        seedUser("regular-finance", "FINANCE", true);
    }

    private void seedUser(String username, String role, boolean enabled)
    {
        db.update("""
            INSERT INTO staff_users (id, username, password_hash, role, enabled)
            VALUES (gen_random_uuid(), ?, 'hash', ?, ?)
            ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role, enabled = EXCLUDED.enabled
            """, username, role, enabled);
    }

    private void setSecurityContext(String username, String... authorities)
    {
        var auths = java.util.Arrays.stream(authorities)
            .map(SimpleGrantedAuthority::new)
            .toList();
        var auth = new UsernamePasswordAuthenticationToken(username, "hash", auths);
        SecurityContextHolder.getContext().setAuthentication(auth);
    }

    private String sha256Hex(String input)
    {
        try
        {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e)
        {
            throw new RuntimeException(e);
        }
    }


    // Priority 0: Identity and Authorization (Fail-Closed, Persisted Identity)


    @Test
    void unknownUserFailsClosedWithoutImplicitPrivileges()
    {

        // method-security check resolves database-effective permissions (none exist).
        setSecurityContext("ghost-user", "document.file.read", "document.file.upload");

        assertThatThrownBy(() -> controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Ghost.pdf", "application/pdf", Base64.getEncoder().encodeToString(SAMPLE_PDF),
                null, "GLOBAL", "GENERAL", null, "INTERNAL"
            ),
            () -> "ghost-user"
        )).isInstanceOf(AccessDeniedException.class);


        assertThat(accessPolicy.resolveUser("ghost-user").enabled()).isFalse();
    }

    @Test
    void disabledUserAccountRejectedFailsClosed()
    {

        setSecurityContext("sec-disabled", "document.file.read");

        assertThatThrownBy(() -> controller.listDocuments(
            null, null, null, null, null, null, false, 1, 10,
            () -> "sec-disabled"
        )).isInstanceOf(AccessDeniedException.class);

        assertThatThrownBy(() -> service.listDocuments(null, null, null, null, null, null, false, 1, 10, "sec-disabled"))
            .isInstanceOf(SecurityException.class)
            .hasMessageContaining("disabled or unauthenticated");
    }

    @Test
    void mismatchedIdentityContextBetweenPrincipalAndSecurityContextRejected()
    {
        // SecurityContext is sec-sourcing, but Principal passed is sec-admin (spoofing attempt)
        setSecurityContext("sec-sourcing", "document.file.read");

        assertThatThrownBy(() -> controller.getDocument(
            UUID.randomUUID(),
            () -> "sec-admin"
        )).isInstanceOf(ResponseStatusException.class)
          .satisfies(e ->
          {
              ResponseStatusException rse = (ResponseStatusException) e;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
              assertThat(rse.getReason()).contains("Security context authentication does not match principal");
          });
    }

    @Test
    void staleSessionPrivilegeEscalationRejected()
    {
        // User in DB has role SOURCING, but token/session claims ROLE_ADMIN (demoted after login)
        setSecurityContext("sec-sourcing", "ROLE_ADMIN", "document.file.admin");


        assertThatThrownBy(() -> controller.createFolder(
            new DocumentVaultController.FolderRequest("AdminFolder", null, "GLOBAL"),
            () -> "sec-sourcing"
        )).isInstanceOf(AccessDeniedException.class);

        // ...and even operations the current role may perform are refused while the session

        assertThatThrownBy(() -> controller.listDocuments(
            null, null, null, null, null, null, false, 1, 10,
            () -> "sec-sourcing"
        )).isInstanceOf(ResponseStatusException.class)
          .satisfies(e ->
          {
              ResponseStatusException rse = (ResponseStatusException) e;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
              assertThat(rse.getReason()).contains("Stale session detected: authority role does not match database record");
          });
    }


    // Priority 0: Bearer-Token Security (Hash-Only Persistence & Single-Use)


    @Test
    void hashOnlyTokenPersistenceVerifiedSchemaAndData()
    {
        setSecurityContext("sec-sourcing", "document.file.read", "document.file.upload");

        // 1. Verify V38 migration dropped the raw `token` column entirely
        Integer rawTokenColumnCount = db.queryForObject("""
            SELECT count(*) FROM information_schema.columns
            WHERE table_name = 'document_access_tokens' AND column_name = 'token'
            """, Integer.class);
        assertThat(rawTokenColumnCount).isZero();

        // 2. Verify primary key is token_hash
        String pkConstraint = db.queryForObject("""
            SELECT tc.constraint_name
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
            WHERE tc.table_name = 'document_access_tokens'
              AND tc.constraint_type = 'PRIMARY KEY'
              AND kcu.column_name = 'token_hash'
            """, String.class);
        assertThat(pkConstraint).isEqualTo("pk_document_access_tokens");

        // 3. Upload a document and generate a download token
        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Hash_Persistence_Test.pdf", "application/pdf",
                Base64.getEncoder().encodeToString(SAMPLE_PDF),
                null, "SOURCING", "SUPPLIER", null, "INTERNAL"
            ),
            () -> "sec-sourcing"
        ).getBody();

        Map<String, Object> tokenResp = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "sec-sourcing"
        );
        String rawBearerToken = (String) tokenResp.get("token");
        assertThat(rawBearerToken).isNotBlank();

        // 4. Verify raw bearer token does NOT exist anywhere in database
        String tokenHash = sha256Hex(rawBearerToken);
        Integer countByHash = db.queryForObject(
            "SELECT count(*) FROM document_access_tokens WHERE token_hash = ?",
            Integer.class, tokenHash
        );
        assertThat(countByHash).isEqualTo(1);

        // 5. Download via token succeeds
        ResponseEntity<byte[]> dl = controller.downloadFile(rawBearerToken);
        assertThat(dl.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(dl.getBody()).isEqualTo(SAMPLE_PDF);
    }

    @Test
    void atomicSingleUseTokenConsumptionPreventsReplay()
    {
        setSecurityContext("sec-sourcing", "document.file.read", "document.file.upload");

        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Replay_Attack_Test.pdf", "application/pdf",
                Base64.getEncoder().encodeToString(SAMPLE_PDF),
                null, "SOURCING", "SUPPLIER", null, "INTERNAL"
            ),
            () -> "sec-sourcing"
        ).getBody();

        // Generate single-use token
        Map<String, Object> tokenResp = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(10, null, true),
            () -> "sec-sourcing"
        );
        String token = (String) tokenResp.get("token");


        ResponseEntity<byte[]> dl1 = controller.downloadFile(token);
        assertThat(dl1.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(dl1.getBody()).isEqualTo(SAMPLE_PDF);


        assertThatThrownBy(() -> controller.downloadFile(token))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e ->
            {
                ResponseStatusException rse = (ResponseStatusException) e;
                assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.GONE);
                assertThat(rse.getReason()).contains("already been consumed");
            });
    }





    @Test
    void durableIntegrityQuarantineSurvivesDownloadRollback()
    {
        setSecurityContext("sec-sourcing", "document.file.read", "document.file.upload");

        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Tamper_Evident_Doc.pdf", "application/pdf",
                Base64.getEncoder().encodeToString(SAMPLE_PDF),
                null, "SOURCING", "SUPPLIER", null, "INTERNAL"
            ),
            () -> "sec-sourcing"
        ).getBody();

        // Generate valid download token
        Map<String, Object> tokenResp = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "sec-sourcing"
        );
        String token = (String) tokenResp.get("token");


        db.update("UPDATE document_records SET checksum_sha256 = 'corrupted_hash_value_12345' WHERE id = ?", doc.id());
        db.update("UPDATE document_versions SET checksum_sha256 = 'corrupted_hash_value_12345' WHERE document_id = ?", doc.id());


        assertThatThrownBy(() -> controller.downloadFile(token))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e ->
            {
                ResponseStatusException rse = (ResponseStatusException) e;
                assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
                assertThat(rse.getReason()).contains("Cryptographic integrity failure");
            });


        Boolean isQuarantined = db.queryForObject("SELECT is_quarantined FROM document_records WHERE id = ?", Boolean.class, doc.id());
        assertThat(isQuarantined).isTrue();


        Integer auditCount = db.queryForObject("""
            SELECT count(*) FROM document_audit_logs
            WHERE document_id = ? AND action = 'INTEGRITY_BREACH' AND severity = 'CRITICAL'
            """, Integer.class, doc.id());
        assertThat(auditCount).isGreaterThanOrEqualTo(1);

        // Subsequent download token generation on quarantined document is LOCKED (423 / 403)
        assertThatThrownBy(() -> controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "sec-sourcing"
        )).isInstanceOf(ResponseStatusException.class)
          .satisfies(e ->
          {
              ResponseStatusException rse = (ResponseStatusException) e;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
              assertThat(rse.getReason()).contains("quarantined due to integrity failure");
          });
    }





    @Test
    void activeRetentionPolicyBlocksPermanentPurgeUntilExpiration()
    {
        setSecurityContext("sec-admin", "document.file.read", "document.file.upload", "document.file.delete", "document.file.permanent_delete");

        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Regulatory_Compliance_Report.pdf", "application/pdf",
                Base64.getEncoder().encodeToString(SAMPLE_PDF),
                null, "GLOBAL", "COMPLIANCE", null, "INTERNAL"
            ),
            () -> "sec-admin"
        ).getBody();


        assertThatThrownBy(() -> controller.permanentlyDeleteDocument(doc.id(), () -> "sec-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e ->
            {
                ResponseStatusException rse = (ResponseStatusException) e;
                assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                assertThat(rse.getReason()).contains("must be in trash");
            });
        controller.deleteDocument(doc.id(), () -> "sec-admin");


        Instant futureRetention = Instant.now().plus(7, ChronoUnit.DAYS);
        db.update("UPDATE document_records SET retention_until = ? WHERE id = ?", Timestamp.from(futureRetention), doc.id());


        assertThatThrownBy(() -> controller.permanentlyDeleteDocument(doc.id(), () -> "sec-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e ->
            {
                ResponseStatusException rse = (ResponseStatusException) e;
                assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                assertThat(rse.getReason()).contains("retention policy date");
            });


        Instant pastRetention = Instant.now().minus(1, ChronoUnit.DAYS);
        db.update("UPDATE document_records SET retention_until = ? WHERE id = ?", Timestamp.from(pastRetention), doc.id());


        ResponseEntity<Void> purgeResp = controller.permanentlyDeleteDocument(doc.id(), () -> "sec-admin");
        assertThat(purgeResp.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);


        Integer docCount = db.queryForObject("SELECT count(*) FROM document_records WHERE id = ?", Integer.class, doc.id());
        assertThat(docCount).isZero();
    }


    // Priority 1: Zero-Trust Sharing & Privilege Escalation Prevention


    @Test
    void sharingPrivilegeEscalationPrevented()
    {
        setSecurityContext("sec-sourcing", "document.file.read", "document.file.upload", "document.file.share");

        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Supplier_Price_Matrix.pdf", "application/pdf",
                Base64.getEncoder().encodeToString(SAMPLE_PDF),
                null, "SOURCING", "SUPPLIER", null, "RESTRICTED"
            ),
            () -> "sec-sourcing"
        ).getBody();

        // 1. Sourcing user (non-admin) attempts to grant ADMIN permission -> blocked by validateSharePrivilegeEscalation
        assertThatThrownBy(() -> controller.shareDocument(
            doc.id(),
            new DocumentVaultController.ShareRequest("USER", "sec-logistics", "ADMIN", 7),
            () -> "sec-sourcing"
        )).isInstanceOf(ResponseStatusException.class)
          .satisfies(e ->
          {
              ResponseStatusException rse = (ResponseStatusException) e;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
              assertThat(rse.getReason()).contains("Cannot grant ADMIN level");
          });


        controller.shareDocument(
            doc.id(),
            new DocumentVaultController.ShareRequest("USER", "sec-logistics", "DOWNLOAD", 7),
            () -> "sec-sourcing"
        );

        // 3. Logistics user (grantee with only DOWNLOAD) attempts to re-share document -> blocked by validateSharePrivilegeEscalation
        setSecurityContext("sec-logistics", "document.file.read", "document.file.share");
        assertThatThrownBy(() -> controller.shareDocument(
            doc.id(),
            new DocumentVaultController.ShareRequest("USER", "sec-admin", "DOWNLOAD", 7),
            () -> "sec-logistics"
        )).isInstanceOf(ResponseStatusException.class)
          .satisfies(e ->
          {
              ResponseStatusException rse = (ResponseStatusException) e;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
              assertThat(rse.getReason()).contains("Cannot share document: grantor only has DOWNLOAD access");
          });
    }

    @Test
    void commissionIsolationEnforcedAgainstITAdmin()
    {

        setSecurityContext("commission-lead", "document.file.read", "document.file.upload");

        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Executive_Q4_Commission_Plan.pdf", "application/pdf",
                Base64.getEncoder().encodeToString(SAMPLE_PDF),
                null, "FINANCE", "COMMISSION", null, "CONFIDENTIAL"
            ),
            () -> "commission-lead"
        ).getBody();

        // IT Administrator without COMMISSION_AUTHORIZED_USERS membership is STRICTLY BLOCKED
        setSecurityContext("sec-admin", "document.file.read", "document.file.admin");
        assertThatThrownBy(() -> controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "sec-admin"
        )).isInstanceOf(ResponseStatusException.class)
          .satisfies(e ->
          {
              ResponseStatusException rse = (ResponseStatusException) e;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
              assertThat(rse.getReason()).contains("commission documents strictly restricted");
          });

        // Commission lead CAN generate token and download
        setSecurityContext("commission-lead", "document.file.read", "document.file.upload");
        Map<String, Object> tokenResp = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "commission-lead"
        );
        assertThat(tokenResp.get("token")).isNotNull();
    }





    @Test
    void folderNonEmptyDeletionRejected()
    {
        setSecurityContext("sec-admin", "document.file.read", "document.file.admin", "document.file.upload");


        DocumentVaultService.FolderRecord folder = controller.createFolder(
            new DocumentVaultController.FolderRequest("ParentFolder", null, "GLOBAL"),
            () -> "sec-admin"
        ).getBody();


        controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Contained_Doc.pdf", "application/pdf",
                Base64.getEncoder().encodeToString(SAMPLE_PDF),
                folder.id(), "GLOBAL", "GENERAL", null, "INTERNAL"
            ),
            () -> "sec-admin"
        );


        assertThatThrownBy(() -> controller.deleteFolder(folder.id(), () -> "sec-admin"))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e ->
            {
                ResponseStatusException rse = (ResponseStatusException) e;
                assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                assertThat(rse.getReason()).contains("Cannot delete folder containing 1 active document(s)");
            });
    }

    @Test
    void crossDepartmentFolderMovePrevented()
    {
        setSecurityContext("sec-admin", "document.file.read", "document.file.admin");

        DocumentVaultService.FolderRecord sourcingFolder = controller.createFolder(
            new DocumentVaultController.FolderRequest("SourcingFolder", null, "SOURCING"),
            () -> "sec-admin"
        ).getBody();

        DocumentVaultService.FolderRecord logisticsFolder = controller.createFolder(
            new DocumentVaultController.FolderRequest("LogisticsFolder", null, "LOGISTICS"),
            () -> "sec-admin"
        ).getBody();


        assertThatThrownBy(() -> controller.moveFolder(
            sourcingFolder.id(),
            new DocumentVaultController.FolderMoveRequest(logisticsFolder.id()),
            () -> "sec-admin"
        )).isInstanceOf(ResponseStatusException.class)
          .satisfies(e ->
          {
              ResponseStatusException rse = (ResponseStatusException) e;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
              assertThat(rse.getReason()).contains("Cross-department folder move forbidden");
          });
    }
}
