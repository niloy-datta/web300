package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Database-backed opaque sessions. The browser holds a random 256-bit token;
 * the database holds only its SHA-256 digest, never an encrypted password.
 */
@Service
public class SessionService
{
    public static final int TTL_SECONDS = 8 * 60 * 60;
    private static final int MAX_FAILURES = 8;
    private static final int WINDOW_MINUTES = 15;
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;
    private final AuditService audit;
    private final MfaService mfa;
    private final EmailLoginOtp emailOtp;
    private final PasskeyService passkeys;
    private final DeviceService devices;
    private final DeviceSetupCodes setupCodes;
    private final boolean mfaEnforced;
    private final SecureRandom rng = new SecureRandom();
    private final String dummyHash;

    public SessionService(JdbcTemplate db, PasswordEncoder passwords, AuditService audit, MfaService mfa,
        EmailLoginOtp emailOtp, PasskeyService passkeys, DeviceService devices, DeviceSetupCodes setupCodes,
        @Value("${MFA_ENFORCEMENT_ENABLED:false}") boolean mfaEnforced)
    {
        this.db = db;
        this.passwords = passwords;
        this.audit = audit;
        this.mfa = mfa;
        this.emailOtp = emailOtp;
        this.passkeys = passkeys;
        this.devices = devices;
        this.setupCodes = setupCodes;
        this.mfaEnforced = mfaEnforced;
        this.dummyHash = passwords.encode("deliberately-not-a-real-credential");
    }

    public record Granted(String token, Instant expiresAt, String username, String role,
        boolean enrollmentRequired)
        {
        }
    /** deviceRequired: ENFORCE mode and the session is not bound to an approved device. */
    public record Valid(UUID sessionId, UUID staffId, String username, String role,
        boolean enrollmentRequired, boolean deviceRequired)
        {
            public Valid(UUID sessionId, UUID staffId, String username, String role, boolean enrollmentRequired)
            {
                this(sessionId, staffId, username, role, enrollmentRequired, false);
            }
        }

    public static boolean validFormat(String token)
    {
        return token != null && token.matches("[A-Za-z0-9_-]{43}");
    }

