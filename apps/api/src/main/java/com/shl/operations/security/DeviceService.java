package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * SENTINEL device binding. A device is a browser profile holding a non-extractable ECDSA P-256 private key
 * (WebCrypto, kept in IndexedDB). The server keeps only the public key and proves possession by verifying a
 * signature over a single-use, 60-second challenge. No fingerprint, IP address, cookie or localStorage value
 * is ever treated as device identity.
 *
 * <p>Modes: OFF ignores devices entirely; MONITOR enrolls and links devices but never blocks or relaxes MFA;
 * ENFORCE requires an approved device for business access and lets a fresh, approved device replace the
 * second factor on ordinary login.
 */
@Service
public class DeviceService
{
    public enum Mode
    { OFF, MONITOR, ENFORCE }

    static final String PROOF_PREFIX = "shl-device-proof/v1";
    private static final ECParameterSpec P256 = p256();
    private final JdbcTemplate db;
    private final AuditService audit;
    private final Mode mode;
    private final SecureRandom rng = new SecureRandom();

    public DeviceService(JdbcTemplate db, AuditService audit, @Value("${DEVICE_BINDING_MODE:off}") String mode)
    {
        this.db = db;
        this.audit = audit;
        this.mode = Mode.valueOf(mode.trim().toUpperCase(Locale.ROOT));
    }

    public Mode mode()
    {
        return mode;
    }

    public record Challenge(UUID id, String nonce)
    {}

    /** Public key (base64url SPKI DER) plus a signature over the challenge, from the same local key. */
    public record Proof(String publicKey, UUID challengeId, String signature, String name,
        String browser, String os, boolean mobile)
        {}

    /** What the server knows about the device that just proved possession of its key. */
    public record Device(UUID id, String status, boolean activated, boolean strongAuthFresh)
    {}

    /** Thrown when a device exists but may not be used; carries a state the login screen can explain. */
    public static final class Blocked extends ResponseStatusException
    {
        final String state;
        final UUID deviceId;
        Blocked(String state, UUID deviceId)
        {
            super(HttpStatus.FORBIDDEN, "Device not authorized");
            this.state = state;
            this.deviceId = deviceId;
        }
    }

    public Challenge issueChallenge()
    {
        db.update("DELETE FROM auth_device_challenges WHERE expires_at < now()");

        Integer open = db.queryForObject("SELECT count(*) FROM auth_device_challenges", Integer.class);
        if (open != null && open >= 5000)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Try again shortly");
        byte[] bytes = new byte[32];
        rng.nextBytes(bytes);
        Challenge challenge = new Challenge(UUID.randomUUID(), HexFormat.of().formatHex(bytes));
        db.update("INSERT INTO auth_device_challenges(id,nonce,expires_at) VALUES (?,?,now()+interval '60 seconds')",
            challenge.id(), challenge.nonce());
        return challenge;
    }

    static String message(UUID challengeId, String nonce, String keyHash)
    {
        return PROOF_PREFIX + "\n" + challengeId + "\n" + nonce + "\n" + keyHash;
    }

    /**
     * Consumes the challenge and checks the signature. Returns the key's SHA-256 when the proof is genuine,
     * otherwise null. The challenge is deleted whatever the outcome, so it can never be replayed.
     */
    String verifyPossession(Proof proof)
    {
        if (proof == null || proof.challengeId() == null || proof.publicKey() == null || proof.signature() == null)
            return null;
        String nonce = db.query("""
            DELETE FROM auth_device_challenges WHERE id=? AND expires_at>now() RETURNING nonce
            """, (rs, i) -> rs.getString(1), proof.challengeId()).stream().findFirst().orElse(null);
        if (nonce == null) return null;
        byte[] spki = decode(proof.publicKey());
        byte[] signature = decode(proof.signature());
        if (spki == null || signature == null || signature.length != 64) return null;
        PublicKey key = parseP256(spki);
        if (key == null) return null;
        String keyHash = sha256(spki);
        try
        {
            Signature verifier = Signature.getInstance("SHA256withECDSAinP1363Format");
            verifier.initVerify(key);
            verifier.update(message(proof.challengeId(), nonce, keyHash).getBytes(StandardCharsets.UTF_8));
            return verifier.verify(signature) ? keyHash : null;
        }
        catch (java.security.GeneralSecurityException ex)
        {
            return null;
        }
    }

    /** keyHash is set only for a genuine proof; device is set only when that key is already enrolled. */
    record Resolution(String keyHash, Device device)
    {
        static final Resolution NONE = new Resolution(null, null);
    }

