package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Forgotten-password recovery. A one-time link is emailed only to the single configured recovery
 * address (never to an address taken from the request). Opening the link and confirming generates
 * a strong random password that is shown once. Disabled unless AUTH_RECOVERY_RECIPIENT is set.
 */
@Service
public class PasswordRecovery
{
    static final int LINK_MINUTES = 30;
    static final int MAX_LINKS_PER_HOUR = 10;
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%*-_+=";
    private static final int GENERATED_LENGTH = 24;

    private final JdbcTemplate db;
    private final PasswordEncoder passwords;
    private final AuditService audit;
    private final SecureRandom random = new SecureRandom();
    private final String recipient;
    private final String linkBase;
    private final JavaMailSenderImpl sender;

    public PasswordRecovery(JdbcTemplate db, PasswordEncoder passwords, AuditService audit, Environment config)
    {
        this.db = db;
        this.passwords = passwords;
        this.audit = audit;
        String to = config.getProperty("AUTH_RECOVERY_RECIPIENT", "").trim();
        if (to.isEmpty())
        {
            recipient = "";
            linkBase = "";
            sender = null;
            return;
        }
        recipient = address(to);
        linkBase = base(required(config, "AUTH_RECOVERY_LINK_BASE"));
        sender = new JavaMailSenderImpl();
        sender.setHost("smtp.gmail.com");
        sender.setPort(587);
        sender.setUsername(address(setting(config, "AUTH_RECOVERY_GMAIL_USERNAME", "AUTH_EMAIL_OTP_GMAIL_USERNAME")));
        sender.setPassword(setting(config, "AUTH_RECOVERY_GMAIL_APP_PASSWORD", "AUTH_EMAIL_OTP_GMAIL_APP_PASSWORD")
            .replace(" ", ""));
        var properties = sender.getJavaMailProperties();
        properties.setProperty("mail.smtp.auth", "true");
        properties.setProperty("mail.smtp.starttls.enable", "true");
        properties.setProperty("mail.smtp.starttls.required", "true");
        properties.setProperty("mail.smtp.ssl.checkserveridentity", "true");
        properties.setProperty("mail.smtp.connectiontimeout", "5000");
        properties.setProperty("mail.smtp.timeout", "5000");
        properties.setProperty("mail.smtp.writetimeout", "5000");
    }

    public boolean enabled()
    {
        return sender != null;
    }

