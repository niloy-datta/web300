package com.shl.operations.security;

import java.sql.DriverManager;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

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
                    { connection.commit(); System.out.println("Existing staff preserved; provisioning skipped."); return; }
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
            connection.commit();
            System.out.println("Initial administrator provisioned; MFA enrollment required.");
        }
    }

    private static String required(String key)
    {
        String value = System.getenv(key);
        if (value == null || value.isBlank()) throw new IllegalArgumentException("Missing environment variable: " + key);
        return value;
    }
}