    /**
     * Resolves the proving device for an account whose password already matched. A key enrolled by another
     * account is refused outright, so one employee's device can never sign in another employee.
     */
    Resolution resolve(UUID staffId, Proof proof)
    {
        if (mode == Mode.OFF || proof == null) return Resolution.NONE;
        String keyHash = verifyPossession(proof);
        if (keyHash == null)
        {
            audit.record("system", "DEVICE_PROOF_INVALID", "STAFF", staffId.toString(),
                "Missing, replayed or invalid device signature");
            return Resolution.NONE;
        }
        List<Map<String, Object>> rows = db.queryForList("""
            SELECT d.id,d.staff_id,d.status,d.activated_at,d.expires_at,
              (d.last_strong_auth_at IS NOT NULL
                AND d.last_strong_auth_at > now() - make_interval(days => p.trust_days)) AS fresh
            FROM auth_devices d CROSS JOIN auth_device_policy p
            WHERE d.public_key_sha256=? FOR UPDATE OF d
            """, keyHash);
        if (rows.isEmpty()) return new Resolution(keyHash, null);
        Map<String, Object> row = rows.getFirst();
        UUID deviceId = (UUID)row.get("id");
        if (!staffId.equals(row.get("staff_id")))
        {
            audit.record("system", "DEVICE_CROSS_ACCOUNT", "DEVICE", deviceId.toString(),
                "Key presented for a different account");
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials");
        }
        String status = (String)row.get("status");
        var expires = (java.sql.Timestamp)row.get("expires_at");
        if ("APPROVED".equals(status) && expires != null && expires.toInstant().isBefore(Instant.now()))
        {
            db.update("UPDATE auth_devices SET status='EXPIRED' WHERE id=? AND status='APPROVED'", deviceId);
            db.update("UPDATE auth_sessions SET revoked_at=now() WHERE device_id=? AND revoked_at IS NULL", deviceId);
            audit.record("system", "DEVICE_EXPIRED", "DEVICE", deviceId.toString(), "Approval period ended");
            status = "EXPIRED";
        }
        return new Resolution(keyHash, new Device(deviceId, status, row.get("activated_at") != null,
            Boolean.TRUE.equals(row.get("fresh"))));
    }

    /**
     * True when this device alone may stand in for the second factor on an ordinary login. Once IT has trusted
     * a device and it has been activated, it stays trusted until IT suspends, revokes or expires it: there is
     * no periodic re-authentication.
     */
    boolean replacesSecondFactor(Device device)
    {
        return mode == Mode.ENFORCE && device != null && "APPROVED".equals(device.status())
            && device.activated();
    }

    /** States a fresh IT setup code may turn back into a trusted device; suspended and compromised may not. */
    static boolean setupCodeMayTrust(Device device)
    {
        return device == null || Set.of("PENDING_APPROVAL", "REJECTED", "REVOKED", "EXPIRED").contains(device.status());
    }

    /**
     * Trusts the proving device for this account on IT's authority (a setup code, or the sole IT account's own
     * authenticator): a new key is enrolled already approved and activated, a pending or removed one is
     * re-approved. The device limit and mobile policy still apply. Returns the device id.
     */
    UUID trust(UUID staffId, Proof proof, Resolution resolution, UUID decidedBy, String reason)
    {
        Device existing = resolution.device();
        if (existing == null)
        {
            UUID id = enroll(staffId, proof, resolution.keyHash());
            existing = new Device(id, "PENDING_APPROVAL", false, false);
        }
        Integer approved = db.queryForObject("""
            SELECT count(*) FROM auth_devices WHERE staff_id=? AND status IN ('APPROVED','SUSPENDED') AND id<>?
            """, Integer.class, staffId, existing.id());
        Integer limit = db.queryForObject("""
            SELECT COALESCE(l.max_devices,p.max_devices) FROM auth_device_policy p
            LEFT JOIN auth_device_limits l ON l.staff_id=?
            """, Integer.class, staffId);
        if (approved != null && limit != null && approved >= limit)
            throw new Blocked("LIMIT_REACHED", existing.id());
        db.update("""
            UPDATE auth_devices SET status='APPROVED',decided_at=now(),decided_by=?,decision_reason=?,
              expires_at=NULL,activated_at=now(),last_strong_auth_at=now(),last_used_at=now(),
              policy_version=(SELECT version FROM auth_device_policy)
            WHERE id=?
            """, decidedBy, reason, existing.id());
        audit.record("system", "DEVICE_TRUSTED", "DEVICE", existing.id().toString(), reason);
        return existing.id();
    }

    /** In ENFORCE mode, refuse unusable devices; in MONITOR mode only record what would have happened. */
    void requireUsable(Device device)
    {
        if (device == null || "APPROVED".equals(device.status())) return;
        if (mode == Mode.ENFORCE)
            throw new Blocked(device.status(), device.id());
        audit.record("system", "DEVICE_WOULD_BLOCK", "DEVICE", device.id().toString(), "Status " + device.status());
    }

