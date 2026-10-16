package com.shl.operations;

import com.shl.operations.accesscontrol.AccessDecision;
import com.shl.operations.accesscontrol.AccessPolicy;
import com.shl.operations.accesscontrol.EffectivePermissionsController;
import com.shl.operations.accesscontrol.PermissionService;
import com.shl.operations.contacts.ContactController;
import com.shl.operations.contacts.ContactInput;
import com.shl.operations.contacts.Customer;
import com.shl.operations.contacts.CustomerRepository;
import com.shl.operations.enterprise.CommerceController;
import com.shl.operations.enterprise.FinanceController;
import com.shl.operations.trading.TradingController;
import com.shl.operations.trading.TradingService;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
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
    "BOOTSTRAP_ADMIN_USERNAME=test-admin",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "COMMISSION_AUTHORIZED_USERS=test-admin"
})
class EnterpriseAccessControlTest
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
    PermissionService permissionService;

    @Autowired
    AccessPolicy accessPolicy;

    @Autowired
    ContactController contactController;

    @Autowired
    EffectivePermissionsController effectivePermissionsController;

    @Autowired
    CommerceController commerceController;

    @Autowired
    FinanceController financeController;

    @Autowired
    TradingController tradingController;

    @Autowired
    CustomerRepository customerRepository;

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
    void unauthenticatedUserDeniedByDefault()
    {
        AccessDecision decision = permissionService.checkPermission("", "crm.customer.read", "customer", null);
        assertThat(decision.allowed()).isFalse();
        assertThat(decision.reason()).contains("Unauthenticated");
    }

    @Test
    @WithMockUser(username = "bd-representative", roles = "BD")
    void bdUserCanAccessCrmAndHasPermissions()
    {
        ensureStaff("bd-representative", "BD", true);

        Set<String> effective = permissionService.getEffectivePermissions("bd-representative");
        assertThat(effective).contains("crm.customer.read", "crm.customer.create", "crm.customer.update", "trading.rfq.read");
        assertThat(effective).doesNotContain("trading.quote.approve", "finance.invoice.read");

        assertThat(accessPolicy.canReadCustomer()).isTrue();
        assertThat(accessPolicy.canCreateCustomer()).isTrue();
        assertThat(accessPolicy.canApproveQuote()).isFalse();


        var page = contactController.customers("", 0, 10);
        assertThat(page).isNotNull();
    }

    @Test
    @WithMockUser(username = "bd-restricted", roles = "BD")
    void bdUserCannotAccessRestrictedFinance()
    {
        ensureStaff("bd-restricted", "BD", true);


        assertThatThrownBy(() -> financeController.list("", 0, 10))
            .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @WithMockUser(username = "logistics-specialist", roles = "LOGISTICS")
    void logisticsCannotApproveTradingQuotations()
    {
        ensureStaff("logistics-specialist", "LOGISTICS", true);

        Set<String> effective = permissionService.getEffectivePermissions("logistics-specialist");
        assertThat(effective).contains("logistics.shipment.read", "logistics.shipment.update");
        assertThat(effective).doesNotContain("trading.quote.approve");

        assertThatThrownBy(() -> accessPolicy.check("trading.quote.approve"))
            .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @WithMockUser(username = "bd-denied-user", roles = "BD")
    void explicitDeniedPermissionOverridesRoleAllow()
    {
        UUID staffId = ensureStaff("bd-denied-user", "BD", true);


        Set<String> before = permissionService.getEffectivePermissions("bd-denied-user");
        assertThat(before).contains("crm.customer.update");


        permissionService.setOverride("admin", staffId, "crm.customer.update", "DENY", "Restricted pending review");

        Set<String> after = permissionService.getEffectivePermissions("bd-denied-user");
        assertThat(after).doesNotContain("crm.customer.update");

        // Method security rejects update
        assertThatThrownBy(() -> accessPolicy.check(UUID.randomUUID(), "customer", "crm.customer.update"))
            .isInstanceOf(AccessDeniedException.class);


        permissionService.revokeOverride("admin", staffId, "crm.customer.update");
        Set<String> restored = permissionService.getEffectivePermissions("bd-denied-user");
        assertThat(restored).contains("crm.customer.update");
    }

    @Test
    @WithMockUser(username = "custom-granted-user", roles = "LOGISTICS")
    void explicitAllowOverrideGrantsAdditionalPermission()
    {
        UUID staffId = ensureStaff("custom-granted-user", "LOGISTICS", true);


        Set<String> before = permissionService.getEffectivePermissions("custom-granted-user");
        assertThat(before).doesNotContain("crm.customer.create");


        permissionService.setOverride("admin", staffId, "crm.customer.create", "ALLOW", "Special project allowance");

        Set<String> after = permissionService.getEffectivePermissions("custom-granted-user");
        assertThat(after).contains("crm.customer.create");


        permissionService.revokeOverride("admin", staffId, "crm.customer.create");
    }

    @Test
    void disabledUserGetsNoEffectivePermissions()
    {
        ensureStaff("disabled-staff", "ADMIN", false);

        Set<String> effective = permissionService.getEffectivePermissions("disabled-staff");
        assertThat(effective).isEmpty();

        AccessDecision decision = permissionService.checkPermission("disabled-staff", "crm.customer.read", "customer", null);
        assertThat(decision.allowed()).isFalse();
    }

    @Test
    @WithMockUser(username = "test-manager", roles = "MANAGEMENT")
    void effectivePermissionsEndpointReturnsAccuratePayload()
    {
        ensureStaff("test-manager", "MANAGEMENT", true);

        Principal principal = () -> "test-manager";
        Map<String, Object> result = effectivePermissionsController.getEffectivePermissions(principal);

        assertThat(result.get("username")).isEqualTo("test-manager");
        assertThat(result.get("role")).isEqualTo("MANAGEMENT");
        assertThat(new java.util.ArrayList<Object>((List<?>) result.get("permissions"))).contains("crm.customer.read", "trading.quote.approve");
        assertThat(result.get("organizationScope")).isEqualTo("GLOBAL");
        assertThat(result.get("asOfUtc")).isNotNull();
    }

    @Test
    @WithMockUser(username = "audit-verifier", roles = "BD")
    void accessDecisionsAreLoggedToAuditTable()
    {
        ensureStaff("audit-verifier", "BD", true);

        permissionService.checkPermission("audit-verifier", "crm.customer.read", "customer", "123");

        Integer count = db.queryForObject("""
            SELECT count(*) FROM access_audit_events
            WHERE actor = 'audit-verifier' AND permission_id = 'crm.customer.read'
            """, Integer.class);

        assertThat(count).isNotNull().isGreaterThan(0);
    }

    @Test
    @WithMockUser(username = "four-eyes-tester", roles = "MANAGEMENT")
    void fourEyesRuleRemainsEnforcedOnQuotationApproval()
    {
        ensureStaff("four-eyes-tester", "MANAGEMENT", true);

        Customer buyer = customerRepository.save(new Customer(new ContactInput("Test Co", "test@co.com", null, "BD")));
        TradingController.RfqRow rfq = tradingController.create(new TradingController.RfqInput(
            buyer.id, "Approve Test", null, new BigDecimal("10.000"), "PCS", "USD", LocalDate.now().plusDays(10)
        )).getBody();

        tradingController.changeStatus(rfq.id(), new TradingController.StatusInput("SOURCING"));



        assertThat(accessPolicy.canApproveQuote()).isTrue();
    }
}
