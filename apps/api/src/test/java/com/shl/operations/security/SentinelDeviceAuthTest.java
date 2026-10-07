package com.shl.operations.security;

import com.shl.operations.accesscontrol.PermissionService;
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
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** SENTINEL trusted-device authentication, end to end against PostgreSQL, in ENFORCE mode. */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=sentinel-bootstrap",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "MFA_ENCRYPTION_KEY=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "DEVICE_BINDING_MODE=enforce"
})
class SentinelDeviceAuthTest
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
    @Autowired DeviceSetupCodes setupCodes;
    @Autowired DeviceController controller;
    @Autowired MfaService mfa;
    @Autowired PermissionService permissions;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate db;

    record Staff(UUID id, String name, Deque<String> codes)
    {}

    private Staff staff(String role)
    {
        String name = "sentinel-" + UUID.randomUUID().toString().substring(0, 8);
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES (?,?,?,?,true)",
            id, name, encoder.encode(PASSWORD), role);
        var enrollment = mfa.enroll(name, PASSWORD);
        String code = MfaService.totpAt(enrollment.secret(), java.time.Instant.now().getEpochSecond() / 30);
        return new Staff(id, name, new ArrayDeque<>(mfa.confirm(name, code)));
    }

    private static KeyPair key() throws Exception
    {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        return generator.generateKeyPair();
    }

    /** What the browser does: fetch a challenge and sign it with the local non-extractable key. */
    private DeviceService.Proof proof(KeyPair presented, KeyPair signer) throws Exception
    {
        DeviceService.Challenge challenge = devices.issueChallenge();
        byte[] spki = presented.getPublic().getEncoded();
        String message = DeviceService.message(challenge.id(), challenge.nonce(), DeviceService.sha256(spki));
        Signature signature = Signature.getInstance("SHA256withECDSAinP1363Format");
        signature.initSign(signer.getPrivate());
        signature.update(message.getBytes(StandardCharsets.UTF_8));
        Base64.Encoder b64 = Base64.getUrlEncoder().withoutPadding();
        return new DeviceService.Proof(b64.encodeToString(spki), challenge.id(), b64.encodeToString(signature.sign()),
            "Test laptop", "Chrome", "Windows", false);
    }

    private DeviceService.Proof proof(KeyPair key) throws Exception
    {
        return proof(key, key);
    }

    private SessionService.Granted login(Staff who, String code, DeviceService.Proof proof)
    {
        return sessions.login(who.name(), PASSWORD, code, null, null, null, proof);
    }

    private static String state(Throwable thrown)
    {
        return ((DeviceService.Blocked)thrown).state;
    }

    private long sessionCount(Staff who)
    {
        return db.queryForObject("SELECT count(*) FROM auth_sessions WHERE staff_id=?", Long.class, who.id());
    }

    /** Enrolls a device with MFA, has a second IT admin approve it, and activates it with one more MFA. */
    private UUID approvedDevice(Staff who, KeyPair key, Staff approver) throws Exception
    {
        UUID id = enrollPending(who, key);
        admin.approve(approver.name(), id, "Company laptop verified", approver.codes().pop(), null);
        login(who, who.codes().pop(), proof(key));
        return id;
    }

    private UUID enrollPending(Staff who, KeyPair key) throws Exception
    {
        DeviceService.Proof proof = proof(key);
        Throwable pending = org.assertj.core.api.Assertions.catchThrowable(() -> login(who, who.codes().pop(), proof));
        assertThat(pending).isInstanceOf(DeviceService.Blocked.class);
        assertThat(state(pending)).isEqualTo("PENDING_APPROVAL");
        return ((DeviceService.Blocked)pending).deviceId;
    }

    @Test
    void firstLoginNeedsMfaThenItApprovalThenOneFreshAuthenticationAndThenOnlyPassword() throws Exception
    {
        Staff employee = staff("BD");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();

        // Unknown device: the authenticator is demanded before anything else happens.
        DeviceService.Proof first = proof(laptop);
        assertThatThrownBy(() -> login(employee, null, first))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Authenticator");

        // MFA alone never bypasses IT approval, and no session is issued while pending.
        UUID device = enrollPending(employee, laptop);
        assertThat(sessionCount(employee)).isZero();
        DeviceService.Proof again = proof(laptop);
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, null, again))))
            .isEqualTo("PENDING_APPROVAL");

        admin.approve(it.name(), device, "Verified with employee", it.codes().pop(), null);

        // Approval is not activation: the first login after approval repeats strong authentication.
        DeviceService.Proof afterApproval = proof(laptop);
        assertThatThrownBy(() -> login(employee, null, afterApproval))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Authenticator");
        SessionService.Granted activated = login(employee, employee.codes().pop(), proof(laptop));
        assertThat(sessions.validate(activated.token()).deviceRequired()).isFalse();

        // Ordinary returning login: username + password, device proof silently in the background.
        SessionService.Granted ordinary = login(employee, null, proof(laptop));
        var valid = sessions.validate(ordinary.token());
        assertThat(valid).isNotNull();
        assertThat(valid.deviceRequired()).isFalse();
        assertThat(ordinary.enrollmentRequired()).isFalse();
        assertThat(db.queryForObject("SELECT device_id FROM auth_sessions WHERE id=?", UUID.class, valid.sessionId()))
            .isEqualTo(device);
    }

    @Test
    void stolenPasswordAndCodeWithoutTheApprovedDeviceNeverYieldABusinessSession() throws Exception
    {
        Staff employee = staff("FINANCE");
        Staff it = staff("ADMIN");
        approvedDevice(employee, key(), it);
        long before = sessionCount(employee);


        assertThatThrownBy(() -> login(employee, null, null))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Authenticator");
        String code = employee.codes().pop();
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, code, null))))
            .isEqualTo("PROOF_REQUIRED");


        UUID attacker = enrollPending(employee, key());
        assertThat(db.queryForObject("SELECT status FROM auth_devices WHERE id=?", String.class, attacker))
            .isEqualTo("PENDING_APPROVAL");
        assertThat(sessionCount(employee)).isEqualTo(before);
    }

    @Test
    void replayedChallengeAndForgedSignatureFallBackToFullAuthentication() throws Exception
    {
        Staff employee = staff("SOURCING");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        approvedDevice(employee, laptop, it);

        DeviceService.Proof once = proof(laptop);
        assertThat(login(employee, null, once).token()).isNotBlank();

        assertThatThrownBy(() -> login(employee, null, once))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Authenticator");


        DeviceService.Proof forged = proof(laptop, key());
        assertThatThrownBy(() -> login(employee, null, forged))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Authenticator");
        assertThat(db.queryForObject(
            "SELECT count(*) FROM audit_events WHERE action='DEVICE_PROOF_INVALID' AND entity_id=?",
            Long.class, employee.id())).isGreaterThanOrEqualTo(2);
    }

    @Test
    void anotherEmployeesApprovedDeviceCannotSignInADifferentAccount() throws Exception
    {
        Staff owner = staff("BD");
        Staff other = staff("BD");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        approvedDevice(owner, laptop, it);

        DeviceService.Proof borrowed = proof(laptop);
        assertThatThrownBy(() -> login(other, null, borrowed))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Invalid credentials");
    }

    @Test
    void revokingADeviceEndsItsSessionsImmediatelyAndBlocksFurtherLogin() throws Exception
    {
        Staff employee = staff("LOGISTICS");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        UUID device = approvedDevice(employee, laptop, it);
        String token = login(employee, null, proof(laptop)).token();
        assertThat(sessions.validate(token)).isNotNull();

        admin.revoke(it.name(), device, "Laptop reported stolen");

        assertThat(sessions.validate(token)).isNull();
        DeviceService.Proof after = proof(laptop);
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, null, after))))
            .isEqualTo("REVOKED");
    }

    @Test
    void suspendedAndExpiredDevicesAreRefused() throws Exception
    {
        Staff employee = staff("BD");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        UUID device = approvedDevice(employee, laptop, it);

        admin.suspend(it.name(), device, "Under investigation");
        DeviceService.Proof suspended = proof(laptop);
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, null, suspended))))
            .isEqualTo("SUSPENDED");
        admin.resume(it.name(), device, "Investigation closed", it.codes().pop());

        db.update("UPDATE auth_devices SET expires_at=now()-interval '1 minute' WHERE id=?", device);
        DeviceService.Proof expired = proof(laptop);
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, null, expired))))
            .isEqualTo("EXPIRED");
    }

    @Test
    void trustedDeviceStaysTrustedUntilItRemovesIt() throws Exception
    {
        Staff employee = staff("BD");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        UUID device = approvedDevice(employee, laptop, it);

        // Months later the device still signs in with the password alone: no periodic re-authentication.
        db.update("UPDATE auth_devices SET last_strong_auth_at=now()-interval '400 days' WHERE id=?", device);
        assertThat(login(employee, null, proof(laptop)).token()).isNotBlank();

        admin.revoke(it.name(), device, "Left the company");
        DeviceService.Proof after = proof(laptop);
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, null, after))))
            .isEqualTo("REVOKED");
    }

    /** An account IT opened with only a username and password: no personal authenticator. */
    private Staff plainStaff(String role)
    {
        String name = "sentinel-" + UUID.randomUUID().toString().substring(0, 8);
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES (?,?,?,?,true)",
            id, name, encoder.encode(PASSWORD), role);
        return new Staff(id, name, new ArrayDeque<>());
    }

    @Test
    void itSetupCodeTrustsANewDeviceOnceAndThenOnlyThePasswordIsNeeded() throws Exception
    {
        Staff employee = plainStaff("BD");
        Staff it = plainStaff("IT");
        KeyPair laptop = key();

        // Password right, device unknown: the setup code from IT is asked for, and no session is issued.
        DeviceService.Proof first = proof(laptop);
        assertThatThrownBy(() -> login(employee, null, first)).isInstanceOf(DeviceSetupCodes.Required.class);
        assertThat(sessionCount(employee)).isZero();

        String code = setupCodes.issue(it.name(), employee.id()).code();
        assertThat(code).matches("SHL-[A-Z2-9]{4}-[A-Z2-9]{4}");
        DeviceService.Proof wrong = proof(laptop);
        assertThatThrownBy(() -> login(employee, "SHL-AAAA-AAAA", wrong))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Invalid credentials");


        SessionService.Granted trusted = login(employee, code.toLowerCase().replace("-", ""), proof(laptop));
        var valid = sessions.validate(trusted.token());
        assertThat(valid.deviceRequired()).isFalse();
        assertThat(valid.enrollmentRequired()).isFalse();
        assertThat(trusted.enrollmentRequired()).isFalse();

        SessionService.Granted ordinary = login(employee, null, proof(laptop));
        assertThat(sessions.validate(ordinary.token()).deviceRequired()).isFalse();


        KeyPair other = key();
        DeviceService.Proof reuse = proof(other);
        assertThatThrownBy(() -> login(employee, code, reuse))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Invalid credentials");


        UUID device = db.queryForObject("SELECT id FROM auth_devices WHERE staff_id=?", UUID.class, employee.id());
        admin.revoke(it.name(), device, "Laptop handed back");
        DeviceService.Proof revoked = proof(laptop);
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, null, revoked))))
            .isEqualTo("REVOKED");
        String again = setupCodes.issue(it.name(), employee.id()).code();
        assertThat(login(employee, again, proof(laptop)).token()).isNotBlank();
        assertThat(login(employee, null, proof(laptop)).token()).isNotBlank();
    }

    @Test
    void onlyTheItTeamIssuesSetupCodesAndNeverForThemselves() throws Exception
    {
        Staff employee = plainStaff("FINANCE");
        Staff ceo = plainStaff("CEO");
        Staff it = plainStaff("IT");
        assertThatThrownBy(() -> setupCodes.issue(ceo.name(), employee.id()))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("IT team");
        assertThatThrownBy(() -> setupCodes.issue(employee.name(), it.id()))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("IT team");
        assertThatThrownBy(() -> setupCodes.issue(it.name(), it.id()))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("own setup code");


        String older = setupCodes.issue(it.name(), employee.id()).code();
        String newer = setupCodes.issue(it.name(), employee.id()).code();
        DeviceService.Proof stale = proof(key());
        assertThatThrownBy(() -> login(employee, older, stale))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Invalid credentials");
        assertThat(login(employee, newer, proof(key())).token()).isNotBlank();


        Staff late = plainStaff("BD");
        String expired = setupCodes.issue(it.name(), late.id()).code();
        db.update("UPDATE auth_device_setup_codes SET expires_at=now()-interval '1 minute' WHERE staff_id=?", late.id());
        DeviceService.Proof tooLate = proof(key());
        assertThatThrownBy(() -> login(late, expired, tooLate))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Invalid credentials");
    }

    @Test
    void theOnlyItAccountTrustsItsOwnDeviceWithItsAuthenticator() throws Exception
    {
        Staff sole = staff("ADMIN");
        java.util.List<UUID> others = db.queryForList(
            "SELECT id FROM staff_users WHERE enabled AND id<>? AND role IN ('ADMIN','CEO','MD','IT')", UUID.class, sole.id());
        try
        {
            for (UUID id : others) db.update("UPDATE staff_users SET enabled=false WHERE id=?", id);
            KeyPair laptop = key();
            SessionService.Granted first = login(sole, sole.codes().pop(), proof(laptop));
            assertThat(sessions.validate(first.token()).deviceRequired()).isFalse();
            assertThat(login(sole, null, proof(laptop)).token()).isNotBlank();
        }
        finally
        {
            for (UUID id : others) db.update("UPDATE staff_users SET enabled=true WHERE id=?", id);
        }
    }

    @Test
    void deviceLimitIsEnforcedAtEnrollmentAndApproval() throws Exception
    {
        Staff employee = staff("BD");
        Staff it = staff("ADMIN");
        admin.setLimit(it.name(), employee.id(), 1, null, "Single laptop policy", it.codes().pop());
        approvedDevice(employee, key(), it);

        DeviceService.Proof second = proof(key());
        String code = employee.codes().pop();
        assertThat(state(org.assertj.core.api.Assertions.catchThrowable(() -> login(employee, code, second))))
            .isEqualTo("LIMIT_REACHED");
    }

    @Test
    void separationOfDutiesStepUpAndStateChecksProtectApproval() throws Exception
    {
        Staff it = staff("ADMIN");
        Staff other = staff("ADMIN");
        UUID own = enrollPending(it, key());

        assertThatThrownBy(() -> admin.approve(it.name(), own, "Self", it.codes().pop(), null))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("own device");
        assertThatThrownBy(() -> admin.approve(other.name(), own, "No step-up", "000000", null))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Authenticator code required");

        String code = other.codes().peek();
        assertThatThrownBy(() -> admin.approve(other.name(), own, " ", code, null))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("reason");
        admin.approve(other.name(), own, "Verified in person", other.codes().pop(), 30);
        assertThatThrownBy(() -> admin.approve(other.name(), own, "Twice", other.codes().pop(), null))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("APPROVED");
        assertThatThrownBy(() -> admin.setLimit(it.name(), it.id(), 10, true, "Raise own", it.codes().pop()))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("own device limit");
    }

    @Test
    void accountSuspensionIdleTimeoutAndDevicelessSessionsAreRestricted() throws Exception
    {
        Staff employee = staff("BD");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        approvedDevice(employee, laptop, it);

        String idle = login(employee, null, proof(laptop)).token();
        db.update("UPDATE auth_sessions SET last_seen_at=now()-interval '31 minutes' WHERE token_hash IS NOT NULL"
            + " AND staff_id=? AND revoked_at IS NULL", employee.id());
        assertThat(sessions.validate(idle)).isNull();

        String active = login(employee, null, proof(laptop)).token();
        db.update("UPDATE staff_users SET enabled=false WHERE id=?", employee.id());
        assertThat(sessions.validate(active)).isNull();
        db.update("UPDATE staff_users SET enabled=true WHERE id=?", employee.id());

        // A session created before enforcement (no device) is limited to MFA enrollment and logout.
        String legacy = login(employee, null, proof(laptop)).token();
        db.update("UPDATE auth_sessions SET device_id=NULL WHERE staff_id=? AND revoked_at IS NULL", employee.id());
        assertThat(sessions.validate(legacy).deviceRequired()).isTrue();
    }

    @Test
    void compromisedDeviceEndsEverySessionOfTheOwner() throws Exception
    {
        Staff employee = staff("BD");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        UUID device = approvedDevice(employee, laptop, it);
        String token = login(employee, null, proof(laptop)).token();

        admin.markCompromised(it.name(), device, "Malware alert");

        assertThat(sessions.validate(token)).isNull();
        assertThat(db.queryForObject(
            "SELECT count(*) FROM auth_sessions WHERE staff_id=? AND revoked_at IS NULL", Long.class, employee.id()))
            .isZero();
    }

    @Test
    void permissionRevocationTakesEffectOnTheNextRequestOfAnActiveSession() throws Exception
    {
        Staff employee = staff("SOURCING");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        approvedDevice(employee, laptop, it);
        assertThat(sessions.validate(login(employee, null, proof(laptop)).token())).isNotNull();
        assertThat(permissions.getEffectivePermissions(employee.name())).contains("sourcing.supplier.read");

        permissions.setOverride(it.name(), employee.id(), "sourcing.supplier.read", "DENY", "Role change");

        assertThat(permissions.getEffectivePermissions(employee.name())).doesNotContain("sourcing.supplier.read");
    }

    @Test
    @WithMockUser(username = "sentinel-bd-direct", roles = {"BD"})
    void directApiCallsWithoutSecurityPermissionsAreDenied()
    {
        db.update("""
            INSERT INTO staff_users(id,username,password_hash,role,enabled) VALUES (?,?,?,?,true)
            ON CONFLICT DO NOTHING
            """, UUID.randomUUID(), "sentinel-bd-direct", encoder.encode(PASSWORD), "BD");
        java.security.Principal me = () -> "sentinel-bd-direct";
        assertThatThrownBy(() -> controller.list(null)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> controller.approve(UUID.randomUUID(),
            new DeviceController.Approval("x", "123456", null), me)).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> controller.revokeAll(UUID.randomUUID(), new DeviceController.Reason("x"), me))
            .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> controller.updatePolicy(new DeviceController.Policy(10, 90, 240, true, "x", "1"), me))
            .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    void employeeCanReportOwnDeviceLostButNotSomeoneElses() throws Exception
    {
        Staff employee = staff("BD");
        Staff stranger = staff("BD");
        Staff it = staff("ADMIN");
        KeyPair laptop = key();
        UUID device = approvedDevice(employee, laptop, it);

        assertThatThrownBy(() -> admin.revokeOwn(stranger.name(), device, "Not mine"))
            .isInstanceOf(ResponseStatusException.class).hasMessageContaining("not found");
        admin.revokeOwn(employee.name(), device, null);
        assertThat(db.queryForObject("SELECT status FROM auth_devices WHERE id=?", String.class, device))
            .isEqualTo("REVOKED");
    }
}
