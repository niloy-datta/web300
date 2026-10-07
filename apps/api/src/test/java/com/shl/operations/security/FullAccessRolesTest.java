package com.shl.operations.security;

import com.shl.operations.accesscontrol.PermissionService;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;

/** CEO, MD and IT hold every ADMIN permission; every other role keeps its scoped access. */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=full-access-bootstrap",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "MFA_ENCRYPTION_KEY=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
})
class FullAccessRolesTest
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

    @Autowired PermissionService permissions;
    @Autowired JdbcTemplate db;

    private String staff(String role)
    {
        String name = role.toLowerCase() + "-" + UUID.randomUUID().toString().substring(0, 8);
        db.update("INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES (?,?,'x',?,true)",
            UUID.randomUUID(), name, role);
        return name;
    }

    @Test
    void ceoMdAndItHoldEveryAdminPermission()
    {
        var admin = permissions.getEffectivePermissions(staff("ADMIN"));
        assertThat(admin).isNotEmpty();
        for (String role : new String[] {"CEO", "MD", "IT"})
        {
            assertThat(permissions.getEffectivePermissions(staff(role))).as(role).isEqualTo(admin);
        }
    }

    @Test
    void scopedRolesStayScoped()
    {
        var admin = permissions.getEffectivePermissions(staff("ADMIN"));
        for (String role : new String[] {"MANAGEMENT", "BD", "SOURCING", "LOGISTICS", "FINANCE"})
        {
            var scoped = permissions.getEffectivePermissions(staff(role));
            assertThat(scoped).as(role).doesNotContain("security.permission.grant");
            assertThat(admin).as(role).containsAll(scoped);
        }
    }

    @Autowired javax.sql.DataSource dataSource;
    @Autowired org.springframework.security.crypto.password.PasswordEncoder encoder;

    @Test
    void roleAccountsAreProvisionedOncePerConfiguredRole() throws Exception
    {
        String ceoSecret = "ceo-role-account-secret-0001";
        var env = java.util.Map.of(
            "ROLE_ACCOUNT_CEO_PASSWORD", ceoSecret,
            "ROLE_ACCOUNT_FINANCE_PASSWORD", "finance-role-account-secret-01");
        db.update("DELETE FROM staff_users WHERE lower(username) IN ('ceo','finance','md')");
        try (var connection = dataSource.getConnection())
        {
            ProvisionInitialAdmin.provisionRoleAccounts(connection, env);

            ProvisionInitialAdmin.provisionRoleAccounts(connection,
                java.util.Map.of("ROLE_ACCOUNT_CEO_PASSWORD", "a-different-secret-for-ceo-02"));
        }
        assertThat(db.queryForObject("SELECT role FROM staff_users WHERE username='ceo'", String.class)).isEqualTo("CEO");
        assertThat(db.queryForObject("SELECT role FROM staff_users WHERE username='finance'", String.class)).isEqualTo("FINANCE");
        assertThat(db.queryForObject("SELECT count(*) FROM staff_users WHERE username='md'", Integer.class)).isZero();
        String hash = db.queryForObject("SELECT password_hash FROM staff_users WHERE username='ceo'", String.class);
        assertThat(encoder.matches(ceoSecret, hash)).isTrue();
    }

    @Test
    void namedStaffGetTheirOwnLoginWithTheirRole() throws Exception
    {
        String secret = "staff-secret-for-the-ceo-01";
        db.update("DELETE FROM staff_users WHERE lower(username) IN ('demo-ceo-1@example.invalid','demo-finance-10@example.invalid')");
        var ceo = StaffRoster.MEMBERS.stream().filter(m -> m.username().equals("demo-ceo-1@example.invalid")).findFirst().orElseThrow();
        assertThat(ceo.passwordVariable()).isEqualTo("STAFF_PASSWORD_DEMO_CEO_1_EXAMPLE_INVALID");
        try (var connection = dataSource.getConnection())
        {
            ProvisionInitialAdmin.provisionStaffAccounts(connection, java.util.Map.of(ceo.passwordVariable(), secret));
            ProvisionInitialAdmin.provisionStaffAccounts(connection,
                java.util.Map.of(ceo.passwordVariable(), "a-different-secret-for-ceo-02"));
        }
        assertThat(db.queryForObject("SELECT role FROM staff_users WHERE username='demo-ceo-1@example.invalid'", String.class)).isEqualTo("CEO");
        assertThat(db.queryForObject("SELECT count(*) FROM staff_users WHERE username='demo-finance-10@example.invalid'", Integer.class)).isZero();
        String hash = db.queryForObject("SELECT password_hash FROM staff_users WHERE username='demo-ceo-1@example.invalid'", String.class);
        assertThat(encoder.matches(secret, hash)).isTrue();
        assertThat(StaffRoster.MEMBERS).allSatisfy(m -> assertThat(StaffRoles.ALL).contains(m.role()));
    }

        @Test
    void fullAccessRolesCarryAdminAuthority()
    {
        for (String role : new String[] {"CEO", "MD"})
        {
            assertThat(StaffRoles.authorities(role)).extracting(GrantedAuthority::getAuthority)
                .containsExactly("ROLE_" + role, "ROLE_ADMIN");
            assertThat(StaffRoles.accessRole(role)).isEqualTo("ADMIN");
        }

        assertThat(StaffRoles.authorities("IT")).extracting(GrantedAuthority::getAuthority)
            .containsExactly("ROLE_IT", "ROLE_ADMIN", "ACCOUNT_ADMIN");
        assertThat(StaffRoles.accessRole("IT")).isEqualTo("ADMIN");
        assertThat(StaffRoles.authorities("ADMIN")).extracting(GrantedAuthority::getAuthority)
            .containsExactly("ROLE_ADMIN", "ACCOUNT_ADMIN");
        assertThat(StaffRoles.authorities("BD")).extracting(GrantedAuthority::getAuthority)
            .containsExactly("ROLE_BD");
        assertThat(StaffRoles.accessRole("FINANCE")).isEqualTo("FINANCE");
    }
}
