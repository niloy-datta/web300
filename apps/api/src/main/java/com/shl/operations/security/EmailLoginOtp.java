package com.shl.operations.security;

import jakarta.mail.internet.InternetAddress;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** Optional email challenge for one explicitly configured staff account. */
@Service
class EmailLoginOtp
{
    private final JdbcTemplate db;
    private final SecureRandom random = new SecureRandom();
    private final String username;
    private final String recipient;
    private final byte[] key;
    private final JavaMailSenderImpl sender;

    EmailLoginOtp(JdbcTemplate db, Environment config)
    {
        this.db = db;
        username = config.getProperty("AUTH_EMAIL_OTP_USERNAME", "").trim();
        if (username.isEmpty())
        {
            recipient = "";
            key = null;
            sender = null;
            return;
        }
        recipient = address(required(config, "AUTH_EMAIL_OTP_RECIPIENT"));
        String secret = required(config, "AUTH_EMAIL_OTP_HMAC_KEY");
        if (!secret.matches("[0-9a-fA-F]{64}"))
            throw new IllegalStateException("AUTH_EMAIL_OTP_HMAC_KEY must contain 64 hexadecimal characters");
        key = HexFormat.of().parseHex(secret);
        sender = new JavaMailSenderImpl();
        sender.setHost("smtp.gmail.com");
        sender.setPort(587);
        sender.setUsername(address(required(config, "AUTH_EMAIL_OTP_GMAIL_USERNAME")));
        sender.setPassword(required(config, "AUTH_EMAIL_OTP_GMAIL_APP_PASSWORD").replace(" ", ""));
        var properties = sender.getJavaMailProperties();
        properties.setProperty("mail.smtp.auth", "true");
        properties.setProperty("mail.smtp.starttls.enable", "true");
        properties.setProperty("mail.smtp.starttls.required", "true");
        properties.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        properties.setProperty("mail.smtp.connectiontimeout", "2500");
        properties.setProperty("mail.smtp.timeout", "2500");
        properties.setProperty("mail.smtp.writetimeout", "2500");
    }

    boolean requiredFor(String account)
    {
        return sender != null && username.equals(account);
    }

    /** Called under the account's existing login limiter row lock. */
    void issue(UUID staffId, String passwordHash)
    {
        boolean coolingDown = Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM auth_email_otp
              WHERE staff_id=? AND issued_at > now() - interval '60 seconds')
            """, Boolean.class, staffId));
        if (coolingDown) return;

        String code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        UUID challenge = UUID.randomUUID();
        db.update("""
            INSERT INTO auth_email_otp(staff_id,challenge_id,code_mac,issued_at,expires_at)
            VALUES (?,?,?,now(),now() + interval '5 minutes')
            ON CONFLICT (staff_id) DO UPDATE SET challenge_id=EXCLUDED.challenge_id,
              code_mac=EXCLUDED.code_mac, issued_at=EXCLUDED.issued_at,
              expires_at=EXCLUDED.expires_at, used_at=NULL
            """, staffId, challenge, digest(staffId, challenge, passwordHash, code));

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(sender.getUsername());
        message.setTo(recipient);
        message.setSubject("SHL Operations sign-in code");
        message.setText("Your SHL Operations sign-in code is " + code
            + ". It expires in five minutes and can only be used once."
            + " If you did not request it, ignore this email.");
        try
        {
            sender.send(message);
        }
        catch (MailException ex)
        {

            db.update("UPDATE auth_email_otp SET used_at=now() WHERE staff_id=?", staffId);
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email delivery unavailable");
        }
    }

    UUID match(UUID staffId, String passwordHash, String code)
    {
        if (code == null || !code.matches("[0-9]{6}")) return null;
        return db.query("""
            SELECT challenge_id, code_mac FROM auth_email_otp
            WHERE staff_id=? AND used_at IS NULL AND expires_at>now()
            """, (rs, row) -> new Challenge(rs.getObject("challenge_id", UUID.class), rs.getBytes("code_mac")),
            staffId).stream().findFirst().filter(challenge -> MessageDigest.isEqual(
                challenge.mac(), digest(staffId, challenge.id(), passwordHash, code)))
            .map(Challenge::id).orElse(null);
    }

    boolean consume(UUID staffId, UUID challenge)
    {
        return db.update("""
            UPDATE auth_email_otp SET used_at=now()
            WHERE staff_id=? AND challenge_id=? AND used_at IS NULL AND expires_at>now()
            """, staffId, challenge) == 1;
    }

    private record Challenge(UUID id, byte[] mac)
    {}

    private byte[] digest(UUID staffId, UUID challenge, String passwordHash, String code)
    {
        try
        {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal((staffId + ":" + challenge + ":" + passwordHash + ":" + recipient + ":" + code)
                .getBytes(StandardCharsets.UTF_8));
        }
        catch (GeneralSecurityException ex)
        {
            throw new IllegalStateException("HMAC unavailable", ex);
        }
    }

    private static String required(Environment config, String name)
    {
        String value = config.getProperty(name, "").trim();
        if (value.isEmpty()) throw new IllegalStateException(name + " is required for email login OTP");
        return value;
    }

    private static String address(String value)
    {
        try
        {
            InternetAddress address = new InternetAddress(value, true);
            address.validate();
            if (address.isGroup() || !value.equals(address.getAddress()))
                throw new IllegalArgumentException("Invalid email address");
            return value;
        }
        catch (jakarta.mail.internet.AddressException ex)
        {
            throw new IllegalStateException("Invalid address in email login OTP configuration");
        }
    }

    static final class Required extends ResponseStatusException
    {
        private final boolean authenticator;

        Required(boolean authenticator)
        {
            super(HttpStatus.PRECONDITION_REQUIRED, "Email code required");
            this.authenticator = authenticator;
        }

        String challengeType()
        {
            return authenticator ? "email-and-authenticator" : "email";
        }
    }
}