    /**
     * Emails a recovery link when the username names an enabled account. The caller always answers
     * the same way, so the response never reveals whether an account exists.
     */
    @Transactional
    public void request(String username)
    {
        if (!enabled() || username == null) return;
        String name = username.trim();
        if (name.isEmpty() || name.length() > 254) return;
        List<Map<String, Object>> rows = db.queryForList(
            "SELECT id, username FROM staff_users WHERE lower(username)=lower(?) AND enabled FOR UPDATE", name);
        if (rows.isEmpty()) return;
        UUID staffId = (UUID) rows.getFirst().get("id");
        String account = (String) rows.getFirst().get("username");

        boolean coolingDown = Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS (SELECT 1 FROM auth_password_recovery
              WHERE staff_id=? AND issued_at > now() - interval '60 seconds')
            """, Boolean.class, staffId));
        Integer recent = db.queryForObject(
            "SELECT count(*) FROM auth_password_recovery WHERE issued_at > now() - interval '1 hour'", Integer.class);
        if (coolingDown || (recent != null && recent >= MAX_LINKS_PER_HOUR)) return;

        byte[] raw = new byte[32];
        random.nextBytes(raw);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        db.update("""
            INSERT INTO auth_password_recovery(token_hash, staff_id, issued_at, expires_at)
            VALUES (?, ?, now(), now() + make_interval(mins => ?))
            """, hash(token), staffId, LINK_MINUTES);

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(sender.getUsername());
        message.setTo(recipient);
        message.setSubject("SHL Operations password reset for " + account);
        message.setText("A password reset was requested for the SHL Operations account \"" + account + "\".\n\n"
            + "Open this link within " + LINK_MINUTES + " minutes to generate a new password:\n"
            + linkBase + "/reset-password?token=" + token + "\n\n"
            + "The link works once. If you did not request this, ignore this email; the current password stays valid.");
        try
        {
            sender.send(message);
        }
        catch (MailException ex)
        {
            // Never log the token. Keep the row (as used) so the cooldown still applies.
            db.update("UPDATE auth_password_recovery SET used_at=now() WHERE token_hash=?", hash(token));
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Email delivery unavailable");
        }
        audit.record("password-recovery", "PASSWORD_RECOVERY_REQUESTED", "STAFF", staffId.toString(),
            "Recovery link emailed to the configured recovery address");
    }

    /** Consumes a link once and sets a newly generated password, which is returned to show once. */
    @Transactional
    public Map<String, String> redeem(String token)
    {
        if (!enabled() || token == null || !token.matches("[A-Za-z0-9_-]{43}"))
            throw invalidLink();
        List<UUID> consumed = db.queryForList("""
            UPDATE auth_password_recovery SET used_at=now()
            WHERE token_hash=? AND used_at IS NULL AND expires_at > now()
            RETURNING staff_id
            """, UUID.class, hash(token));
        if (consumed.isEmpty()) throw invalidLink();
        UUID staffId = consumed.getFirst();
        List<Map<String, Object>> rows = db.queryForList(
            "SELECT username FROM staff_users WHERE id=? AND enabled FOR UPDATE", staffId);
        if (rows.isEmpty()) throw invalidLink();

        String password = generate();
        db.update("UPDATE staff_users SET password_hash=?, password_changed_at=now() WHERE id=?",
            passwords.encode(password), staffId);
        db.update("UPDATE auth_password_recovery SET used_at=now() WHERE staff_id=? AND used_at IS NULL", staffId);
        db.update("UPDATE auth_sessions SET revoked_at=now() WHERE staff_id=? AND revoked_at IS NULL", staffId);
        audit.record("password-recovery", "PASSWORD_RESET", "STAFF", staffId.toString(),
            "Password regenerated from an emailed recovery link");
        return Map.of("username", (String) rows.getFirst().get("username"), "password", password);
    }

    String generate()
    {
        StringBuilder out = new StringBuilder(GENERATED_LENGTH);
        for (int i = 0; i < GENERATED_LENGTH; i++) out.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
        return out.toString();
    }

    static byte[] hash(String token)
    {
        try
        {
            return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
        }
        catch (NoSuchAlgorithmException ex)
        {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private static ResponseStatusException invalidLink()
    {
        return new ResponseStatusException(HttpStatus.GONE, "This reset link is invalid, expired or already used");
    }

    private static String setting(Environment config, String name, String fallback)
    {
        String value = config.getProperty(name, "").trim();
        return value.isEmpty() ? required(config, fallback) : value;
    }

    private static String required(Environment config, String name)
    {
        String value = config.getProperty(name, "").trim();
        if (value.isEmpty()) throw new IllegalStateException(name + " is required for password recovery");
        return value;
    }

    private static String base(String value)
    {
        URI uri = URI.create(value.replaceAll("/+$", ""));
        if (!"https".equals(uri.getScheme()) && !"http".equals(uri.getScheme()) || uri.getHost() == null)
            throw new IllegalStateException("AUTH_RECOVERY_LINK_BASE must be an http(s) origin");
        return uri.toString();
    }

    private static String address(String value)
    {
        try
        {
            InternetAddress address = new InternetAddress(value, true);
            address.validate();
            if (address.isGroup() || !value.equals(address.getAddress()))
                throw new IllegalStateException("Invalid address in password recovery configuration");
            return value;
        }
        catch (AddressException ex)
        {
            throw new IllegalStateException("Invalid address in password recovery configuration");
        }
    }
}
