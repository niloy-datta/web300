package com.shl.operations;

import com.icegreen.greenmail.junit5.GreenMailExtension;
import com.icegreen.greenmail.util.ServerSetupTest;
import com.shl.operations.mailintelligence.ImapMetadataReader;
import com.shl.operations.mailintelligence.MailIntelligenceController;
import com.shl.operations.mailintelligence.MailIntelligenceService;
import com.shl.operations.mailintelligence.MailIntelligenceService.CreateMailbox;
import com.shl.operations.mailintelligence.MailSyncScheduler;
import jakarta.activation.DataHandler;
import jakarta.mail.Flags;
import jakarta.mail.Folder;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.Store;
import jakarta.mail.Transport;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.util.ByteArrayDataSource;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static com.shl.operations.mailintelligence.MailAccess.CONFIGURE;
import static com.shl.operations.mailintelligence.MailAccess.READ;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Phase 1.5 security and read-status tests: content retrieval, out-of-scope IDs, rate limiting, and the
 * background-sync default. Uses GreenMail (real in-process IMAP) for flag checks over the wire.
 */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=test-admin",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "MAIL_ENCRYPTION_KEY=00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
    "mail.imap.allow-plaintext=true",
    "mail.rate.sync-per-minute=3"
})
class MailContentTest
{
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17.6");
    static
    {
        postgres.start();
    }

    @RegisterExtension
    static GreenMailExtension greenMail = new GreenMailExtension(ServerSetupTest.ALL);

