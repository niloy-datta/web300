package com.shl.operations;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.HexFormat;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Verifies V38/V39 on a fresh PostgreSQL install and on an upgrade from a POPULATED V37 database,
 * using Flyway exactly as the application does. Historical migrations are applied unmodified.
 */
class VaultMigrationUpgradeTest
{

    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17.6");
    static
    {
        postgres.start();
    }

    // Raw bearer tokens as they existed before hash-only persistence.
    private static final String PRE_V37_RAW = "a".repeat(64);          // V37 backfill: token_hash = token
    private static final String V37_UNUSED_RAW = "b".repeat(64);
    private static final String V37_MULTI_USED_RAW = "c".repeat(64);
    private static final String V37_EXPIRED_RAW = "d".repeat(64);

    @Test
    void freshInstallMigratesToLatestAndValidates() throws Exception
    {
        String url = database("fresh_install");
        Flyway flyway = flyway(url, null);
        flyway.migrate();
        flyway.validate();

        assertThat(flyway.info().current().getVersion().getVersion()).isEqualTo("47");
        try (Connection c = connect(url))
        {
            assertThat(scalar(c, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'document_access_tokens' AND column_name = 'token'")).isZero();
            assertThat(scalar(c, "SELECT count(*) FROM pg_constraint WHERE conname = 'pk_document_access_tokens'")).isEqualTo(1);
            assertThat(scalar(c, "SELECT count(*) FROM pg_constraint WHERE conname = 'ck_document_records_status'")).isEqualTo(1);
            assertThat(scalar(c, """
                SELECT count(*) FROM information_schema.columns
                WHERE table_name = 'document_records'
                  AND column_name IN ('status', 'purge_requested_at', 'purge_requested_by', 'purge_attempts', 'purge_last_error')
                """)).isEqualTo(5);
            assertThat(scalar(c, "SELECT character_maximum_length FROM information_schema.columns WHERE table_name = 'document_audit_logs' AND column_name = 'detail'")).isEqualTo(2000);
        }
    }

    @Test
    void populatedV37DatabaseUpgradesWithoutPersistingOrHonouringLegacyTokens() throws Exception
    {
        String url = database("upgrade_from_v37");
        flyway(url, "37").migrate();

        UUID active = UUID.randomUUID();
        UUID trashed = UUID.randomUUID();
        UUID quarantined = UUID.randomUUID();
        UUID commission = UUID.randomUUID();
        try (Connection c = connect(url))
        {
            insertDocument(c, active, "GENERAL", false, false);
            insertDocument(c, trashed, "GENERAL", true, false);
            insertDocument(c, quarantined, "GENERAL", false, true);
            insertDocument(c, commission, "COMMISSION", false, false);

            insertToken(c, PRE_V37_RAW, PRE_V37_RAW, active, false, true, "now() + interval '30 minutes'");
            insertToken(c, V37_UNUSED_RAW, sha256(V37_UNUSED_RAW), active, false, true, "now() + interval '30 minutes'");
            insertToken(c, V37_MULTI_USED_RAW, sha256(V37_MULTI_USED_RAW), active, true, false, "now() + interval '30 minutes'");
            insertToken(c, V37_EXPIRED_RAW, sha256(V37_EXPIRED_RAW), active, true, true, "now() - interval '1 day'");

            exec(c, "INSERT INTO document_audit_logs (id, document_id, actor, action, detail) VALUES (gen_random_uuid(), '"
                + commission + "', 'legacy', 'UPLOAD', 'commission upload')");
        }

        // --- V38 alone: raw tokens hashed and the raw column dropped, but a used multi-use token

        flyway(url, "38").migrate();
        try (Connection c = connect(url))
        {
            assertThat(scalar(c, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'document_access_tokens' AND column_name = 'token'")).isZero();
            assertThat(scalar(c, "SELECT count(*) FROM document_access_tokens WHERE token_hash = '" + sha256(PRE_V37_RAW) + "'")).isEqualTo(1);
            assertThat(bool(c, "SELECT revoked FROM document_access_tokens WHERE token_hash = '" + sha256(V37_MULTI_USED_RAW) + "'")).isFalse();
        }


        Flyway latest = flyway(url, null);
        latest.migrate();
        latest.validate();
        assertThat(latest.info().current().getVersion().getVersion()).isEqualTo("47");

        try (Connection c = connect(url))
        {
            // No raw bearer value is persisted anywhere; every legacy credential is hashed exactly once.
            for (String raw : new String[] {PRE_V37_RAW, V37_UNUSED_RAW, V37_MULTI_USED_RAW, V37_EXPIRED_RAW})
            {
                assertThat(scalar(c, "SELECT count(*) FROM document_access_tokens WHERE token_hash = '" + raw + "'")).isZero();
                assertThat(scalar(c, "SELECT count(*) FROM document_access_tokens WHERE token_hash = '" + sha256(raw) + "'")).isEqualTo(1);
            }
            // Every legacy token is revoked, so none can be replayed (download requires revoked = false).
            assertThat(scalar(c, "SELECT count(*) FROM document_access_tokens WHERE revoked = false")).isZero();
            assertThat(scalar(c, """
                SELECT count(*) FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage k ON k.constraint_name = tc.constraint_name
                WHERE tc.table_name = 'document_access_tokens' AND tc.constraint_type = 'PRIMARY KEY'
                  AND tc.constraint_name = 'pk_document_access_tokens' AND k.column_name = 'token_hash'
                """)).isEqualTo(1);


            assertThat(text(c, "SELECT status FROM document_records WHERE id = '" + active + "'")).isEqualTo("ACTIVE");
            assertThat(text(c, "SELECT status FROM document_records WHERE id = '" + trashed + "'")).isEqualTo("DELETED");
            assertThat(text(c, "SELECT status FROM document_records WHERE id = '" + quarantined + "'")).isEqualTo("QUARANTINED");
            assertThatThrownBy(() -> exec(c, "UPDATE document_records SET status = 'ARCHIVED' WHERE id = '" + active + "'"))
                .isInstanceOf(SQLException.class).hasMessageContaining("ck_document_records_status");


            assertThat(bool(c, "SELECT commission_scoped FROM document_audit_logs WHERE document_id = '" + commission + "'")).isTrue();
            exec(c, "INSERT INTO document_audit_logs (id, document_id, actor, action, detail) VALUES (gen_random_uuid(), NULL, 'test', 'LONG', '"
                + "x".repeat(1500) + "')");
        }
    }

    @Test
    void v40StopsOnCaseVariantUsernamesInsteadOfGuessing() throws Exception
    {
        String url = database("upgrade_case_variants");
        flyway(url, "39").migrate();
        try (Connection c = connect(url))
        {
            exec(c, "INSERT INTO staff_users (id, username, password_hash, role) VALUES (gen_random_uuid(), 'commission-lead', 'h', 'FINANCE')");
            exec(c, "INSERT INTO staff_users (id, username, password_hash, role) VALUES (gen_random_uuid(), 'Commission-Lead', 'h', 'ADMIN')");
        }
        assertThatThrownBy(() -> flyway(url, null).migrate())
            .hasStackTraceContaining("V40 blocked")
            .hasStackTraceContaining("commission-lead");
        try (Connection c = connect(url))
        {

            assertThat(scalar(c, "SELECT count(*) FROM staff_users WHERE lower(username) = 'commission-lead'")).isEqualTo(2);
        }
    }

    @Test
    void v40FlagsOnlyAuditRowsWhoseCommissionScopeCannotBeProven() throws Exception
    {
        String url = database("upgrade_audit_provenance");
        flyway(url, "39").migrate();
        UUID live = UUID.randomUUID();
        UUID purgedBeforeV39 = UUID.randomUUID();
        UUID purgedAfterV39 = UUID.randomUUID();
        try (Connection c = connect(url))
        {
            insertDocument(c, live, "GENERAL", false, false);
            audit(c, live, "UPLOAD", false);
            audit(c, purgedBeforeV39, "UPLOAD", false);
            audit(c, null, "PERMANENT_DELETE", false);
            audit(c, purgedAfterV39, "UPLOAD", false);
            audit(c, purgedAfterV39, "PERMANENT_DELETE", false);
            audit(c, null, "ACCESS_DENIED", false);
        }
        Flyway latest = flyway(url, null);
        latest.migrate();
        latest.validate();
        try (Connection c = connect(url))
        {
            assertThat(bool(c, "SELECT provenance_unverified FROM document_audit_logs WHERE document_id = '" + live + "'")).isFalse();
            assertThat(bool(c, "SELECT provenance_unverified FROM document_audit_logs WHERE document_id = '" + purgedBeforeV39 + "'")).isTrue();
            assertThat(bool(c, "SELECT provenance_unverified FROM document_audit_logs WHERE document_id IS NULL AND action = 'PERMANENT_DELETE'")).isTrue();
            assertThat(scalar(c, "SELECT count(*) FROM document_audit_logs WHERE document_id = '" + purgedAfterV39 + "' AND provenance_unverified")).isZero();
            assertThat(bool(c, "SELECT provenance_unverified FROM document_audit_logs WHERE action = 'ACCESS_DENIED'")).isFalse();
            assertThat(scalar(c, "SELECT count(*) FROM document_audit_logs")).isEqualTo(6);
        }
    }



    private static void audit(Connection c, UUID documentId, String action, boolean commission) throws SQLException
    {
        try (PreparedStatement ps = c.prepareStatement(
            "INSERT INTO document_audit_logs (id, document_id, actor, action, detail, commission_scoped) VALUES (gen_random_uuid(), ?, 'legacy', ?, 'legacy row', ?)"))
            {
            ps.setObject(1, documentId);
            ps.setString(2, action);
            ps.setBoolean(3, commission);
            ps.executeUpdate();
        }
    }

    private static String database(String name) throws SQLException
    {
        try (Connection c = connect(postgres.getJdbcUrl()))
        {
            exec(c, "CREATE DATABASE " + name);
        }
        return postgres.getJdbcUrl().replaceFirst("/[^/?]+(\\?|$)", "/" + name + "$1");
    }

    private static Flyway flyway(String url, String target)
    {
        var config = Flyway.configure()
            .dataSource(url, postgres.getUsername(), postgres.getPassword())
            .locations("classpath:db/migration");
        if (target != null)
        {
            config.target(target);
        }
        return config.load();
    }

    private static Connection connect(String url) throws SQLException
    {
        return DriverManager.getConnection(url, postgres.getUsername(), postgres.getPassword());
    }

    private static void insertDocument(Connection c, UUID id, String entityType, boolean deleted, boolean quarantinedFlag) throws SQLException
    {
        try (PreparedStatement ps = c.prepareStatement("""
            INSERT INTO document_records (id, entity_type, file_name, storage_path, content_type, size_bytes,
                                          checksum_sha256, uploaded_by, deleted_at, is_quarantined)
            VALUES (?, ?, 'legacy.pdf', ?, 'application/pdf', 10, ?, 'legacy-user', ?, ?)
            """))
            {
            ps.setObject(1, id);
            ps.setString(2, entityType);
            ps.setString(3, "vault/legacy/" + id + ".pdf");
            ps.setString(4, "0".repeat(64));
            ps.setTimestamp(5, deleted ? new java.sql.Timestamp(System.currentTimeMillis()) : null);
            ps.setBoolean(6, quarantinedFlag);
            ps.executeUpdate();
        }
    }

    private static void insertToken(Connection c, String raw, String hash, UUID documentId, boolean used, boolean singleUse, String expiresSql) throws SQLException
    {
        try (PreparedStatement ps = c.prepareStatement(
            "INSERT INTO document_access_tokens (token, token_hash, document_id, issued_to, expires_at, used, is_single_use) VALUES (?, ?, ?, 'legacy-user', "
                + expiresSql + ", ?, ?)"))
                {
            ps.setString(1, raw);
            ps.setString(2, hash);
            ps.setObject(3, documentId);
            ps.setBoolean(4, used);
            ps.setBoolean(5, singleUse);
            ps.executeUpdate();
        }
    }

    private static void exec(Connection c, String sql) throws SQLException
    {
        try (Statement s = c.createStatement())
        {
            s.execute(sql);
        }
    }

    private static long scalar(Connection c, String sql) throws SQLException
    {
        try (Statement s = c.createStatement(); ResultSet rs = s.executeQuery(sql))
        {
            rs.next();
            return rs.getLong(1);
        }
    }

    private static boolean bool(Connection c, String sql) throws SQLException
    {
        try (Statement s = c.createStatement(); ResultSet rs = s.executeQuery(sql))
        {
            rs.next();
            return rs.getBoolean(1);
        }
    }

    private static String text(Connection c, String sql) throws SQLException
    {
        try (Statement s = c.createStatement(); ResultSet rs = s.executeQuery(sql))
        {
            rs.next();
            return rs.getString(1);
        }
    }

    private static String sha256(String value) throws Exception
    {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    }
}
