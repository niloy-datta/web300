package com.shl.operations;

import com.shl.operations.documents.vault.DocumentVaultController;
import com.shl.operations.documents.vault.DocumentVaultService;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.Base64;
import java.util.List;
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
    "COMMISSION_AUTHORIZED_USERS=admin-vault"
})
class DocumentVaultWorkflowTest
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
    JdbcTemplate db;

    @BeforeEach
    void seedTestStaff()
    {
        seedUser("admin-user", "ADMIN");
        seedUser("logistics-user", "LOGISTICS");
        seedUser("sourcing-officer", "SOURCING");
        seedUser("trade-user", "ADMIN");
        seedUser("read-only-user", "LOGISTICS");
    }

    private void seedUser(String username, String role)
    {
        db.update("""
            INSERT INTO staff_users (id, username, password_hash, role, enabled)
            VALUES (gen_random_uuid(), ?, 'hash', ?, true)
            ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role, enabled = true
            """, username, role);
    }

    private static final byte[] VALID_PDF_BYTES = "%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] VALID_CSV_BYTES = "id,name,amount\n1,Alpha,500.00\n2,Beta,1250.50\n".getBytes(StandardCharsets.UTF_8);

    @Test
    @WithMockUser(username = "admin-user", authorities = {"document.file.read", "document.file.admin"})
    void foldersListingAndCreationAdminOnly()
    {

        List<DocumentVaultService.FolderRecord> folders = controller.listFolders(null, () -> "admin-user");
        assertThat(folders).isNotEmpty();
        assertThat(folders).anyMatch(f -> f.name().equals("Customers"));
        assertThat(folders).anyMatch(f -> f.name().equals("Shipments & Freight"));


        ResponseEntity<DocumentVaultService.FolderRecord> created = controller.createFolder(
            new DocumentVaultController.FolderRequest("Customs Declarations 2026", null, "LOGISTICS"),
            () -> "admin-user"
        );
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody()).isNotNull();
        assertThat(created.getBody().name()).isEqualTo("Customs Declarations 2026");
    }

    @Test
    @WithMockUser(username = "logistics-user", authorities = {"document.file.read"})
    void folderCreationDeniedForNonAdmin()
    {
        assertThatThrownBy(() -> controller.createFolder(
            new DocumentVaultController.FolderRequest("Denied Folder", null, "LOGISTICS"),
            () -> "logistics-user"
        )).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @WithMockUser(username = "sourcing-officer", authorities = {"document.file.read", "document.file.upload"})
    void uploadValidDocumentAndRejectionOfMaliciousFiles()
    {
        String base64Pdf = Base64.getEncoder().encodeToString(VALID_PDF_BYTES);


        ResponseEntity<DocumentVaultService.DocumentDto> resp = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Certificate_of_Analysis.pdf",
                "application/pdf",
                base64Pdf,
                null,
                "SOURCING",
                "COMPLIANCE",
                null,
                "INTERNAL"
            ),
            () -> "sourcing-officer"
        );
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        DocumentVaultService.DocumentDto doc = resp.getBody();
        assertThat(doc).isNotNull();
        assertThat(doc.fileName()).isEqualTo("Certificate_of_Analysis.pdf");
        assertThat(doc.checksumSha256()).hasSize(64);
        assertThat(doc.entityType()).isEqualTo("COMPLIANCE");


        String base64Exe = Base64.getEncoder().encodeToString(new byte[] { 0x4D, 0x5A, (byte) 0x90, 0x00, 0x03, 0x00 });
        assertThatThrownBy(() -> controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "malicious_payload.exe",
                "application/x-msdownload",
                base64Exe,
                null,
                "GLOBAL",
                "GENERAL",
                null,
                "INTERNAL"
            ),
            () -> "sourcing-officer"
        )).isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("forbidden");


        String fakePdf = Base64.getEncoder().encodeToString("NOT_A_REAL_PDF".getBytes(StandardCharsets.UTF_8));
        assertThatThrownBy(() -> controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "spoofed.pdf",
                "application/pdf",
                fakePdf,
                null,
                "GLOBAL",
                "GENERAL",
                null,
                "INTERNAL"
            ),
            () -> "sourcing-officer"
        )).isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("magic byte");
    }

    @Test
    @WithMockUser(username = "trade-user", authorities = {"document.file.read", "document.file.upload", "document.file.delete"})
    void signedTokenDownloadWorkflowAndAuditTrail()
    {
        String base64Csv = Base64.getEncoder().encodeToString(VALID_CSV_BYTES);


        ResponseEntity<DocumentVaultService.DocumentDto> uploadResp = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Packing_List.csv",
                "text/csv",
                base64Csv,
                null,
                "GLOBAL",
                "SHIPMENT",
                null,
                "INTERNAL"
            ),
            () -> "trade-user"
        );
        DocumentVaultService.DocumentDto doc = uploadResp.getBody();
        assertThat(doc).isNotNull();

        // 2. Issue download token
        Map<String, Object> tokenResp = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "trade-user"
        );
        String token = (String) tokenResp.get("token");
        assertThat(token).isNotBlank().hasSize(64);

        // 3. Download via unauthenticated token endpoint
        ResponseEntity<byte[]> downloadResp = controller.downloadFile(token);
        assertThat(downloadResp.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(downloadResp.getHeaders().getFirst("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(downloadResp.getHeaders().getFirst("Content-Disposition")).contains("Packing_List.csv");
        assertThat(downloadResp.getBody()).isEqualTo(VALID_CSV_BYTES);

        // Single-use token: subsequent consumption must fail
        assertThatThrownBy(() -> controller.downloadFile(token))
            .isInstanceOf(ResponseStatusException.class)
            .hasMessageContaining("already been consumed");


        List<DocumentVaultService.DocumentAuditEntry> audits = controller.getAuditLogs(doc.id(), () -> "trade-user");
        assertThat(audits).isNotEmpty();
        assertThat(audits).anyMatch(a -> a.action().equals("UPLOAD"));
        assertThat(audits).anyMatch(a -> a.action().equals("TOKEN_GENERATED"));
        assertThat(audits).anyMatch(a -> a.action().equals("DOWNLOAD"));


        ResponseEntity<Void> deleteResp = controller.deleteDocument(doc.id(), () -> "trade-user");
        assertThat(deleteResp.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);


        DocumentVaultService.DocumentPage page = controller.listDocuments(null, null, null, null, null, "Packing_List.csv", false, 1, 10, () -> "trade-user");
        assertThat(page.items()).isEmpty();
    }

    @Test
    @WithMockUser(username = "read-only-user", authorities = {"document.file.read"})
    void deleteForbiddenWithoutDeleteAuthority()
    {
        UUID docId = UUID.randomUUID();
        assertThatThrownBy(() -> controller.deleteDocument(docId, () -> "read-only-user"))
            .isInstanceOf(AccessDeniedException.class);
    }
}
