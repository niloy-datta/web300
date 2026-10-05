package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * IT-issued device setup codes: a one-time "temporary access pass". IT opens the account, then hands the
 * employee a code such as {@code SHL-K7QM-4XPZ}. Typed once after the password on a new device, it trusts that
 * device until IT removes it. Codes are single-use, expire after {@link #VALID_HOURS} hours, are stored only as
 * SHA-256 and a new code cancels any unused earlier one. Wrong codes count as failed logins.
 */
@Service
public class DeviceSetupCodes
{
    static final int VALID_HOURS = 24;
    private static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final Pattern SHAPE = Pattern.compile("(?i)\\s*SHL-?[A-Z0-9]{4}-?[A-Z0-9]{4}\\s*");
    private final JdbcTemplate db;
    private final AuditService audit;
    private final SecureRandom rng = new SecureRandom();

    public DeviceSetupCodes(JdbcTemplate db, AuditService audit)
    {
        this.db = db;
        this.audit = audit;
    }

    public record Issued(String code, Instant expiresAt, String username)
    {}

    /** Password was right, but this device is not trusted yet and the account has no authenticator. */
    public static class Required extends RuntimeException
    {
        Required()
        {
            super("Device setup code required", null, false, false);
        }
    }

    /** True when a typed second-factor value has the shape of a setup code rather than an authenticator code. */
    static boolean looksLike(String value)
    {
        return value != null && SHAPE.matcher(value).matches();
    }

    /** Only ADMIN and IT run accounts and devices; CEO and MD keep full business access but not this. */
    static boolean isAccountAdmin(String role)
    {
        return role != null && StaffRoles.ACCOUNT_ADMINS.contains(role.toUpperCase(Locale.ROOT));
    }

    @Transactional
    public Issued issue(String actorName, UUID staffId)
    {
        Map<String, Object> actor = db.queryForList(
            "SELECT id,username,role FROM staff_users WHERE username=? AND enabled", actorName)
            .stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account unavailable"));
        if (!isAccountAdmin((String)actor.get("role")))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the IT team can issue setup codes");
        UUID actorId = (UUID)actor.get("id");
        if (actorId.equals(staffId))
        {
            audit.record(actorName, "DEVICE_SETUP_CODE_SELF_DENIED", "STAFF", staffId.toString(), "Separation of duties");
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Ask another IT team member for your own setup code");
        }
        List<Map<String, Object>> target = db.queryForList(
            "SELECT username,enabled FROM staff_users WHERE id=? FOR UPDATE", staffId);
        if (target.isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Employee not found");
        if (!Boolean.TRUE.equals(target.getFirst().get("enabled")))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Account is disabled");
        db.update("""
            UPDATE auth_device_setup_codes SET cancelled_at=now()
            WHERE staff_id=? AND used_at IS NULL AND cancelled_at IS NULL
            """, staffId);
        String code = newCode();
        Instant expires = Instant.now().plus(VALID_HOURS, ChronoUnit.HOURS);
        db.update("""
            INSERT INTO auth_device_setup_codes(id,staff_id,code_sha256,issued_by,expires_at)
            VALUES (?,?,?,?,?)
            """, UUID.randomUUID(), staffId, DeviceService.sha256(normalize(code).getBytes(
                java.nio.charset.StandardCharsets.UTF_8)), actorId, Timestamp.from(expires));
        audit.record(actorName, "DEVICE_SETUP_CODE_ISSUED", "STAFF", staffId.toString(),
            "Valid " + VALID_HOURS + " hours");
        return new Issued(code, expires, (String)target.getFirst().get("username"));
    }

    /**
     * Consumes a matching live code for this account and returns the IT member who issued it, or null when the
     * code is wrong, used, cancelled or expired. Runs under the caller's login-limiter row lock.
     */
    UUID consume(UUID staffId, String typed)
    {
        if (!looksLike(typed)) return null;
        String hash = DeviceService.sha256(normalize(typed).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        List<Map<String, Object>> rows = db.queryForList("""
            SELECT id,issued_by FROM auth_device_setup_codes
            WHERE staff_id=? AND code_sha256=? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at>now()
            FOR UPDATE
            """, staffId, hash);
        if (rows.isEmpty()) return null;
        UUID id = (UUID)rows.getFirst().get("id");
        if (db.update("UPDATE auth_device_setup_codes SET used_at=now() WHERE id=? AND used_at IS NULL", id) != 1)
            return null;
        UUID issuer = (UUID)rows.getFirst().get("issued_by");
        return issuer == null ? staffId : issuer;
    }

    void markUsed(UUID staffId, UUID deviceId)
    {
        db.update("""
            UPDATE auth_device_setup_codes SET used_device_id=?
            WHERE id=(SELECT id FROM auth_device_setup_codes WHERE staff_id=? AND used_at IS NOT NULL
                      ORDER BY used_at DESC LIMIT 1)
            """, deviceId, staffId);
    }

    private String newCode()
    {
        StringBuilder out = new StringBuilder("SHL-");
        for (int i = 0; i < 8; i++)
        {
            if (i == 4) out.append('-');
            out.append(ALPHABET.charAt(rng.nextInt(ALPHABET.length())));
        }
        return out.toString();
    }

    /** Case, spaces and dashes are forgiven so a code read over the phone still matches. */
    static String normalize(String code)
    {
        return code.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
    }
}