    private static String hash(String input)
    {
        try
        {
            byte[] data = MessageDigest.getInstance("SHA-256")
                .digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(data);
        } catch (java.security.NoSuchAlgorithmException e)
        {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private String newToken()
    {
        byte[] bytes = new byte[32];
        rng.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** A failed login must commit its counter; ResponseStatusException does not roll it back. */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Granted login(String username, String password)
    {
        return login(username, password, null);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Granted login(String username, String password, String verificationCode)
    {
        return login(username, password, verificationCode, null);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Granted login(String username, String password, String verificationCode, String emailCode)
    {
        return login(username, password, verificationCode, emailCode, null, null);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Granted login(String username, String password, String verificationCode, String emailCode,
        UUID passkeyId, String passkeyResponse)
    {
        return login(username, password, verificationCode, emailCode, passkeyId, passkeyResponse, null);
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Granted login(String username, String password, String verificationCode, String emailCode,
        UUID passkeyId, String passkeyResponse, DeviceService.Proof deviceProof)
    {
        String name = username == null ? "" : username.trim();
        if (name.isBlank() || name.length() > 254 || password == null
            || password.isEmpty() || password.length() > 256)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid credentials");
        }
        name = resolveMailboxLogin(name);
        String key = hash(name.toLowerCase(java.util.Locale.ROOT));
        db.update("""
            INSERT INTO auth_login_limits(login_key) VALUES (?)
            ON CONFLICT (login_key) DO NOTHING
            """, key);
        Map<String, Object> limiter = db.queryForMap(
            "SELECT * FROM auth_login_limits WHERE login_key=? FOR UPDATE", key);
        Instant now = Instant.now();
        var lock = limiter.get("locked_until");
        if (lock != null && ((java.sql.Timestamp)lock).toInstant().isAfter(now))
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Too many attempts. Try again later.");

        Instant window = ((java.sql.Timestamp)limiter.get("window_started_at")).toInstant();
        int failures = (int)limiter.get("failures");
        if (window.isBefore(now.minus(WINDOW_MINUTES, ChronoUnit.MINUTES))
            || (lock != null && !((java.sql.Timestamp)lock).toInstant().isAfter(now)))
        {
            failures = 0;
            db.update("""
                UPDATE auth_login_limits
                SET failures=0,window_started_at=now(),locked_until=NULL WHERE login_key=?
                """, key);
        }

        List<Map<String, Object>> found = db.queryForList(
            "SELECT id,username,password_hash,role,enabled,mfa_enabled FROM staff_users WHERE username=? FOR NO KEY UPDATE", name);
        Map<String, Object> staff = found.isEmpty() ? null : found.getFirst();
        boolean match = passwords.matches(password,
            staff == null ? dummyHash : (String)staff.get("password_hash"));
        boolean accountValid = match && staff != null && Boolean.TRUE.equals(staff.get("enabled"));
        UUID accountId = accountValid ? (UUID)staff.get("id") : null;
        // Device proof is checked only after the password matched, so device state never leaks to strangers.
        DeviceService.Resolution resolution = accountValid ? devices.resolve(accountId, deviceProof)
            : DeviceService.Resolution.NONE;
        DeviceService.Device device = resolution.device();
        boolean enforce = devices.mode() == DeviceService.Mode.ENFORCE;
        boolean trustedDevice = accountValid && devices.replacesSecondFactor(device);

        boolean setupAttempt = accountValid && enforce && !trustedDevice && DeviceSetupCodes.looksLike(verificationCode);
        // The only IT account cannot be approved by anyone else, so its own authenticator stands in for IT.
        boolean bootstrap = accountValid && enforce && !trustedDevice && !setupAttempt
            && Boolean.TRUE.equals(staff.get("mfa_enabled")) && DeviceService.setupCodeMayTrust(device)
            && soleAccountAdmin(accountId, (String)staff.get("role"));
        if (accountValid && !((setupAttempt || bootstrap) && DeviceService.setupCodeMayTrust(device)))
            devices.requireUsable(device);
        if (setupAttempt)
        {
            if (resolution.keyHash() == null)
                throw new DeviceService.Blocked("PROOF_REQUIRED", null);
            UUID issuer = setupCodes.consume(accountId, verificationCode);
            if (issuer == null)
                fail(failures, key);
            resetLimiter(key);
            UUID trusted = devices.trust(accountId, deviceProof, resolution, issuer, "Trusted with IT setup code");
            setupCodes.markUsed(accountId, trusted);
            return grant(staff, trusted, true);
        }
        if (accountValid && enforce && !trustedDevice && !Boolean.TRUE.equals(staff.get("mfa_enabled"))
            && !passkeys.hasKeys(accountId) && !emailOtp.requiredFor(name))
        {
            // No authenticator of their own: a new device is trusted only with a setup code from IT.
            if (resolution.keyHash() == null)
                throw new DeviceService.Blocked("PROOF_REQUIRED", null);
            throw new DeviceSetupCodes.Required();
        }
        boolean deviceFactor = trustedDevice;
        boolean passkey = accountValid && !deviceFactor && passkeys.hasKeys(accountId);
        if (passkey && passkeyId == null && passkeyResponse == null)
            throw new PasskeyService.Required(passkeys.beginLogin(accountId, name));

        boolean authenticator = accountValid && !deviceFactor && !passkey
            && Boolean.TRUE.equals(staff.get("mfa_enabled"));
        boolean email = accountValid && !deviceFactor && !passkey && emailOtp.requiredFor(name);
        boolean missingAuthenticator = verificationCode == null || verificationCode.isBlank();
        UUID challenge = null;
        if (email)
        {
            UUID id = (UUID)staff.get("id");
            String passwordHash = (String)staff.get("password_hash");
            if (emailCode == null || emailCode.isBlank())
            {
                emailOtp.issue(id, passwordHash);
                throw new EmailLoginOtp.Required(authenticator);
            }
            if (authenticator && missingAuthenticator)
                throw new EmailLoginOtp.Required(true);
            challenge = emailOtp.match(id, passwordHash, emailCode);
        }
        if (authenticator && missingAuthenticator)
            throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED,
                "Authenticator or recovery code required");

        boolean factorValid = accountValid && (!email || challenge != null);
        if (factorValid && passkey)
            factorValid = passkeyId != null && passkeyResponse != null && !passkeyResponse.isBlank()
                && passkeys.finishLogin(accountId, name, passkeyId, passkeyResponse);
        if (factorValid && authenticator)
            factorValid = mfa.verify((UUID)staff.get("id"), verificationCode);
        if (factorValid && email)
            factorValid = emailOtp.consume((UUID)staff.get("id"), challenge);
        if (!factorValid)
            fail(failures, key);

        resetLimiter(key);
        UUID staffId=(UUID)staff.get("id");
        UUID boundDevice=bootstrap && authenticator
            ? devices.trust(staffId, requireProof(deviceProof, resolution), resolution, staffId,
                "Sole IT account verified with its own authenticator")
            : bindDevice(staffId, deviceProof, resolution, passkey || authenticator || email);
        return grant(staff, boundDevice, deviceFactor);
    }

    private void fail(int failures, String key)
    {
        int updated = failures + 1;
        db.update("""
            UPDATE auth_login_limits SET failures=?,
              locked_until=CASE WHEN ? >= ? THEN now() + interval '15 minutes' ELSE NULL END
            WHERE login_key=?
            """, updated,updated,MAX_FAILURES,key);
        throw new ResponseStatusException(updated >= MAX_FAILURES ?
            HttpStatus.TOO_MANY_REQUESTS : HttpStatus.UNAUTHORIZED, "Invalid credentials");
    }

    private void resetLimiter(String key)
    {
        db.update("""
            UPDATE auth_login_limits SET failures=0,window_started_at=now(),locked_until=NULL
            WHERE login_key=?
            """,key);
    }

    private static DeviceService.Proof requireProof(DeviceService.Proof proof, DeviceService.Resolution resolution)
    {
        if (resolution.keyHash() == null)
            throw new DeviceService.Blocked("PROOF_REQUIRED", null);
        return proof;
    }

    /** True for an ADMIN or IT account when no other enabled full-access account exists to approve its device. */
    private boolean soleAccountAdmin(UUID staffId, String role)
    {
        if (!DeviceSetupCodes.isAccountAdmin(role)) return false;
        Long others = db.queryForObject("SELECT count(*) FROM staff_users WHERE enabled AND id<>? AND role IN ("
            + StaffRoles.FULL_ACCESS_SQL + ")", Long.class, staffId);
        return others != null && others == 0;
    }

    private Granted grant(Map<String, Object> staff, UUID boundDevice, boolean deviceFactor)
    {
        UUID staffId=(UUID)staff.get("id");
        // Bound the number of simultaneous sessions without touching the current login.
        db.update("""
            UPDATE auth_sessions SET revoked_at=now()
            WHERE staff_id=? AND revoked_at IS NULL
              AND id NOT IN (
                SELECT id FROM auth_sessions WHERE staff_id=?
                  AND revoked_at IS NULL AND expires_at>now()
                ORDER BY created_at DESC,id DESC LIMIT 4
              )
            """,staffId,staffId);
        String token=newToken();
        Instant expiry=Instant.now().plusSeconds(TTL_SECONDS);
        UUID sessionId=UUID.randomUUID();
        db.update("""
            INSERT INTO auth_sessions(id,staff_id,token_hash,expires_at,device_id)
            VALUES(?,?,?,?,?)
            """,sessionId,staffId,hash(token),java.sql.Timestamp.from(expiry),boundDevice);
        audit.log("LOGIN","STAFF",staffId,"New session "+sessionId
            +(boundDevice==null ? "" : " on device "+boundDevice)+(deviceFactor ? " (trusted device)" : ""));
        boolean enforce=devices.mode()==DeviceService.Mode.ENFORCE;
        boolean deviceRequired=enforce && boundDevice==null;
        // With device trust on, an IT-trusted device is the second factor: no personal authenticator is forced.
        boolean authenticatorRequired=mfaEnforced && !Boolean.TRUE.equals(staff.get("mfa_enabled")) && !enforce;
        return new Granted(token,expiry,(String)staff.get("username"),(String)staff.get("role"),
            authenticatorRequired || deviceRequired);
    }

    /**
     * Decides which device, if any, the new session is bound to. In ENFORCE mode a genuine new key is
     * enrolled for IT approval only after strong authentication, and no session is issued for it. A login
     * with no second factor at all (an account that has not set one up yet) gets a session restricted to
     * MFA enrollment, never business access.
     */
    private UUID bindDevice(UUID staffId, DeviceService.Proof proof, DeviceService.Resolution resolution,
        boolean strongFactor)
    {
        DeviceService.Mode mode=devices.mode();
        if (mode==DeviceService.Mode.OFF) return null;
        DeviceService.Device device=resolution.device();
        if (device!=null && "APPROVED".equals(device.status()))
        {
            if (strongFactor) devices.recordStrongAuth(device); else devices.recordUse(device);
            return device.id();
        }


        if (device!=null) return "PENDING_APPROVAL".equals(device.status()) ? device.id() : null;
        if (resolution.keyHash()!=null && (strongFactor || mode==DeviceService.Mode.MONITOR))
        {
            UUID enrolled=devices.enroll(staffId, proof, resolution.keyHash());
            if (mode==DeviceService.Mode.ENFORCE)
                throw new DeviceService.Blocked("PENDING_APPROVAL", enrolled);
            return enrolled;
        }
        if (mode==DeviceService.Mode.ENFORCE && strongFactor)
            throw new DeviceService.Blocked("PROOF_REQUIRED", null);
        return null;
    }

    /**
     * Mailbox owners may sign in with their registered company mailbox address. The address is mapped to
     * the owning account's username before rate limiting, so the same lockout, password, MFA and passkey
     * rules apply whichever identifier is typed. Unknown addresses fall through unchanged and fail normally.
     */
    private String resolveMailboxLogin(String name)
    {
        if (name.indexOf('@') <= 0)
            return name;
        Long exact = db.queryForObject("SELECT count(*) FROM staff_users WHERE username=?", Long.class, name);
        if (exact != null && exact > 0)
            return name;
        List<String> owners = db.queryForList("""
            SELECT u.username FROM staff_users u
            JOIN mail_mailboxes mb ON mb.owner_staff_id = u.id
            WHERE mb.address = lower(?)
            """, String.class, name);
        return owners.size() == 1 ? owners.getFirst() : name;
    }

    public Valid validate(String token)
    {
        if (!validFormat(token)) return null;
        return db.query("""
            SELECT s.id AS session_id,u.id AS staff_id,u.username,u.role,u.mfa_enabled,
              d.status AS device_status,
              s.last_seen_at < now() - interval '60 seconds' AS touch
            FROM auth_sessions s JOIN staff_users u ON u.id=s.staff_id
            LEFT JOIN auth_devices d ON d.id=s.device_id
            CROSS JOIN auth_device_policy p
            WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>now()
              AND s.last_seen_at > now() - make_interval(mins => p.idle_minutes)
              AND u.enabled=true
              AND (u.password_changed_at IS NULL OR s.created_at > u.password_changed_at)
              AND (d.status IS NULL OR d.status IN ('APPROVED','PENDING_APPROVAL'))
            """, (rs, ignored)->
            {
                // A session bound to a revoked, suspended or expired device is already filtered out above.
                boolean approved="APPROVED".equals(rs.getString("device_status"));
                if (rs.getBoolean("touch"))
                    db.update("UPDATE auth_sessions SET last_seen_at=now() WHERE id=?",
                        rs.getObject("session_id",UUID.class));
                return new Valid(
                    rs.getObject("session_id",UUID.class),
                    rs.getObject("staff_id",UUID.class),
                    rs.getString("username"),rs.getString("role"),
                    mfaEnforced && !rs.getBoolean("mfa_enabled") && devices.mode()!=DeviceService.Mode.ENFORCE,
                    devices.mode()==DeviceService.Mode.ENFORCE && !approved);
            },hash(token)
        ).stream().findFirst().orElse(null);
    }

    public List<Map<String,Object>> list(String username)
    {
        return db.queryForList("""
            SELECT s.id,s.created_at,s.expires_at
            FROM auth_sessions s JOIN staff_users u ON u.id=s.staff_id
            WHERE u.username=? AND s.revoked_at IS NULL AND s.expires_at>now()
            ORDER BY s.created_at DESC LIMIT 20
            """,username);
    }

    @Transactional
    public boolean revokeCurrent(String token)
    {
        Valid v=validate(token);
        if (v == null) return false;
        db.update("UPDATE auth_sessions SET revoked_at=now() WHERE id=?",v.sessionId());
        audit.log("SESSION_REVOKED","STAFF",v.staffId(),"Current session");
        return true;
    }

    @Transactional
    public void revokeOwned(String username,UUID id)
    {
        List<Map<String,Object>> rows=db.queryForList("""
            SELECT s.staff_id FROM auth_sessions s JOIN staff_users u ON u.id=s.staff_id
            WHERE s.id=? AND u.username=? AND s.revoked_at IS NULL
            """,id,username);
        if (rows.isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Session not found");
        db.update("UPDATE auth_sessions SET revoked_at=now() WHERE id=?",id);
        audit.log("SESSION_REVOKED","STAFF",(UUID)rows.getFirst().get("staff_id"),
            "Session "+id);
    }
}
