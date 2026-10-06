package com.shl.operations.security;

import java.sql.DriverManager;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

/** Explicit pre-deploy migration; never invoked by the HTTP application. */
public final class ProvisionInitialAdmin
{
    private ProvisionInitialAdmin()
    {}

    public static void main(String[] args) throws Exception
    {
        String url = System.getenv("DB_URL");
        if (url == null || url.isBlank()) url = "jdbc:postgresql://" + required("DB_HOST")
            + ":" + System.getenv().getOrDefault("DB_PORT", "5432") + "/" + required("DB_NAME");
        String user = required("DB_USERNAME"), password = required("DB_PASSWORD");
        String name = required("BOOTSTRAP_ADMIN_USERNAME"), secret = required("BOOTSTRAP_ADMIN_PASSWORD");
        if (name.length() > 80 || secret.length() < 16 || secret.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
            throw new IllegalArgumentException("Invalid initial administrator configuration");
        ReleaseSafety.verify("production", "", Boolean.parseBoolean(required("MFA_ENFORCEMENT_ENABLED")), required("MFA_ENCRYPTION_KEY"),
            Boolean.parseBoolean(System.getenv("SHL_ALLOW_PASSWORD_ONLY_LOGIN")));
        Flyway.configure().dataSource(url, user, password).load().migrate();
        try (var connection = DriverManager.getConnection(url, user, password))
        {
            connection.setAutoCommit(false);
            try (var lock = connection.createStatement())
            {
                lock.execute("LOCK TABLE staff_users IN EXCLUSIVE MODE");
                try (var count = lock.executeQuery("SELECT count(*) FROM staff_users"))
                {
                    count.next();
                    if (count.getInt(1) > 0)
                    {
                        provisionRoleAccounts(connection, System.getenv());
                        provisionStaffAccounts(connection, System.getenv());
                        connection.commit();
                        System.out.println("Existing staff preserved; initial administrator provisioning skipped.");
                        return;
                    }
                }
            }
            UUID id = UUID.randomUUID();
            try (var insert = connection.prepareStatement("INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES(?,?,?,'ADMIN',true)"))
            {
                insert.setObject(1, id); insert.setString(2, name);
                insert.setString(3, new BCryptPasswordEncoder(12).encode(secret)); insert.executeUpdate();
            }
            try (var audit = connection.prepareStatement("INSERT INTO audit_events(id,actor,action,entity_type,entity_id,detail) VALUES(?,'deployment','staff.initial.provision','staff_user',?,'Initial administrator provisioned; MFA enrollment required')"))
            {
                audit.setObject(1, UUID.randomUUID()); audit.setObject(2, id); audit.executeUpdate();
            }
            provisionRoleAccounts(connection, System.getenv());
            provisionStaffAccounts(connection, System.getenv());
            connection.commit();
            System.out.println("Initial administrator provisioned; MFA enrollment required.");
        }
    }

    /**
     * One login per staff role, named after the role in lower case (ceo, md, it, bd, ...).
     * A role gets an account only when ROLE_ACCOUNT_&lt;ROLE&gt;_PASSWORD is set; an existing
     * username is never touched, so later password changes made in the app survive redeploys.
     */
    static void provisionRoleAccounts(java.sql.Connection connection, java.util.Map<String, String> env) throws java.sql.SQLException
    {
        var encoder = new BCryptPasswordEncoder(12);
        for (String role : new java.util.TreeSet<>(StaffRoles.ALL))
        {
            if (StaffRoles.ADMIN.equals(role)) continue;
            String secret = env.get("ROLE_ACCOUNT_" + role + "_PASSWORD");
            if (secret == null || secret.isBlank()) continue;
            if (secret.length() < 16 || secret.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
                throw new IllegalArgumentException("Invalid password length for the " + role + " role account");
            String username = role.toLowerCase(java.util.Locale.ROOT);
            try (var exists = connection.prepareStatement("SELECT count(*) FROM staff_users WHERE lower(username)=?"))
            {
                exists.setString(1, username);
                try (var rs = exists.executeQuery())
                {
                    rs.next();
                    if (rs.getInt(1) > 0) continue;
                }
            }
            UUID id = UUID.randomUUID();
            try (var insert = connection.prepareStatement("INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES(?,?,?,?,true)"))
            {
                insert.setObject(1, id); insert.setString(2, username);
                insert.setString(3, encoder.encode(secret)); insert.setString(4, role); insert.executeUpdate();
            }
            try (var audit = connection.prepareStatement("INSERT INTO audit_events(id,actor,action,entity_type,entity_id,detail) VALUES(?,'deployment','staff.role_account.provision','staff_user',?,?)"))
            {
                audit.setObject(1, UUID.randomUUID()); audit.setObject(2, id);
                audit.setString(3, "Role account provisioned for " + role); audit.executeUpdate();
            }
            System.out.println("Role account provisioned: " + username);
        }
    }

    /**
     * One login per named staff member in {@link StaffRoster}, with the role set there. A member gets
     * an account only when their STAFF_PASSWORD_&lt;KEY&gt; is set; an existing username is never touched.
     */
    static void provisionStaffAccounts(java.sql.Connection connection, java.util.Map<String, String> env) throws java.sql.SQLException
    {
        var encoder = new BCryptPasswordEncoder(12);
        for (StaffRoster.Member member : StaffRoster.MEMBERS)
        {
            String secret = env.get(member.passwordVariable());
            if (secret == null || secret.isBlank()) continue;
            if (secret.length() < 16 || secret.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
                throw new IllegalArgumentException("Invalid password length for staff account " + member.username());
            if (!StaffRoles.ALL.contains(member.role()))
                throw new IllegalArgumentException("Unknown role for staff account " + member.username());
            try (var exists = connection.prepareStatement("SELECT count(*) FROM staff_users WHERE lower(username)=?"))
            {
                exists.setString(1, member.username());
                try (var rs = exists.executeQuery())
                {
                    rs.next();
                    if (rs.getInt(1) > 0) continue;
                }
            }
            UUID id = UUID.randomUUID();
            try (var insert = connection.prepareStatement("INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES(?,?,?,?,true)"))
            {
                insert.setObject(1, id); insert.setString(2, member.username());
                insert.setString(3, encoder.encode(secret)); insert.setString(4, member.role()); insert.executeUpdate();
            }
            try (var audit = connection.prepareStatement("INSERT INTO audit_events(id,actor,action,entity_type,entity_id,detail) VALUES(?,'deployment','staff.named_account.provision','staff_user',?,?)"))
            {
                audit.setObject(1, UUID.randomUUID()); audit.setObject(2, id);
                audit.setString(3, "Staff account provisioned for " + member.username() + " as " + member.role()); audit.executeUpdate();
            }
            System.out.println("Staff account provisioned: " + member.username());
        }
    }

    private static String required(String key)
    {
        String value = System.getenv(key);
        if (value == null || value.isBlank()) throw new IllegalArgumentException("Missing environment variable: " + key);
        return value;
    }
}
