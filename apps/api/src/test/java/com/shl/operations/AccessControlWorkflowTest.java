package com.shl.operations;

import com.shl.operations.accesscontrol.AccessControlController;
import com.shl.operations.accesscontrol.PermissionService;
import com.shl.operations.contacts.ContactController;
import com.shl.operations.contacts.ContactInput;
import com.shl.operations.contacts.Supplier;
import java.security.Principal;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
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
    "BOOTSTRAP_ADMIN_USERNAME=admin-governance",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "COMMISSION_AUTHORIZED_USERS=admin-governance"
})
class AccessControlWorkflowTest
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
    AccessControlController accessControlController;

    @Autowired
    PermissionService permissionService;

    @Autowired
    ContactController contactController;

    @Autowired
    JdbcTemplate db;

    private UUID ensureStaff(String username, String role, boolean enabled)
    {
        List<UUID> existing = db.query("SELECT id FROM staff_users WHERE username = ?",
            (rs, i) -> rs.getObject(1, UUID.class), username);
        if (!existing.isEmpty())
        {
            UUID id = existing.getFirst();
            db.update("UPDATE staff_users SET role = ?, enabled = ? WHERE id = ?", role, enabled, id);
            return id;
        }
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO staff_users (id, username, password_hash, role, enabled)
            VALUES (?, ?, '$2a$10$abcdefghijklmnopqrstuvwxyz01234567890123456789012345', ?, ?)
            """, id, username, role, enabled);
        return id;
    }

    @Test
    @WithMockUser(username = "admin-user", roles = {"ADMIN"})
    void listPermissionsCatalogAndUsers()
    {
        ensureStaff("admin-user", "ADMIN", true);
        List<Map<String, Object>> permissions = accessControlController.listPermissions();
        assertThat(permissions).isNotEmpty();
        assertThat(permissions).anyMatch(p -> "sourcing.supplier.update".equals(p.get("id")));
        assertThat(permissions).anyMatch(p -> "security.permission.grant".equals(p.get("id")));


        assertThat(permissions).allSatisfy(p -> assertThat(p.get("granted_roles")).isInstanceOf(List.class));
        assertThat(permissions)
            .filteredOn(p -> "security.permission.grant".equals(p.get("id")))
            .allSatisfy(p -> assertThat((List<Object>) p.get("granted_roles")).contains("ADMIN"));

        List<Map<String, Object>> users = accessControlController.listUsers();
        assertThat(users).isNotEmpty();
        assertThat(users).anyMatch(u -> "admin-user".equals(u.get("username")));
    }

    @Test
    @WithMockUser(username = "bd-user", roles = {"BD"})
    void nonAdminCannotManageOverrides()
    {
        UUID targetId = ensureStaff("target-staff", "LOGISTICS", true);
        Principal bdPrincipal = () -> "bd-user";

        assertThatThrownBy(() -> accessControlController.setOverride(
            targetId,
            new AccessControlController.OverrideRequest("trading.rfq.create", "ALLOW", "Escalation"),
            bdPrincipal
        )).isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @WithMockUser(username = "admin-gov", roles = {"ADMIN"})
    void adminOverrideLifecycleAndConfidentialityGuard()
    {
        ensureStaff("admin-gov", "ADMIN", true);
        UUID staffId = ensureStaff("logistics-test-user", "LOGISTICS", true);
        Principal adminPrincipal = () -> "admin-gov";


        Set<String> initialPerms = permissionService.getEffectivePermissions("logistics-test-user");
        assertThat(initialPerms).doesNotContain("trading.rfq.create");


        accessControlController.setOverride(
            staffId,
            new AccessControlController.OverrideRequest("trading.rfq.create", "ALLOW", "Temporary procurement support"),
            adminPrincipal
        );

        Set<String> updatedPerms = permissionService.getEffectivePermissions("logistics-test-user");
        assertThat(updatedPerms).contains("trading.rfq.create");


        List<Map<String, Object>> overrides = accessControlController.getUserOverrides(staffId);
        assertThat(overrides).hasSize(1);
        assertThat(overrides.getFirst().get("permission_id")).isEqualTo("trading.rfq.create");


        assertThatThrownBy(() -> accessControlController.setOverride(
            staffId,
            new AccessControlController.OverrideRequest("finance.commission.read", "ALLOW", "Unauthorized bypass"),
            adminPrincipal
        )).isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("Confidential commission privileges cannot be granted");


        accessControlController.revokeOverride(staffId, "trading.rfq.create", adminPrincipal);
        Set<String> revertedPerms = permissionService.getEffectivePermissions("logistics-test-user");
        assertThat(revertedPerms).doesNotContain("trading.rfq.create");


        List<Map<String, Object>> auditEvents = accessControlController.listAuditEvents("admin-gov", null, 20);
        assertThat(auditEvents).isNotEmpty();
    }

    @Test
    @WithMockUser(username = "sourcing-gov-user", roles = {"SOURCING"})
    void sourcingRoleCanManageSuppliers()
    {
        ensureStaff("sourcing-gov-user", "SOURCING", true);


        var page = contactController.suppliers("", 0, 10);
        assertThat(page).isNotNull();


        ContactInput input = new ContactInput("Global Steel Ltd", "supplier@steel.com", "+1234567890", "China");
        var response = contactController.createSupplier(input);
        Supplier saved = response.getBody();
        assertThat(saved).isNotNull();
        assertThat(saved.name).isEqualTo("Global Steel Ltd");


        ContactInput updateInput = new ContactInput("Global Steel Holdings", "supplier@steel.com", "+1234567890", "China");
        Supplier updated = contactController.updateSupplier(saved.id, updateInput);
        assertThat(updated.name).isEqualTo("Global Steel Holdings");
    }

    @Test
    @WithMockUser(username = "unauthorized-supplier-user", roles = {"LOGISTICS"})
    void unauthorizedRoleCannotModifySuppliers()
    {
        ensureStaff("unauthorized-supplier-user", "LOGISTICS", true);
        ContactInput input = new ContactInput("Denied Supplier", "denied@supplier.com", "+111222333", "Singapore");


        assertThatThrownBy(() -> contactController.createSupplier(input))
            .isInstanceOf(AccessDeniedException.class);
    }
}
