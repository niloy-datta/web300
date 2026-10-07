package com.shl.operations.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.shl.operations.enterprise.AuditService;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.sql.ResultSet;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class PasskeyServiceTest
{
    private static final String ORIGIN = "https://ops.shlshl.com";
    private static final String USER = "passkey-test";
    private static final byte[] CREDENTIAL = {1, 2, 3, 4, 5, 6, 7, 8};
    private record Stored(UUID id, String state)
    {
    }

    @Test
    void requiresTheCorrectOriginUserVerificationAndAnUnusedChallenge() throws Exception
    {
        UUID staff = UUID.randomUUID();
        byte[] handle = ByteBuffer.allocate(16).putLong(staff.getMostSignificantBits())
            .putLong(staff.getLeastSignificantBits()).array();
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair keypair = generator.generateKeyPair();

        JdbcTemplate db = mock(JdbcTemplate.class);
        AtomicReference<Stored> pending = new AtomicReference<>();
        when(db.update(contains("INSERT INTO auth_passkey_challenges"), eq(staff), eq("login"),
            any(UUID.class), anyString())).thenAnswer(invocation ->
            {
                pending.set(new Stored(invocation.getArgument(3), invocation.getArgument(4)));
                return 1;
            });
        when(db.query(contains("DELETE FROM auth_passkey_challenges"), anyMapper(), eq(staff), eq("login"),
            any(UUID.class))).thenAnswer(invocation ->
            {
                Stored saved = pending.get();
                if (saved == null || !saved.id().equals(invocation.getArgument(4))) return List.of();
                pending.set(null);
                ResultSet rs = mock(ResultSet.class);
                when(rs.getString(1)).thenReturn(saved.state());
                return row(invocation.getArgument(1), rs);
            });
        ResultSet credentialRow = mock(ResultSet.class);
        when(credentialRow.getBytes(1)).thenReturn(CREDENTIAL);
        when(credentialRow.getObject(1, UUID.class)).thenReturn(staff);
        when(credentialRow.getBytes(2)).thenReturn(cose((ECPublicKey)keypair.getPublic()));
        when(credentialRow.getString(1)).thenReturn(USER);
        when(db.query(contains("SELECT p.credential_id"), anyMapper(), eq(USER)))
            .thenAnswer(invocation -> row(invocation.getArgument(1), credentialRow));
        when(db.query(contains("SELECT id FROM staff_users"), anyMapper(), eq(USER)))
            .thenAnswer(invocation -> row(invocation.getArgument(1), credentialRow));
        when(db.query(contains("SELECT username FROM staff_users"), anyMapper(), eq(staff)))
            .thenAnswer(invocation -> row(invocation.getArgument(1), credentialRow));
        when(db.query(contains("SELECT p.staff_id"), anyMapper(), aryEqCredential()))
            .thenAnswer(invocation -> row(invocation.getArgument(1), credentialRow));
        when(db.update(contains("UPDATE auth_passkeys SET sign_count"), eq(1L), eq(staff),
            aryEqCredential(), eq(1L))).thenReturn(1);

        PasskeyService service = new PasskeyService(db, mock(PasswordEncoder.class), mock(MfaService.class),
            mock(AuditService.class), ORIGIN);

        var wrongOrigin = service.beginLogin(staff, USER);
        assertThat(service.finishLogin(staff, USER, wrongOrigin.id(),
            assertion(wrongOrigin, "https://lookalike.example", 0x05, handle, keypair))).isFalse();

        var noUserVerification = service.beginLogin(staff, USER);
        assertThat(service.finishLogin(staff, USER, noUserVerification.id(),
            assertion(noUserVerification, ORIGIN, 0x01, handle, keypair))).isFalse();

        var valid = service.beginLogin(staff, USER);
        String response = assertion(valid, ORIGIN, 0x05, handle, keypair);
        assertThat(service.finishLogin(staff, USER, valid.id(), response)).isTrue();
        assertThat(service.finishLogin(staff, USER, valid.id(), response)).isFalse();
    }

    @Test
    void registrationRequiresStepUpAndSavesTheVerifiedCredential() throws Exception
    {
        UUID staff = UUID.randomUUID();
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair keypair = generator.generateKeyPair();

        JdbcTemplate db = mock(JdbcTemplate.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        MfaService mfa = mock(MfaService.class);
        AuditService audit = mock(AuditService.class);
        when(passwords.matches("current-password", "stored-hash")).thenReturn(true);
        when(mfa.verify(staff, "valid-code")).thenReturn(true);
        when(db.update(contains("INSERT INTO auth_passkey_management_limits"), eq(staff))).thenReturn(1);
        when(db.queryForObject(contains("count(*) FROM auth_passkeys"), eq(Integer.class), eq(staff)))
            .thenReturn(0);
        ResultSet account = mock(ResultSet.class);
        when(account.getObject(1, UUID.class)).thenReturn(staff);
        when(account.getString(2)).thenReturn("stored-hash");
        when(account.getBoolean(3)).thenReturn(true);
        when(db.query(contains("SELECT id,password_hash,mfa_enabled"), anyMapper(), eq(USER)))
            .thenAnswer(invocation -> row(invocation.getArgument(1), account));

        AtomicReference<String> state = new AtomicReference<>();
        when(db.update(contains("INSERT INTO auth_passkey_challenges"), eq(staff), eq("register"),
            any(UUID.class), anyString())).thenAnswer(invocation ->
            {
                state.set(invocation.getArgument(4));
                return 1;
            });
        when(db.query(contains("DELETE FROM auth_passkey_challenges"), anyMapper(), eq(staff), eq("register"),
            any(UUID.class))).thenAnswer(invocation ->
            {
                String challenge = state.getAndSet(null);
                if (challenge == null) return List.of();
                ResultSet rs = mock(ResultSet.class);
                when(rs.getString(1)).thenReturn(challenge);
                return row(invocation.getArgument(1), rs);
            });
        when(db.update(contains("INSERT INTO auth_passkeys"), aryEqCredential(), eq(staff), any(byte[].class),
            eq(0L), eq("Security key"))).thenReturn(1);
        PasskeyService service = new PasskeyService(db, passwords, mfa, audit, ORIGIN);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.beginRegistration(
            USER, "current-password", "wrong-code")).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
        assertThat(state.get()).isNull();

        var options = service.beginRegistration(USER, "current-password", "valid-code");
        String response = registration(options, keypair);
        service.finishRegistration(USER, options.id(), response, "Security key");
        verify(db).update(contains("UPDATE auth_sessions SET revoked_at"), eq(staff));
        verify(audit).log(eq("PASSKEY_ADDED"), eq("STAFF"), eq(staff), anyString());
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.finishRegistration(
            USER, options.id(), response, "Security key")).isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
    }

    private static String registration(PasskeyService.Options options, KeyPair key) throws Exception
    {
        String challenge = new ObjectMapper().readTree(options.optionsJson()).path("publicKey").path("challenge").asText();
        byte[] client = ("{\"type\":\"webauthn.create\",\"origin\":\"" + ORIGIN + "\",\"challenge\":\""
            + challenge + "\"}").getBytes(StandardCharsets.UTF_8);
        byte[] publicKey = cose((ECPublicKey)key.getPublic());
        byte[] auth = ByteBuffer.allocate(55 + CREDENTIAL.length + publicKey.length)
            .put(MessageDigest.getInstance("SHA-256").digest("ops.shlshl.com".getBytes(StandardCharsets.UTF_8)))
            .put((byte)0x45).putInt(0).put(new byte[16]).putShort((short)CREDENTIAL.length)
            .put(CREDENTIAL).put(publicKey).array();
        byte[] head = java.util.HexFormat.of().parseHex("a363666d74646e6f6e6568617574684461746158");
        byte[] end = java.util.HexFormat.of().parseHex("6761747453746d74a0");
        byte[] attestation = ByteBuffer.allocate(head.length + 1 + auth.length + end.length)
            .put(head).put((byte)auth.length).put(auth).put(end).array();
        return """
            {"id":"%s","rawId":"%s","type":"public-key","clientExtensionResults":{},
             "response":{"clientDataJSON":"%s","attestationObject":"%s","transports":[]}}
            """.formatted(encode(CREDENTIAL), encode(CREDENTIAL), encode(client), encode(attestation));
    }

    private static byte[] aryEqCredential()
    {
        return org.mockito.AdditionalMatchers.aryEq(CREDENTIAL);
    }

    private static RowMapper<Object> anyMapper()
    {
        return org.mockito.ArgumentMatchers.<RowMapper<Object>>any();
    }

    private static List<Object> row(RowMapper<Object> mapper, ResultSet rs) throws Exception
    {
        return List.of(mapper.mapRow(rs, 0));
    }

    private static byte[] cose(ECPublicKey key)
    {
        return ByteBuffer.allocate(77).put(java.util.HexFormat.of().parseHex("a5010203262001215820"))
            .put(coordinate(key.getW().getAffineX())).put(java.util.HexFormat.of().parseHex("225820"))
            .put(coordinate(key.getW().getAffineY())).array();
    }

    private static byte[] coordinate(BigInteger number)
    {
        byte[] bytes = number.toByteArray();
        byte[] result = new byte[32];
        byte[] significant = Arrays.copyOfRange(bytes, Math.max(0, bytes.length - 32), bytes.length);
        System.arraycopy(significant, 0, result, 32 - significant.length, significant.length);
        return result;
    }

    private static String assertion(PasskeyService.Options options, String origin, int flags,
        byte[] handle, KeyPair key) throws Exception
    {
        String challenge = new ObjectMapper().readTree(options.optionsJson()).path("publicKey").path("challenge").asText();
        byte[] client = ("{\"type\":\"webauthn.get\",\"origin\":\"" + origin + "\",\"challenge\":\""
            + challenge + "\"}").getBytes(StandardCharsets.UTF_8);
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] auth = ByteBuffer.allocate(37).put(sha.digest("ops.shlshl.com".getBytes(StandardCharsets.UTF_8)))
            .put((byte)flags).putInt(1).array();
        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(key.getPrivate());
        signer.update(auth);
        signer.update(sha.digest(client));
        return """
            {"id":"%s","rawId":"%s","type":"public-key","clientExtensionResults":{},
             "response":{"clientDataJSON":"%s","authenticatorData":"%s","signature":"%s","userHandle":"%s"}}
            """.formatted(encode(CREDENTIAL), encode(CREDENTIAL), encode(client), encode(auth), encode(signer.sign()),
                encode(handle));
    }

    private static String encode(byte[] bytes)
    {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