    static final String AUTH_CODE = "imap-client-code-0123456789";

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry)
    {
        registry.add("DB_URL", postgres::getJdbcUrl);
        registry.add("DB_USERNAME", postgres::getUsername);
        registry.add("DB_PASSWORD", postgres::getPassword);
    }

    @Autowired
    JdbcTemplate db;

    @Autowired
    MailIntelligenceController controller;

    @Autowired
    MailIntelligenceService service;

    @Autowired(required = false)
    MailSyncScheduler scheduler;

    private static String uniq()
    {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    private UUID staff(String username, String role)
    {
        UUID id = UUID.randomUUID();
        db.update("INSERT INTO staff_users (id, username, password_hash, role, enabled) VALUES (?, ?, ?, ?, true)",
            id, username, "{test}not-a-real-hash", role);
        return id;
    }

    private void grant(UUID staffId, String permission)
    {
        db.update("""
            INSERT INTO user_permission_overrides (id, staff_id, permission_id, grant_type, granted_by, reason)
            VALUES (?, ?, ?, 'ALLOW', 'test-setup', 'mail content test')
            """, UUID.randomUUID(), staffId, permission);
    }

    private void as(String username)
    {
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken(username, null, List.of()));
    }

    private UUID mailbox(String address, UUID scopedStaff, String actor)
    {
        greenMail.setUser(address, address, AUTH_CODE);
        as(actor);
        Map<String, Object> created = service.createMailbox(scopedStaff, actor,
            new CreateMailbox(address, "Test mailbox", AUTH_CODE, null, "Sent"));
        UUID id = (UUID) created.get("id");
        db.update("UPDATE mail_mailboxes SET imap_host = 'localhost', imap_port = ?, imap_ssl = false WHERE id = ?",
            ServerSetupTest.IMAP.getPort(), id);
        return id;
    }

    private Store imap(String address) throws MessagingException
    {
        Properties props = new Properties();
        props.setProperty("mail.store.protocol", "imap");
        Store store = Session.getInstance(props).getStore("imap");
        store.connect("localhost", ServerSetupTest.IMAP.getPort(), address, AUTH_CODE);
        return store;
    }

    private void createSentFolder(String address) throws MessagingException
    {
        try (Store store = imap(address))
        {
            store.getFolder("Sent").create(Folder.HOLDS_MESSAGES);
        }
    }

    private boolean remoteSeen(String address) throws MessagingException
    {
        try (Store store = imap(address))
        {
            Folder inbox = store.getFolder("INBOX");
            inbox.open(Folder.READ_ONLY);
            try
            {
                return inbox.getMessage(1).isSet(Flags.Flag.SEEN);
            }
            finally
            {
                inbox.close(false);
            }
        }
    }

    /** Delivers a multipart message: text/plain, text/html with a tracking image, and a PDF attachment. */
    private void deliverRichMessage(String address, String subject) throws Exception
    {
        Properties props = new Properties();
        props.put("mail.smtp.host", "localhost");
        props.put("mail.smtp.port", String.valueOf(ServerSetupTest.SMTP.getPort()));
        MimeMessage message = new MimeMessage(Session.getInstance(props));
        message.setFrom(new InternetAddress("partner@external.test"));
        message.setRecipient(Message.RecipientType.TO, new InternetAddress(address));
        message.setSubject(subject, StandardCharsets.UTF_8.name());

        MimeMultipart body = new MimeMultipart("mixed");
        MimeBodyPart plain = new MimeBodyPart();
        plain.setText("Plain body for preview", StandardCharsets.UTF_8.name());
        body.addBodyPart(plain);

        MimeBodyPart html = new MimeBodyPart();
        html.setContent("<img src=\"http://tracker.test/pixel.png\"><p>html</p>", "text/html; charset=utf-8");
        body.addBodyPart(html);

        MimeBodyPart attachment = new MimeBodyPart();
        attachment.setDataHandler(new DataHandler(new ByteArrayDataSource(new byte[]{1, 2, 3, 4}, "application/pdf")));
        attachment.setFileName("terms.pdf");
        body.addBodyPart(attachment);

        message.setContent(body);
        message.saveChanges();
        Transport.send(message);
    }

    private UUID firstMessageId(UUID mailboxId)
    {
        List<Map<String, Object>> items = (List<Map<String, Object>>) controller
            .messages(mailboxId, null, null, null, null, null, 0, 25).get("items");
        return (UUID) items.getFirst().get("id");
    }

    private static void assertStatus(Runnable action, HttpStatus expected)
    {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(ResponseStatusException.class,
            e -> assertThat(e.getStatusCode().value()).isEqualTo(expected.value()));
    }

    @Test
    void contentRetrievalNeverChangesRemoteUnreadAndRecordsLocalView() throws Exception
    {
        String u = uniq();
        String addr = "content-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u);
        createSentFolder(addr);
        deliverRichMessage(addr, "Terms " + u);
        greenMail.waitForIncomingEmail(5000, 1);

        assertThat(remoteSeen(addr)).as("precondition: unread on the server").isFalse();

        as("it-" + u);
        assertThat(controller.sync(id)).containsEntry("status", "OK");
        UUID messageId = firstMessageId(id);

        controller.recordView(messageId);
        Map<String, Object> content = controller.content(messageId);

        assertThat((String) content.get("text")).contains("Plain body for preview");
        assertThat(content).containsEntry("htmlOnly", false).containsEntry("htmlRendered", false)
            .containsEntry("externalContentLoaded", false);
        List<ImapMetadataReader.Attachment> attachments =
            (List<ImapMetadataReader.Attachment>) content.get("attachments");
        assertThat(attachments).hasSize(1);
        assertThat(attachments.getFirst().filename()).isEqualTo("terms.pdf");
        assertThat(attachments.getFirst().contentType()).isEqualTo("application/pdf");

        assertThat(remoteSeen(addr)).as("content retrieval must not set \\Seen on the provider").isFalse();

        Map<String, Object> detail = controller.message(messageId);
        assertThat(detail).containsEntry("viewedByMe", true).containsEntry("viewedByIt", true);
    }

    @Test
    void outOfScopeAndNonexistentMessagesReturnIdenticalForbidden() throws Exception
    {
        String u = uniq();
        String addr = "scope-" + u + "@shl.test";
        UUID owner = staff("owner-" + u, "BD");
        grant(owner, READ);
        grant(owner, CONFIGURE);
        UUID id = mailbox(addr, owner, "owner-" + u);
        createSentFolder(addr);
        deliverRichMessage(addr, "Scoped " + u);
        greenMail.waitForIncomingEmail(5000, 1);
        as("owner-" + u);
        controller.sync(id);
        UUID messageId = firstMessageId(id);

        UUID outsider = staff("outsider-" + u, "BD");
        grant(outsider, READ);
        as("outsider-" + u);
        assertStatus(() -> controller.content(messageId), HttpStatus.FORBIDDEN);
        assertStatus(() -> controller.recordView(messageId), HttpStatus.FORBIDDEN);
        assertStatus(() -> controller.message(messageId), HttpStatus.FORBIDDEN);
        assertStatus(() -> controller.content(UUID.randomUUID()), HttpStatus.FORBIDDEN);
    }

    @Test
    void adminCannotProbeUnknownMessageIds()
    {
        String u = uniq();
        staff("admin-" + u, "ADMIN");
        as("admin-" + u);
        assertStatus(() -> controller.content(UUID.randomUUID()), HttpStatus.FORBIDDEN);
    }

    @Test
    void syncIsRateLimitedPerStaffMember() throws Exception
    {
        String u = uniq();
        String addr = "rate-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u);
        createSentFolder(addr);

        as("it-" + u);
        for (int i = 0; i < 3; i++)
        {
            controller.sync(id);
        }
        assertStatus(() -> controller.sync(id), HttpStatus.TOO_MANY_REQUESTS);
    }

    @Test
    void personalMailViewIsOffByDefault()
    {
        String u = uniq();
        staff("owner-" + u, "BD");
        as("owner-" + u);
        assertThat(controller.accessSummary()).containsEntry("ownerViewEnabled", false);
        assertStatus(controller::myMailboxes, HttpStatus.NOT_FOUND);
        assertStatus(() -> controller.myMessages(null, null, null, null, 0, 25), HttpStatus.NOT_FOUND);
    }

    @Test
    void backgroundSyncIsOffByDefault()
    {
        assertThat(scheduler).as("MAIL_SYNC_ENABLED defaults to false; no scheduler bean").isNull();
    }
}
