package com.shl.operations.security;

import com.shl.operations.enterprise.AuditService;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class PasswordRecoveryTest
{
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final AuditService audit = mock(AuditService.class);
    private final JavaMailSenderImpl smtp = mock(JavaMailSenderImpl.class);

    private PasswordRecovery configured()
    {
        PasswordRecovery recovery = new PasswordRecovery(db, encoder, audit, new MockEnvironment()
            .withProperty("AUTH_RECOVERY_RECIPIENT", "recovery@example.com")
            .withProperty("AUTH_RECOVERY_LINK_BASE", "https://ops.example.com/")
            .withProperty("AUTH_RECOVERY_GMAIL_USERNAME", "sender@example.com")
            .withProperty("AUTH_RECOVERY_GMAIL_APP_PASSWORD", "test app password"));
        ReflectionTestUtils.setField(recovery, "sender", smtp);
        when(smtp.getUsername()).thenReturn("sender@example.com");
        return recovery;
    }

    @Test
    void disabledWithoutRecipientAndSendsNothing()
    {
        PasswordRecovery recovery = new PasswordRecovery(db, encoder, audit, new MockEnvironment());
        assertThat(recovery.enabled()).isFalse();
        recovery.request("admin");
        verifyNoInteractions(db);
        assertThatThrownBy(() -> recovery.redeem("a".repeat(43))).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void emailsOneTimeLinkOnlyToConfiguredRecipientAndStoresOnlyItsHash()
    {
        PasswordRecovery recovery = configured();
        UUID staff = UUID.randomUUID();
        when(db.queryForList(contains("FROM staff_users"), eq("Admin")))
            .thenReturn(List.of(Map.of("id", staff, "username", "admin")));
        when(db.queryForObject(contains("SELECT EXISTS"), eq(Boolean.class), eq(staff))).thenReturn(false);
        when(db.queryForObject(contains("count(*)"), eq(Integer.class))).thenReturn(0);

        recovery.request("Admin");

        var mail = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(smtp).send(mail.capture());
        assertThat(mail.getValue().getTo()).containsExactly("recovery@example.com");
        var link = Pattern.compile("https://ops\\.example\\.com/reset-password\\?token=([A-Za-z0-9_-]{43})")
            .matcher(mail.getValue().getText());
        assertThat(link.find()).isTrue();
        String token = link.group(1);

        var stored = ArgumentCaptor.forClass(byte[].class);
        verify(db).update(contains("INSERT INTO auth_password_recovery"), stored.capture(), eq(staff),
            eq(PasswordRecovery.LINK_MINUTES));
        assertThat(stored.getValue()).isEqualTo(PasswordRecovery.hash(token));
        assertThat(new String(stored.getValue(), java.nio.charset.StandardCharsets.ISO_8859_1)).doesNotContain(token);
    }

    @Test
    void unknownAccountCooldownAndHourlyCapSendNoMail()
    {
        PasswordRecovery recovery = configured();
        when(db.queryForList(contains("FROM staff_users"), eq("nobody"))).thenReturn(List.of());
        recovery.request("nobody");

        UUID staff = UUID.randomUUID();
        when(db.queryForList(contains("FROM staff_users"), eq("admin")))
            .thenReturn(List.of(Map.of("id", staff, "username", "admin")));
        when(db.queryForObject(contains("SELECT EXISTS"), eq(Boolean.class), eq(staff))).thenReturn(true, false);
        when(db.queryForObject(contains("count(*)"), eq(Integer.class))).thenReturn(0, PasswordRecovery.MAX_LINKS_PER_HOUR);
        recovery.request("admin");
        recovery.request("admin");

        verify(smtp, never()).send(any(SimpleMailMessage.class));
    }

    @Test
    void redeemSetsGeneratedPasswordRevokesSessionsAndCannotBeReplayed()
    {
        PasswordRecovery recovery = configured();
        UUID staff = UUID.randomUUID();
        String token = "b".repeat(43);
        when(db.queryForList(contains("RETURNING staff_id"), eq(UUID.class), any(byte[].class)))
            .thenReturn(List.of(staff), List.of());
        when(db.queryForList(contains("SELECT username FROM staff_users"), eq(staff)))
            .thenReturn(List.of(Map.of("username", "admin")));
        when(encoder.encode(anyString())).thenReturn("new-hash");

        Map<String, String> result = recovery.redeem(token);

        assertThat(result.get("username")).isEqualTo("admin");
        assertThat(result.get("password")).hasSize(24);
        verify(encoder).encode(result.get("password"));
        verify(db).update(contains("UPDATE staff_users SET password_hash"), eq("new-hash"), eq(staff));
        verify(db).update(contains("UPDATE auth_sessions SET revoked_at"), eq(staff));
        assertThatThrownBy(() -> recovery.redeem(token)).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> recovery.redeem("not-a-token")).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void generatedPasswordsAreLongAndDistinct()
    {
        PasswordRecovery recovery = configured();
        String first = recovery.generate();
        assertThat(first).hasSize(24).isNotEqualTo(recovery.generate());
    }
}
