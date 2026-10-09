package com.shl.operations;

import com.shl.operations.documents.vault.DocumentVaultController;
import com.shl.operations.documents.vault.DocumentVaultService;
import java.nio.charset.StandardCharsets;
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
    "COMMISSION_AUTHORIZED_USERS=commission-officer"
})
class DocumentVaultZeroTrustTest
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

    private static final byte[] PDF_V1 = "%PDF-1.7\n1 0 obj\n<< /Title (V1) >>\nendobj\ntrailer\n<<>>\n%%EOF".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] PDF_V2 = "%PDF-1.7\n1 0 obj\n<< /Title (V2) >>\nendobj\ntrailer\n<<>>\n%%EOF".getBytes(StandardCharsets.US_ASCII);

    @BeforeEach
    void seedStaff()
    {
        seedUser("sourcing-user", "SOURCING");
        seedUser("logistics-user", "LOGISTICS");
        seedUser("finance-user", "FINANCE");
        seedUser("it-admin-user", "ADMIN");
        seedUser("commission-officer", "FINANCE");
    }

    private void seedUser(String username, String role)
    {
        db.update("""
            INSERT INTO staff_users (id, username, password_hash, role, enabled)
            VALUES (gen_random_uuid(), ?, 'hash', ?, true)
            ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role, enabled = true
            """, username, role);
    }

    private void setSecurityContext(String username, String... authorities)
    {
        var auths = java.util.Arrays.stream(authorities)
            .map(org.springframework.security.core.authority.SimpleGrantedAuthority::new)
            .toList();
        var auth = new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
            username, "hash", auths
        );
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(auth);
    }

    @Test
    @WithMockUser(username = "logistics-user", authorities = {"document.file.read", "document.file.upload"})
    void crossDepartmentIsolationEnforced()
    {

        String base64Pdf = Base64.getEncoder().encodeToString(PDF_V1);
        ResponseEntity<DocumentVaultService.DocumentDto> uploadResp = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Bill_of_Lading_Confidential.pdf",
                "application/pdf",
                base64Pdf,
                null,
                "LOGISTICS",
                "SHIPMENT",
                null,
                "RESTRICTED"
            ),
            () -> "logistics-user"
        );
        DocumentVaultService.DocumentDto doc = uploadResp.getBody();
        assertThat(doc).isNotNull();


        setSecurityContext("sourcing-user", "document.file.read");
        ResponseEntity<DocumentVaultService.DocumentDto> getResp = controller.getDocument(doc.id(), () -> "sourcing-user");
        assertThat(getResp.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        // 3. Sourcing officer attempts to generate download token -> 403 Forbidden
        assertThatThrownBy(() -> controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "sourcing-user"
        )).isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("isolated to department LOGISTICS");


        DocumentVaultService.DocumentPage sourcingPage = controller.listDocuments(
            null, null, null, null, null, "Bill_of_Lading", false, 1, 10, () -> "sourcing-user"
        );
        assertThat(sourcingPage.items()).noneMatch(d -> d.id().equals(doc.id()));


        setSecurityContext("logistics-user", "document.file.read", "document.file.upload");
        DocumentVaultService.DocumentPage logisticsPage = controller.listDocuments(
            null, null, null, null, null, "Bill_of_Lading", false, 1, 10, () -> "logistics-user"
        );
        assertThat(logisticsPage.items()).anyMatch(d -> d.id().equals(doc.id()));
    }

    @Test
    @WithMockUser(username = "commission-officer", authorities = {"document.file.read", "document.file.upload"})
    void confidentialCommissionStrictBoundary()
    {
        String base64Pdf = Base64.getEncoder().encodeToString(PDF_V1);


        ResponseEntity<DocumentVaultService.DocumentDto> uploadResp = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Q4_Special_Commission_Statement.pdf",
                "application/pdf",
                base64Pdf,
                null,
                "FINANCE",
                "COMMISSION",
                null,
                "CONFIDENTIAL"
            ),
            () -> "commission-officer"
        );
        DocumentVaultService.DocumentDto doc = uploadResp.getBody();
        assertThat(doc).isNotNull();

        // IT Admin without commission authorization is STRICTLY DENIED
        setSecurityContext("it-admin-user", "document.file.read", "document.file.admin");
        assertThatThrownBy(() -> controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "it-admin-user"
        )).isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("commission documents strictly restricted");


        setSecurityContext("commission-officer", "document.file.read", "document.file.upload");
        Map<String, Object> token = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "commission-officer"
        );
        assertThat(token.get("token")).isNotNull();
    }

    @Test
    @WithMockUser(username = "sourcing-user", authorities = {"document.file.read", "document.file.upload", "document.file.share"})
    void documentVersioningAndDownloadHistoricalVersion()
    {
        String b64v1 = Base64.getEncoder().encodeToString(PDF_V1);
        String b64v2 = Base64.getEncoder().encodeToString(PDF_V2);


        ResponseEntity<DocumentVaultService.DocumentDto> v1Resp = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Tender_Specifications.pdf",
                "application/pdf",
                b64v1,
                null,
                "SOURCING",
                "RFQ",
                null,
                "INTERNAL"
            ),
            () -> "sourcing-user"
        );
        DocumentVaultService.DocumentDto doc = v1Resp.getBody();
        assertThat(doc.versionCount()).isEqualTo(1);


        ResponseEntity<DocumentVaultService.DocumentDto> v2Resp = controller.uploadVersionJson(
            doc.id(),
            new DocumentVaultController.JsonVersionRequest(
                "Tender_Specifications_Rev2.pdf",
                "application/pdf",
                b64v2,
                "Revised item 4 dimensions"
            ),
            () -> "sourcing-user"
        );
        assertThat(v2Resp.getBody().versionCount()).isEqualTo(2);


        List<DocumentVaultService.VersionRecord> versions = controller.listVersions(doc.id(), () -> "sourcing-user");
        assertThat(versions).hasSize(2);
        assertThat(versions.get(0).versionNumber()).isEqualTo(2);
        assertThat(versions.get(1).versionNumber()).isEqualTo(1);


        Map<String, Object> tokenV1 = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, 1, true),
            () -> "sourcing-user"
        );
        ResponseEntity<byte[]> dlV1 = controller.downloadFile((String) tokenV1.get("token"));
        assertThat(dlV1.getBody()).isEqualTo(PDF_V1);


        Map<String, Object> tokenV2 = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, 2, true),
            () -> "sourcing-user"
        );
        ResponseEntity<byte[]> dlV2 = controller.downloadFile((String) tokenV2.get("token"));
        assertThat(dlV2.getBody()).isEqualTo(PDF_V2);
    }

    @Test
    @WithMockUser(username = "it-admin-user", authorities = {"document.file.read", "document.file.admin"})
    void folderCyclePreventionTest()
    {

        ResponseEntity<DocumentVaultService.FolderRecord> folderAResp = controller.createFolder(
            new DocumentVaultController.FolderRequest("Folder_A", null, "GLOBAL"),
            () -> "it-admin-user"
        );
        UUID folderAId = folderAResp.getBody().id();


        ResponseEntity<DocumentVaultService.FolderRecord> folderBResp = controller.createFolder(
            new DocumentVaultController.FolderRequest("Folder_B", folderAId, "GLOBAL"),
            () -> "it-admin-user"
        );
        UUID folderBId = folderBResp.getBody().id();


        assertThatThrownBy(() -> controller.moveFolder(
            folderAId,
            new DocumentVaultController.FolderMoveRequest(folderBId),
            () -> "it-admin-user"
        )).isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("cycle detected");
    }

    @Test
    @WithMockUser(username = "sourcing-user", authorities = {"document.file.read", "document.file.upload", "document.file.share"})
    void explicitSharingAllowsCrossDepartmentAccess()
    {
        String b64 = Base64.getEncoder().encodeToString(PDF_V1);


        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Vendor_Audit_Restricted.pdf",
                "application/pdf",
                b64,
                null,
                "SOURCING",
                "SUPPLIER",
                null,
                "RESTRICTED"
            ),
            () -> "sourcing-user"
        ).getBody();


        setSecurityContext("logistics-user", "document.file.read");
        assertThatThrownBy(() -> controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "logistics-user"
        )).isInstanceOf(ResponseStatusException.class);


        setSecurityContext("sourcing-user", "document.file.read", "document.file.upload", "document.file.share");
        controller.shareDocument(
            doc.id(),
            new DocumentVaultController.ShareRequest("DEPARTMENT", "LOGISTICS", "DOWNLOAD", 14),
            () -> "sourcing-user"
        );

        // Logistics user is now authorized!
        setSecurityContext("logistics-user", "document.file.read");
        Map<String, Object> token = controller.createDownloadToken(
            doc.id(),
            new DocumentVaultController.TokenRequest(15, null, true),
            () -> "logistics-user"
        );
        assertThat(token.get("token")).isNotNull();
    }

    @Test
    @WithMockUser(username = "it-admin-user", authorities = {"document.file.read", "document.file.upload", "document.file.delete", "document.file.restore", "document.file.permanent_delete"})
    void softDeleteRestoreAndPermanentPurgeWorkflow()
    {
        String b64 = Base64.getEncoder().encodeToString(PDF_V1);

        DocumentVaultService.DocumentDto doc = controller.uploadJson(
            new DocumentVaultController.JsonUploadRequest(
                "Temporary_Checklist.pdf",
                "application/pdf",
                b64,
                null,
                "GLOBAL",
                "GENERAL",
                null,
                "INTERNAL"
            ),
            () -> "it-admin-user"
        ).getBody();


        controller.deleteDocument(doc.id(), () -> "it-admin-user");


        DocumentVaultService.DocumentPage active = controller.listDocuments(null, null, null, null, null, "Temporary_Checklist", false, 1, 10, () -> "it-admin-user");
        assertThat(active.items()).noneMatch(d -> d.id().equals(doc.id()));


        DocumentVaultService.DocumentPage trash = controller.listDocuments(null, null, null, null, null, "Temporary_Checklist", true, 1, 10, () -> "it-admin-user");
        assertThat(trash.items()).anyMatch(d -> d.id().equals(doc.id()));


        ResponseEntity<DocumentVaultService.DocumentDto> restored = controller.restoreDocument(doc.id(), () -> "it-admin-user");
        assertThat(restored.getBody().deletedAt()).isNull();


        active = controller.listDocuments(null, null, null, null, null, "Temporary_Checklist", false, 1, 10, () -> "it-admin-user");
        assertThat(active.items()).anyMatch(d -> d.id().equals(doc.id()));


        controller.deleteDocument(doc.id(), () -> "it-admin-user");
        controller.permanentlyDeleteDocument(doc.id(), () -> "it-admin-user");


        ResponseEntity<DocumentVaultService.DocumentDto> notFound = controller.getDocument(doc.id(), () -> "it-admin-user");
        assertThat(notFound.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }
}