    /** After strong authentication on an approved device: activate it and restart its MFA-free window. */
    void recordStrongAuth(Device device)
    {
        db.update("""
            UPDATE auth_devices SET last_strong_auth_at=now(),last_used_at=now(),
              activated_at=COALESCE(activated_at,now())
            WHERE id=? AND status='APPROVED'
            """, device.id());
        if (!device.activated())
            audit.record("system", "DEVICE_ACTIVATED", "DEVICE", device.id().toString(),
                "First strong authentication after approval");
    }

    void recordUse(Device device)
    {
        db.update("UPDATE auth_devices SET last_used_at=now() WHERE id=?", device.id());
    }

    /**
     * Creates a pending enrollment for a key that just proved possession after strong authentication.
     * Returns the new device id, or throws Blocked("LIMIT_REACHED"/"MOBILE_BLOCKED") in ENFORCE mode.
     */
    UUID enroll(UUID staffId, Proof proof, String keyHash)
    {
        Map<String, Object> policy = db.queryForMap("""
            SELECT COALESCE(l.max_devices,p.max_devices) AS max_devices,
                   COALESCE(l.allow_mobile,p.allow_mobile) AS allow_mobile, p.version
            FROM auth_device_policy p LEFT JOIN auth_device_limits l ON l.staff_id=?
            """, staffId);

        db.queryForList("SELECT id FROM staff_users WHERE id=? FOR UPDATE", staffId);
        Integer held = db.queryForObject("""
            SELECT count(*) FROM auth_devices WHERE staff_id=? AND status IN ('PENDING_APPROVAL','APPROVED','SUSPENDED')
            """, Integer.class, staffId);
        if (mode == Mode.ENFORCE && held != null && held >= (int)policy.get("max_devices"))
            throw new Blocked("LIMIT_REACHED", null);
        if (mode == Mode.ENFORCE && proof.mobile() && !Boolean.TRUE.equals(policy.get("allow_mobile")))
            throw new Blocked("MOBILE_BLOCKED", null);
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO auth_devices(id,staff_id,public_key,public_key_sha256,name,browser,os,mobile,status,policy_version)
            VALUES (?,?,?,?,?,?,?,?,'PENDING_APPROVAL',?)
            """, id, staffId, decode(proof.publicKey()), keyHash, label(proof.name(), "Unnamed device", 80),
            label(proof.browser(), null, 40), label(proof.os(), null, 40), proof.mobile(), policy.get("version"));
        audit.record("system", "DEVICE_ENROLLED", "DEVICE", id.toString(), "Pending IT approval");
        return id;
    }

    /** The SHA-256 of a submitted public key, or null when it is not a valid P-256 SPKI key. */
    static String keyHash(String publicKey)
    {
        byte[] spki = decode(publicKey);
        return spki == null || parseP256(spki) == null ? null : sha256(spki);
    }

    private static String label(String value, String fallback, int max)
    {
        if (value == null || value.isBlank()) return fallback;
        String clean = value.replaceAll("[\\p{Cntrl}<>]", "").trim();
        return clean.isEmpty() ? fallback : clean.substring(0, Math.min(max, clean.length()));
    }

    static PublicKey parseP256(byte[] spki)
    {
        try
        {
            PublicKey key = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(spki));
            if (!(key instanceof ECPublicKey ec)) return null;
            ECParameterSpec params = ec.getParams();
            return params.getCurve().equals(P256.getCurve()) && params.getOrder().equals(P256.getOrder())
                && params.getGenerator().equals(P256.getGenerator()) ? key : null;
        }
        catch (java.security.GeneralSecurityException | IllegalArgumentException ex)
        {
            return null;
        }
    }

    private static ECParameterSpec p256()
    {
        try
        {
            AlgorithmParameters params = AlgorithmParameters.getInstance("EC");
            params.init(new ECGenParameterSpec("secp256r1"));
            return params.getParameterSpec(ECParameterSpec.class);
        }
        catch (java.security.GeneralSecurityException ex)
        {
            throw new IllegalStateException("P-256 unavailable", ex);
        }
    }

    static byte[] decode(String value)
    {
        if (value == null || value.length() > 400) return null;
        try
        { return Base64.getUrlDecoder().decode(value); }
        catch (IllegalArgumentException ex)
        { return null; }
    }

    static String sha256(byte[] data)
    {
        try
        { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data)); }
        catch (java.security.NoSuchAlgorithmException ex)
        { throw new IllegalStateException(ex); }
    }
}
