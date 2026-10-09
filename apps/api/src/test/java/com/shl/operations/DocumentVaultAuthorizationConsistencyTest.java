package com.shl.operations;

import com.shl.operations.documents.vault.DocumentAccessPolicy;
import com.shl.operations.documents.vault.DocumentVaultController;
import com.shl.operations.documents.vault.DocumentVaultService;
import com.shl.operations.security.BearerSessionFilter;
import com.shl.operations.security.SessionService;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Authorization consistency through the REAL authentication path: password login issues a session,
 * {@link BearerSessionFilter} turns the bearer token into a security context carrying only the
 * role authority, and the vault authorizes from database-effective permissions.
 */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=admin-authz",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "COMMISSION_AUTHORIZED_USERS=authz-commission",
    "shl.storage.root=target/vault-authz-storage",
    "shl.vault.purge-recovery.enabled=false"
})
class DocumentVaultAuthorizationConsistencyTest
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

    private static final String PASSWORD = "integration-password-0123456789";
    private static final byte[] PDF = "%PDF-1.7\n1 0 obj\n<< /Title (Authz) >>\nendobj\ntrailer\n<<>>\n%%EOF".getBytes(StandardCharsets.US_ASCII);

    @Autowired DocumentVaultController controller;
    @Autowired DocumentVaultService service;
    @Autowired DocumentAccessPolicy accessPolicy;
    @Autowired SessionService sessions;
    @Autowired BearerSessionFilter sessionFilter;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate db;

    @BeforeEach
    void seed()
    {
        seedUser("authz-sourcing", "SOURCING");
        seedUser("authz-logistics", "LOGISTICS");
        seedUser("authz-admin", "ADMIN");
        seedUser("authz-commission", "FINANCE");
        seedUser("authz-finance", "FINANCE");
        db.update("DELETE FROM user_permission_overrides WHERE staff_id IN (SELECT id FROM staff_users WHERE username LIKE 'authz-%')");
        db.update("DELETE FROM auth_login_limits");
    }

    @AfterEach
    void clear()
    {
        SecurityContextHolder.clearContext();
    }

    @Test
    void realSessionCarriesOnlyRoleAuthorityAndDatabasePermissionsAuthorize()
    {
        String token = login("authz-sourcing");
        authenticate(token);

        assertThat(SecurityContextHolder.getContext().getAuthentication().getAuthorities())
            .extracting(GrantedAuthority::getAuthority).containsExactly("ROLE_SOURCING");


        DocumentVaultService.DocumentDto doc = upload("Real_Session.pdf", "SOURCING", "SUPPLIER", "INTERNAL", "authz-sourcing");
        assertThat(controller.listDocuments(null, null, null, null, null, "Real_Session", false, 1, 10, () -> "authz-sourcing").items())
            .anyMatch(d -> d.id().equals(doc.id()));
        String dl = downloadToken(doc.id(), "authz-sourcing");
        assertThat(controller.downloadFile(dl).getBody()).isEqualTo(PDF);
    }

    @Test
    void expiredRevokedAndDisabledSessionsAreNotAuthenticated()
    {
        String expired = login("authz-sourcing");
        // Age the session past its 8-hour TTL (auth_sessions requires expires_at > created_at).
        db.update("""
            UPDATE auth_sessions SET created_at = now() - interval '9 hours', expires_at = now() - interval '1 hour'
            WHERE token_hash = encode(sha256(convert_to(?, 'UTF8')), 'hex')
            """, expired);
        assertThat(sessions.validate(expired)).isNull();
        authenticate(expired);
        assertThat(SecurityContextHolder.getContext().getAuthentication()).isNull();
        assertThatThrownBy(() -> controller.listDocuments(null, null, null, null, null, null, false, 1, 10, () -> "authz-sourcing"))
            .isInstanceOf(AuthenticationCredentialsNotFoundException.class);

        String revoked = login("authz-sourcing");
        assertThat(sessions.revokeCurrent(revoked)).isTrue();
        assertThat(sessions.validate(revoked)).isNull();

        String live = login("authz-logistics");
        db.update("UPDATE staff_users SET enabled = false WHERE username = 'authz-logistics'");
        assertThat(sessions.validate(live)).isNull();
    }

    @Test
    void revokedPermissionIsNotRestoredByStaleOrForgedAuthorities()
    {
        String token = login("authz-sourcing");
        authenticate(token);
        DocumentVaultService.DocumentDto doc = upload("Revoked_Read.pdf", "SOURCING", "SUPPLIER", "INTERNAL", "authz-sourcing");

        deny("authz-sourcing", "document.file.read");

        // Same live session: the database revocation applies immediately.
        assertThatThrownBy(() -> controller.getDocument(doc.id(), () -> "authz-sourcing"))
            .isInstanceOf(AccessDeniedException.class);
        assertThat(accessPolicy.resolveUser("authz-sourcing").permissions()).doesNotContain("document.file.read");
        assertThat(service.getDocument(doc.id(), "authz-sourcing")).isEmpty();


        SecurityContextHolder.getContext().setAuthentication(
            new org.springframework.security.authentication.UsernamePasswordAuthenticationToken("authz-sourcing", null, List.of(
                new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_SOURCING"),
                new org.springframework.security.core.authority.SimpleGrantedAuthority("document.file.read"))));
        assertThatThrownBy(() -> controller.getDocument(doc.id(), () -> "authz-sourcing"))
            .isInstanceOf(AccessDeniedException.class);
        assertThat(accessPolicy.resolveUser("authz-sourcing").permissions()).doesNotContain("document.file.read");
    }

    @Test
    void demotedRoleTakesEffectOnTheNextRequest()
    {
        String token = login("authz-admin");
        authenticate(token);
        DocumentVaultService.FolderRecord folder = controller.createFolder(
            new DocumentVaultController.FolderRequest("Demotion_" + UUID.randomUUID(), null, "GLOBAL"), () -> "authz-admin").getBody();
        assertThat(folder).isNotNull();

        db.update("UPDATE staff_users SET role = 'LOGISTICS' WHERE username = 'authz-admin'");

        // The session row is re-joined to staff_users on every request: the role is live.
        SecurityContextHolder.clearContext();
        authenticate(token);
        assertThat(SecurityContextHolder.getContext().getAuthentication().getAuthorities())
            .extracting(GrantedAuthority::getAuthority).containsExactly("ROLE_LOGISTICS");
        assertThatThrownBy(() -> controller.createFolder(
            new DocumentVaultController.FolderRequest("Demoted_" + UUID.randomUUID(), null, "GLOBAL"), () -> "authz-admin"))
            .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> controller.getGlobalAuditLogs(() -> "authz-admin"))
            .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void outstandingTokenStopsWorkingWhenIssuerIsDisabledOrLosesPermission()
    {
        authenticate(login("authz-sourcing"));
        DocumentVaultService.DocumentDto doc = upload("Issuer_Changes.pdf", "SOURCING", "SUPPLIER", "INTERNAL", "authz-sourcing");
        String beforeDisable = downloadToken(doc.id(), "authz-sourcing");
        String beforeDeny = downloadToken(doc.id(), "authz-sourcing");

        db.update("UPDATE staff_users SET enabled = false WHERE username = 'authz-sourcing'");
        SecurityContextHolder.clearContext();
        assertForbidden(() -> controller.downloadFile(beforeDisable));

        db.update("UPDATE staff_users SET enabled = true WHERE username = 'authz-sourcing'");
        deny("authz-sourcing", "document.file.read");
        assertForbidden(() -> controller.downloadFile(beforeDeny));

        // Denials are not silent: each one is durably audited against the token issuer.
        assertThat(db.queryForObject("""
            SELECT count(*) FROM document_audit_logs
            WHERE document_id = ? AND action = 'ACCESS_DENIED' AND actor = 'authz-sourcing' AND detail LIKE 'Token download denied%'
            """, Long.class, doc.id())).isEqualTo(2);
        // And the tokens were not consumed by the refused attempts.
        assertThat(db.queryForObject("SELECT count(*) FROM document_access_tokens WHERE document_id = ? AND used = true", Long.class, doc.id())).isZero();
    }

    @Test
    void revokedShareInvalidatesTokensIssuedThroughIt()
    {
        authenticate(login("authz-sourcing"));
        DocumentVaultService.DocumentDto doc = upload("Shared_Then_Revoked.pdf", "SOURCING", "SUPPLIER", "RESTRICTED", "authz-sourcing");
        controller.shareDocument(doc.id(), new DocumentVaultController.ShareRequest("USER", "authz-logistics", "DOWNLOAD", 7), () -> "authz-sourcing");
        UUID shareId = controller.listShares(doc.id(), () -> "authz-sourcing").getFirst().id();

        authenticate(login("authz-logistics"));
        String sharedToken = downloadToken(doc.id(), "authz-logistics");

        authenticate(login("authz-sourcing"));
        controller.revokeShare(doc.id(), shareId, () -> "authz-sourcing");

        SecurityContextHolder.clearContext();
        assertForbidden(() -> controller.downloadFile(sharedToken));
    }

    @Test
    void sharingCannotEscalatePrivilegeOrCrossDepartmentBoundaries()
    {
        authenticate(login("authz-sourcing"));
        DocumentVaultService.DocumentDto doc = upload("No_Escalation.pdf", "SOURCING", "SUPPLIER", "RESTRICTED", "authz-sourcing");
        controller.shareDocument(doc.id(), new DocumentVaultController.ShareRequest("USER", "authz-logistics", "DOWNLOAD", 7), () -> "authz-sourcing");

        authenticate(login("authz-logistics"));

        assertForbidden(() -> controller.shareDocument(doc.id(),
            new DocumentVaultController.ShareRequest("USER", "authz-finance", "VIEW", 7), () -> "authz-logistics"));
        assertForbidden(() -> controller.uploadVersionJson(doc.id(), new DocumentVaultController.JsonVersionRequest(
            "Escalated.pdf", "application/pdf", Base64.getEncoder().encodeToString(PDF), "x"), () -> "authz-logistics"));

        authenticate(login("authz-sourcing"));
        DocumentVaultService.DocumentDto other = upload("Not_Shared.pdf", "SOURCING", "SUPPLIER", "RESTRICTED", "authz-sourcing");
        authenticate(login("authz-logistics"));
        assertThat(controller.getDocument(other.id(), () -> "authz-logistics").getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);


        authenticate(login("authz-sourcing"));
        deny("authz-sourcing", "document.file.share");
        assertThatThrownBy(() -> controller.shareDocument(doc.id(),
            new DocumentVaultController.ShareRequest("USER", "authz-finance", "VIEW", 7), () -> "authz-sourcing"))
            .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void commissionDocumentsStayConfidentialFromAdminsAndManagementFolders()
    {
        authenticate(login("authz-commission"));
        DocumentVaultService.DocumentDto doc = upload("Commission_Authz.pdf", "FINANCE", "COMMISSION", "CONFIDENTIAL", "authz-commission");
        assertThat(downloadToken(doc.id(), "authz-commission")).isNotBlank();

        authenticate(login("authz-admin"));
        assertThat(controller.getDocument(doc.id(), () -> "authz-admin").getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(controller.listDocuments(null, null, "COMMISSION", null, null, null, false, 1, 50, () -> "authz-admin").items())
            .noneMatch(d -> d.id().equals(doc.id()));
        assertForbidden(() -> controller.createDownloadToken(doc.id(), new DocumentVaultController.TokenRequest(5, null, true), () -> "authz-admin"));
        assertThat(controller.getGlobalAuditLogs(() -> "authz-admin")).noneMatch(a -> doc.id().equals(a.documentId()));
        assertThat(controller.getMetrics(() -> "authz-admin").byClassification().getOrDefault("CONFIDENTIAL", 0L))
            .isEqualTo(db.queryForObject("""
                SELECT count(*) FROM document_records
                WHERE deleted_at IS NULL AND classification = 'CONFIDENTIAL' AND entity_type <> 'COMMISSION'
                """, Long.class));


        authenticate(login("authz-finance"));
        assertThat(controller.getDocument(doc.id(), () -> "authz-finance").getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);


        authenticate(login("authz-commission"));
        assertForbidden(() -> controller.shareDocument(doc.id(),
            new DocumentVaultController.ShareRequest("DEPARTMENT", "FINANCE", "VIEW", 7), () -> "authz-commission"));
    }



    private String login(String username)
    {
        return sessions.login(username, PASSWORD).token();
    }

    /** Runs the production bearer filter exactly as an HTTP request would. */
    private void authenticate(String token)
    {
        SecurityContextHolder.clearContext();
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/documents");
        request.addHeader("Authorization", "Bearer " + token);
        try
        {
            sessionFilter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());
        } catch (Exception e)
        {
            throw new IllegalStateException(e);
        }
    }

    private DocumentVaultService.DocumentDto upload(String name, String dept, String entity, String classification, String actor)
    {
        return controller.uploadJson(new DocumentVaultController.JsonUploadRequest(
            name, "application/pdf", Base64.getEncoder().encodeToString(PDF), null, dept, entity, null, classification
        ), () -> actor).getBody();
    }

    private String downloadToken(UUID documentId, String actor)
    {
        Map<String, Object> response = controller.createDownloadToken(
            documentId, new DocumentVaultController.TokenRequest(15, null, true), () -> actor);
        return (String) response.get("token");
    }

    private void assertForbidden(org.assertj.core.api.ThrowableAssert.ThrowingCallable call)
    {
        assertThatThrownBy(call)
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    private void seedUser(String username, String role)
    {
        db.update("""
            INSERT INTO staff_users (id, username, password_hash, role, enabled)
            VALUES (gen_random_uuid(), ?, ?, ?, true)
            ON CONFLICT (username) DO UPDATE SET role = EXCLUDED.role, enabled = true, password_hash = EXCLUDED.password_hash
            """, username, encoder.encode(PASSWORD), role);
    }

    private void deny(String username, String permission)
    {
        db.update("""
            INSERT INTO user_permission_overrides (id, staff_id, permission_id, grant_type, granted_by, reason)
            SELECT gen_random_uuid(), id, ?, 'DENY', 'test', 'revocation under test' FROM staff_users WHERE username = ?
            ON CONFLICT (staff_id, permission_id) DO UPDATE SET grant_type = 'DENY'
            """, permission, username);
    }
}
