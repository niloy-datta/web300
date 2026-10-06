package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import com.yubico.webauthn.*;
import com.yubico.webauthn.data.*;
import com.yubico.webauthn.exception.AssertionFailedException;
import com.yubico.webauthn.exception.RegistrationFailedException;
import java.io.IOException;
import java.net.URI;
import java.nio.ByteBuffer;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PasskeyService implements CredentialRepository
{
    private static final int MAX_KEYS = 10;
    private final JdbcTemplate db;
    private final PasswordEncoder passwords;
    private final MfaService mfa;
    private final AuditService audit;
    private final RelyingParty rp;

    PasskeyService(JdbcTemplate db, PasswordEncoder passwords, MfaService mfa, AuditService audit,
        @Value("${AUTH_PASSKEY_ORIGIN:}") String origin)
    {
        this.db = db;
        this.passwords = passwords;
        this.mfa = mfa;
        this.audit = audit;
        if (origin.isBlank())
        {
            rp = null;
            return;
        }
        URI url = URI.create(origin);
        if (!"https".equals(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null
            || url.getQuery() != null || url.getFragment() != null || !url.getPath().isEmpty())
            throw new IllegalArgumentException("AUTH_PASSKEY_ORIGIN must be an HTTPS origin without a trailing slash");
        rp = RelyingParty.builder()
            .identity(RelyingPartyIdentity.builder().id(url.getHost()).name("SHL Operations").build())
            .credentialRepository(this).origins(Set.of(origin))
            .preferredPubkeyParams(List.of(PublicKeyCredentialParameters.ES256, PublicKeyCredentialParameters.RS256))
            .validateSignatureCounter(true).build();
    }

    public record Key(String id, String label, Instant addedAt, Instant lastUsedAt)
    {}
    public record Status(boolean enabled, List<Key> keys)
    {}
    public record Options(UUID id, String optionsJson)
    {}
    private record Account(UUID id, String passwordHash, boolean mfaEnabled)
    {}

    public Status status(String username)
    {
        return new Status(rp != null, db.query("""
            SELECT p.credential_id,p.label,p.created_at,p.last_used_at
            FROM auth_passkeys p JOIN staff_users u ON u.id=p.staff_id
            WHERE u.username=? ORDER BY p.created_at
            """, (rs, i) -> new Key(new ByteArray(rs.getBytes(1)).getBase64Url(), rs.getString(2),
                rs.getTimestamp(3).toInstant(),
                rs.getTimestamp(4) == null ? null : rs.getTimestamp(4).toInstant()), username));
    }

    boolean hasKeys(UUID staff)
    {
        return Boolean.TRUE.equals(db.queryForObject(
            "SELECT EXISTS (SELECT 1 FROM auth_passkeys WHERE staff_id=?)", Boolean.class, staff));
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public Options beginRegistration(String username, String password, String code)
    {
        requireConfigured();
        Account staff = accountForUpdate(username);
        reserveManagementAttempt(staff.id());
        reauthenticate(staff, password, code);
        if (keyCount(staff.id()) >= MAX_KEYS)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Passkey limit reached");
        try
        {
            var request = rp.startRegistration(StartRegistrationOptions.builder()
                .user(UserIdentity.builder().name(username).displayName(username).id(handle(staff.id())).build())
                .authenticatorSelection(AuthenticatorSelectionCriteria.builder()
                    .residentKey(ResidentKeyRequirement.REQUIRED)
                    .userVerification(UserVerificationRequirement.REQUIRED).build())
                .build());
            return store(staff.id(), "register", request.toJson(), request.toCredentialsCreateJson());
        }
        catch (IOException ex)
        {
            throw serviceError();
        }
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void finishRegistration(String username, UUID id, String response, String label)
    {
        requireConfigured();
        Account staff = accountForUpdate(username);
        String challenge = take(staff.id(), "register", id);
        if (challenge == null || !staff.mfaEnabled())
            throw invalidChallenge();
        if (keyCount(staff.id()) >= MAX_KEYS)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Passkey limit reached");
        try
        {
            var result = rp.finishRegistration(FinishRegistrationOptions.builder()
                .request(PublicKeyCredentialCreationOptions.fromJson(challenge))
                .response(PublicKeyCredential.parseRegistrationResponseJson(response)).build());
            byte[] credential = result.getKeyId().getId().getBytes();
            if (!result.isUserVerified() || credential.length < 1 || credential.length > 1023)
                throw invalidChallenge();
            int inserted = db.update("""
                INSERT INTO auth_passkeys(credential_id,staff_id,public_key,sign_count,label)
                VALUES (?,?,?,?,?) ON CONFLICT (credential_id) DO NOTHING
                """, credential, staff.id(), result.getPublicKeyCose().getBytes(),
                result.getSignatureCount(), label.trim());
            if (inserted != 1) throw invalidChallenge();
            db.update("DELETE FROM auth_passkey_challenges WHERE staff_id=? AND purpose='login'", staff.id());
            db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL", staff.id());
            audit.log("PASSKEY_ADDED", "STAFF", staff.id(), "Passkey registered; sessions revoked");
        }
        catch (IOException | RegistrationFailedException | IllegalArgumentException ex)
        {
            throw invalidChallenge();
        }
    }

    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void remove(String username, String credential, String password, String code)
    {
        requireConfigured();
        Account staff = accountForUpdate(username);
        reserveManagementAttempt(staff.id());
        reauthenticate(staff, password, code);
        if (keyCount(staff.id()) < 2)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Add a spare passkey before removing the last one");
        int deleted = db.update("DELETE FROM auth_passkeys WHERE staff_id=? AND credential_id=?",
            staff.id(), decode(credential));
        if (deleted != 1) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Passkey not found");
        db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL", staff.id());
        audit.log("PASSKEY_REMOVED", "STAFF", staff.id(), "Passkey removed; sessions revoked");
    }

    Options beginLogin(UUID staff, String username)
    {
        requireConfigured();
        try
        {
            var request = rp.startAssertion(StartAssertionOptions.builder()
                .username(username).userVerification(UserVerificationRequirement.REQUIRED).build());
            return store(staff, "login", request.toJson(), request.toCredentialsGetJson());
        }
        catch (IOException ex)
        {
            throw serviceError();
        }
    }

    boolean finishLogin(UUID staff, String username, UUID id, String response)
    {
        requireConfigured();
        String challenge = take(staff, "login", id);
        if (challenge == null) return false;
        try
        {
            var result = rp.finishAssertion(FinishAssertionOptions.builder()
                .request(AssertionRequest.fromJson(challenge))
                .response(PublicKeyCredential.parseAssertionResponseJson(response)).build());
            if (!result.isSuccess() || !result.isUserVerified() || !username.equals(result.getUsername()))
                return false;
            return db.update("""
                UPDATE auth_passkeys SET sign_count=?,last_used_at=now()
                WHERE staff_id=? AND credential_id=? AND sign_count<=?
                """, result.getSignatureCount(), staff, result.getCredential().getCredentialId().getBytes(),
                result.getSignatureCount()) == 1;
        }
        catch (IOException | AssertionFailedException | IllegalArgumentException ex)
        {
            return false;
        }
    }

    private Account accountForUpdate(String username)
    {
        return db.query("""
            SELECT id,password_hash,mfa_enabled FROM staff_users WHERE username=? AND enabled FOR UPDATE
            """, (rs, i) -> new Account(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3)),
            username).stream().findFirst().orElseThrow(() ->
                new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account unavailable"));
    }

    private void reauthenticate(Account staff, String password, String code)
    {
        if (!staff.mfaEnabled())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Set up your authenticator first");
        if (!passwords.matches(password, staff.passwordHash()) || !mfa.verify(staff.id(), code))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Password or authenticator code invalid");
    }

    private void reserveManagementAttempt(UUID staff)
    {
        int changed = db.update("""
            INSERT INTO auth_passkey_management_limits(staff_id,next_attempt_at)
            VALUES (?,now()+interval '30 seconds')
            ON CONFLICT (staff_id) DO UPDATE SET next_attempt_at=EXCLUDED.next_attempt_at
            WHERE auth_passkey_management_limits.next_attempt_at<=now()
            """, staff);
        if (changed != 1)
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Wait 30 seconds before retrying");
    }

    private int keyCount(UUID staff)
    {
        return db.queryForObject("SELECT count(*) FROM auth_passkeys WHERE staff_id=?", Integer.class, staff);
    }

    private Options store(UUID staff, String purpose, String state, String options)
    {
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO auth_passkey_challenges(staff_id,purpose,id,state,expires_at)
            VALUES (?,?,?,?,now()+interval '2 minutes')
            ON CONFLICT (staff_id,purpose) DO UPDATE SET id=EXCLUDED.id,state=EXCLUDED.state,
              expires_at=EXCLUDED.expires_at
            """, staff, purpose, id, state);
        return new Options(id, options);
    }

    private String take(UUID staff, String purpose, UUID id)
    {
        if (id == null) return null;
        return db.query("""
            DELETE FROM auth_passkey_challenges WHERE staff_id=? AND purpose=? AND id=? AND expires_at>now()
            RETURNING state
            """, (rs,i) -> rs.getString(1),staff,purpose,id).stream().findFirst().orElse(null);
    }

    private void requireConfigured()
    {
        if (rp == null) throw serviceError();
    }

    private static ResponseStatusException serviceError()
    {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Passkeys unavailable");
    }

    private static ResponseStatusException invalidChallenge()
    {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired passkey request");
    }

    private static byte[] decode(String value)
    {
        try
        { return ByteArray.fromBase64Url(value).getBytes(); }
        catch (Exception ex)
        { throw invalidChallenge(); }
    }

    private static ByteArray handle(UUID id)
    {
        return new ByteArray(ByteBuffer.allocate(16).putLong(id.getMostSignificantBits())
            .putLong(id.getLeastSignificantBits()).array());
    }

    private static Optional<UUID> staffId(ByteArray handle)
    {
        byte[] bytes = handle.getBytes();
        if (bytes.length != 16) return Optional.empty();
        ByteBuffer buffer = ByteBuffer.wrap(bytes);
        return Optional.of(new UUID(buffer.getLong(), buffer.getLong()));
    }

    @Override public Set<PublicKeyCredentialDescriptor> getCredentialIdsForUsername(String name)
    {
        return Set.copyOf(db.query("""
            SELECT p.credential_id FROM auth_passkeys p JOIN staff_users u ON u.id=p.staff_id
            WHERE u.enabled AND u.username=?
            """, (rs, i) -> PublicKeyCredentialDescriptor.builder().id(new ByteArray(rs.getBytes(1))).build(), name));
    }

    @Override public Optional<ByteArray> getUserHandleForUsername(String name)
    {
        return db.query("SELECT id FROM staff_users WHERE enabled AND username=?",
            (rs, i) -> handle(rs.getObject(1, UUID.class)), name).stream().findFirst();
    }

    @Override public Optional<String> getUsernameForUserHandle(ByteArray userHandle)
    {
        return staffId(userHandle).flatMap(id -> db.query("SELECT username FROM staff_users WHERE enabled AND id=?",
            (rs, i) -> rs.getString(1), id).stream().findFirst());
    }

    @Override public Optional<RegisteredCredential> lookup(ByteArray credential, ByteArray userHandle)
    {
        return staffId(userHandle).flatMap(id -> lookupAll(credential).stream()
            .filter(key -> key.getUserHandle().equals(handle(id))).findFirst());
    }

    @Override public Set<RegisteredCredential> lookupAll(ByteArray credential)
    {
        return Set.copyOf(db.query("""
            SELECT p.staff_id,p.public_key,p.sign_count FROM auth_passkeys p JOIN staff_users u ON u.id=p.staff_id
            WHERE u.enabled AND p.credential_id=?
            """, (rs, i) -> RegisteredCredential.builder().credentialId(credential)
                .userHandle(handle(rs.getObject(1, UUID.class))).publicKeyCose(new ByteArray(rs.getBytes(2)))
                .signatureCount(rs.getLong(3)).build(), credential.getBytes()));
    }

    static final class Required extends ResponseStatusException
    {
        final Options options;
        Required(Options options)
        {
            super(HttpStatus.PRECONDITION_REQUIRED, "Passkey required");
            this.options = options;
        }
    }
}
