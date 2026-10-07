package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.ResultSet;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class EmailLoginOtpTest
{
    @Test
    void emailsOnlyTheConfiguredRecipientAndRejectsReplayAndChangedPassword() throws Exception
    {
        JdbcTemplate db = mock(JdbcTemplate.class);
        JavaMailSenderImpl smtp = mock(JavaMailSenderImpl.class);
        when(smtp.getUsername()).thenReturn("sender@example.com");
        EmailLoginOtp otp = new EmailLoginOtp(db, new MockEnvironment()
            .withProperty("AUTH_EMAIL_OTP_USERNAME", "staff-test")
            .withProperty("AUTH_EMAIL_OTP_RECIPIENT", "recipient@example.com")
            .withProperty("AUTH_EMAIL_OTP_GMAIL_USERNAME", "sender@example.com")
            .withProperty("AUTH_EMAIL_OTP_GMAIL_APP_PASSWORD", "test-app-password")
            .withProperty("AUTH_EMAIL_OTP_HMAC_KEY", "ab".repeat(32)));
        ReflectionTestUtils.setField(otp, "sender", smtp);

        assertThat(otp.requiredFor("staff-test")).isTrue();
        assertThat(otp.requiredFor("another-user")).isFalse();
        UUID staff = UUID.randomUUID();
        when(db.queryForObject(contains("SELECT EXISTS"), eq(Boolean.class), eq(staff)))
            .thenReturn(false, true);
        otp.issue(staff, "original-hash");
        otp.issue(staff, "original-hash");

        var mail = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(smtp, times(1)).send(mail.capture());
        assertThat(mail.getValue().getTo()).containsExactly("recipient@example.com");
        var match = java.util.regex.Pattern.compile("\\b[0-9]{6}\\b").matcher(mail.getValue().getText());
        assertThat(match.find()).isTrue();
        String code = match.group();

        var challenge = ArgumentCaptor.forClass(UUID.class);
        var digest = ArgumentCaptor.forClass(byte[].class);
        verify(db).update(contains("INSERT INTO auth_email_otp"), eq(staff), challenge.capture(), digest.capture());
        assertThat(digest.getValue()).hasSize(32);

        ResultSet row = mock(ResultSet.class);
        when(row.getObject("challenge_id", UUID.class)).thenReturn(challenge.getValue());
        when(row.getBytes("code_mac")).thenReturn(digest.getValue());
        when(db.query(contains("SELECT challenge_id"), org.mockito.ArgumentMatchers.<RowMapper<Object>>any(),
            eq(staff))).thenAnswer(invocation ->
            {
                RowMapper<Object> mapper = invocation.getArgument(1);
                return List.of(mapper.mapRow(row, 0));
            });
        when(db.update(contains("SET used_at=now()"), eq(staff), eq(challenge.getValue())))
            .thenReturn(1, 0);

        assertThat(otp.match(staff, "changed-hash", code)).isNull();
        assertThat(otp.match(staff, "original-hash", code)).isEqualTo(challenge.getValue());
        assertThat(otp.consume(staff, challenge.getValue())).isTrue();
        assertThat(otp.consume(staff, challenge.getValue())).isFalse();
    }

    @Test
    void enrolledAccountCannotUseEmailAsAnAuthenticatorBypass()
    {
        JdbcTemplate db = mock(JdbcTemplate.class);
        EmailLoginOtp otp = mock(EmailLoginOtp.class);
        MfaService mfa = mock(MfaService.class);
        PasswordEncoder passwords = mock(PasswordEncoder.class);
        AuditService audit = mock(AuditService.class);
        UUID staff = UUID.randomUUID();
        UUID challenge = UUID.randomUUID();
        when(db.queryForMap(contains("FROM auth_login_limits"), anyString()))
            .thenReturn(Map.of("window_started_at", Timestamp.from(Instant.now()), "failures", 0));
        when(db.queryForList(contains("FROM staff_users"), eq("staff-test")))
            .thenReturn(List.of(Map.of("id", staff, "username", "staff-test",
                "password_hash", "stored-hash", "enabled", true, "mfa_enabled", true, "role", "ADMIN")));
        when(passwords.matches("correct-password", "stored-hash")).thenReturn(true);
        when(otp.requiredFor("staff-test")).thenReturn(true);
        when(otp.match(staff, "stored-hash", "123456")).thenReturn(challenge);
        SessionService sessions = new SessionService(db, passwords, audit, mfa, otp, mock(PasskeyService.class),
            new DeviceService(db, audit, "off"), mock(DeviceSetupCodes.class), true);

        assertThatThrownBy(() -> sessions.login("staff-test", "wrong-password", null, null))
            .isInstanceOf(ResponseStatusException.class);
        verify(otp, never()).issue(any(), anyString());

        assertThatThrownBy(() -> sessions.login("staff-test", "correct-password", null, null))
            .isInstanceOf(EmailLoginOtp.Required.class)
            .hasMessageContaining("Email code required");
        verify(otp).issue(staff, "stored-hash");

        assertThatThrownBy(() -> sessions.login("staff-test", "correct-password", null, "123456"))
            .isInstanceOf(EmailLoginOtp.Required.class);
        assertThatThrownBy(() -> sessions.login("staff-test", "correct-password", "invalid", "123456"))
            .isInstanceOf(ResponseStatusException.class);
        verify(otp, never()).consume(any(), any());

        when(mfa.verify(staff, "valid-authenticator")).thenReturn(true);
        when(otp.consume(staff, challenge)).thenReturn(true);
        assertThat(sessions.login("staff-test", "correct-password", "valid-authenticator", "123456").token())
            .isNotBlank();
    }
}
