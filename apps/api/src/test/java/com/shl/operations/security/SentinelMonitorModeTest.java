package com.shl.operations.security;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Deque;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** MONITOR mode is the rollout stage: it records devices but must never block a user or relax MFA. */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=sentinel-monitor-bootstrap",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "MFA_ENCRYPTION_KEY=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "DEVICE_BINDING_MODE=monitor"
})
class SentinelMonitorModeTest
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

    static final String PASSWORD = "correct-horse-battery-staple-42";
    @Autowired SessionService sessions;
    @Autowired DeviceService devices;
    @Autowired DeviceAdminService admin;
    @Autowired MfaService mfa;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate db;

    private record Staff(UUID id, String name, Deque<String> codes)
    {}

    private Staff staff(String role)
    {
        String name = "monitor-" + UUID.randomUUID().toString().substring(0, 8);
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES (?,?,?,?,true)",
            id, name, encoder.encode(PASSWORD), role);
        var enrollment = mfa.enroll(name, PASSWORD);
        String code = MfaService.totpAt(enrollment.secret(), java.time.Instant.now().getEpochSecond() / 30);
        return new Staff(id, name, new ArrayDeque<>(mfa.confirm(name, code)));
    }

    private DeviceService.Proof proof(KeyPair key) throws Exception
    {
        DeviceService.Challenge challenge = devices.issueChallenge();
        byte[] spki = key.getPublic().getEncoded();
        Signature signature = Signature.getInstance("SHA256withECDSAinP1363Format");
        signature.initSign(key.getPrivate());
        signature.update(DeviceService.message(challenge.id(), challenge.nonce(), DeviceService.sha256(spki))
            .getBytes(StandardCharsets.UTF_8));
        Base64.Encoder b64 = Base64.getUrlEncoder().withoutPadding();
        return new DeviceService.Proof(b64.encodeToString(spki), challenge.id(), b64.encodeToString(signature.sign()),
            "Monitor laptop", "Firefox", "Linux", false);
    }

    @Test
    void monitorRecordsDevicesButNeverBlocksOrSkipsMfa() throws Exception
    {
        Staff employee = staff("BD");
        Staff it = staff("ADMIN");
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair laptop = generator.generateKeyPair();

        // Unknown device: a full session is issued, linked to a pending enrollment.
        String token = sessions.login(employee.name(), PASSWORD, employee.codes().pop(), null, null, null,
            proof(laptop)).token();
        var valid = sessions.validate(token);
        assertThat(valid).isNotNull();
        assertThat(valid.deviceRequired()).isFalse();
        UUID device = db.queryForObject("SELECT device_id FROM auth_sessions WHERE id=?", UUID.class, valid.sessionId());
        assertThat(db.queryForObject("SELECT status FROM auth_devices WHERE id=?", String.class, device))
            .isEqualTo("PENDING_APPROVAL");

        // Approved and activated: monitor still asks for the authenticator.
        admin.approve(it.name(), device, "Rollout", it.codes().pop(), null);
        sessions.login(employee.name(), PASSWORD, employee.codes().pop(), null, null, null, proof(laptop));
        DeviceService.Proof trusted = proof(laptop);
        assertThatThrownBy(() -> sessions.login(employee.name(), PASSWORD, null, null, null, null, trusted))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Authenticator");

        // Revoked: logged as a would-be block, and the new session still works.
        admin.revoke(it.name(), device, "Rollout test");
        String after = sessions.login(employee.name(), PASSWORD, employee.codes().pop(), null, null, null,
            proof(laptop)).token();
        assertThat(sessions.validate(after)).isNotNull();
        assertThat(db.queryForObject(
            "SELECT count(*) FROM audit_events WHERE action='DEVICE_WOULD_BLOCK' AND entity_id=?", Long.class, device))
            .isPositive();
    }
}
