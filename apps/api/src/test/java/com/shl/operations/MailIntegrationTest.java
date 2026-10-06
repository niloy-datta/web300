package com.shl.operations;

import com.icegreen.greenmail.junit5.GreenMailExtension;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetupTest;
import com.shl.operations.mailintelligence.MailIntelligenceController;
import com.shl.operations.mailintelligence.MailIntelligenceService;
import com.shl.operations.mailintelligence.MailIntelligenceService.CreateMailbox;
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

import jakarta.mail.Folder;
import jakarta.mail.Session;
import jakarta.mail.Store;

/**
 * Provider integration behaviour against GreenMail (in-process IMAP): connection validation, failure
 * classification, recovery after an outage, and persistent sync cursors. Live Tencent is not covered here.
 */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=test-admin",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "MAIL_ENCRYPTION_KEY=00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
    "mail.imap.allow-plaintext=true",
    "mail.rate.sync-per-minute=50"
})
class MailIntegrationTest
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
            VALUES (?, ?, ?, 'ALLOW', 'test-setup', 'mail integration test')
            """, UUID.randomUUID(), staffId, permission);
    }

    private void as(String username)
    {
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken(username, null, List.of()));
    }

    /** Registers a mailbox through the service and points it at GreenMail; optionally creates the IMAP user. */
    private UUID mailbox(String address, UUID scopedStaff, String actor, boolean withImapUser)
    {
        if (withImapUser)
        {
            greenMail.setUser(address, address, AUTH_CODE);
        }
        as(actor);
        Map<String, Object> created = service.createMailbox(scopedStaff, actor,
            new CreateMailbox(address, "Integration mailbox", AUTH_CODE, null, "Sent"));
        UUID id = (UUID) created.get("id");
        db.update("UPDATE mail_mailboxes SET imap_host = 'localhost', imap_port = ?, imap_ssl = false WHERE id = ?",
            ServerSetupTest.IMAP.getPort(), id);
        return id;
    }

    private void setPort(UUID id, int port)
    {
        db.update("UPDATE mail_mailboxes SET imap_port = ? WHERE id = ?", port, id);
    }

    private Store imapClient(String address) throws Exception
    {
        Properties props = new Properties();
        props.setProperty("mail.store.protocol", "imap");
        Store store = Session.getInstance(props).getStore("imap");
        store.connect("localhost", ServerSetupTest.IMAP.getPort(), address, AUTH_CODE);
        return store;
    }

    private void createSentFolder(String address) throws Exception
    {
        try (Store store = imapClient(address))
        {
            store.getFolder("Sent").create(Folder.HOLDS_MESSAGES);
        }
    }

    private void deliver(String address, String subject)
    {
        GreenMailUtil.sendTextEmailTest(address, "partner@external.test", subject, "Body text");
        greenMail.waitForIncomingEmail(5000, 1);
    }

    private Map<String, Object> syncRow(UUID id)
    {
        return db.queryForMap("SELECT last_sync_status, last_sync_error FROM mail_mailboxes WHERE id = ?", id);
    }

    private long cursor(UUID id)
    {
        Long last = db.queryForObject(
            "SELECT last_uid FROM mail_folder_sync_state WHERE mailbox_id = ? AND folder = 'INBOX'", Long.class, id);
        return last == null ? 0L : last;
    }

    @Test
    void connectionTestListsFoldersForValidCredentials() throws Exception
    {
        String u = uniq();
        String addr = "valid-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u, true);
        createSentFolder(addr);

        as("it-" + u);
        Map<String, Object> result = controller.testConnection(id);

        assertThat(result).containsEntry("ok", true).containsEntry("code", "OK");
        List<String> folders = (List<String>) result.get("folders");
        assertThat(folders).contains("INBOX", "Sent");
    }

    @Test
    void rejectedCredentialsAreClassifiedAsAuthFailed()
    {
        String u = uniq();
        String addr = "noaccount-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);

        UUID id = mailbox(addr, itMember, "it-" + u, false);

        as("it-" + u);
        Map<String, Object> result = controller.testConnection(id);

        assertThat(result).containsEntry("ok", false).containsEntry("code", "AUTH_FAILED");
        assertThat((String) result.get("message")).doesNotContain(AUTH_CODE);
    }

    @Test
    void unreachableServerIsClassifiedAndDoesNotCrash()
    {
        String u = uniq();
        String addr = "down-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u, true);
        setPort(id, 1);

        as("it-" + u);
        Map<String, Object> result = controller.testConnection(id);

        assertThat(result).containsEntry("ok", false).containsEntry("code", "UNREACHABLE");
    }

    @Test
    void missingCredentialsAreRefusedWithConflict()
    {
        String u = uniq();
        String addr = "nocred-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u, true);
        db.update("UPDATE mail_mailboxes SET credential_ciphertext = NULL WHERE id = ?", id);

        as("it-" + u);
        assertThatThrownBy(() -> controller.testConnection(id))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode().value()).isEqualTo(HttpStatus.CONFLICT.value()));
    }

    /** Delivers a message with a chosen sender and Content-Type header, to exercise bounce detection. */
    private void deliverWithHeaders(String address, String from, String contentType, String subject) throws Exception
    {
        java.util.Properties props = new java.util.Properties();
        props.put("mail.smtp.host", "localhost");
        props.put("mail.smtp.port", String.valueOf(ServerSetupTest.SMTP.getPort()));
        jakarta.mail.internet.MimeMessage message = new jakarta.mail.internet.MimeMessage(Session.getInstance(props));
        message.setFrom(new jakarta.mail.internet.InternetAddress(from));
        message.setRecipient(jakarta.mail.Message.RecipientType.TO, new jakarta.mail.internet.InternetAddress(address));
        message.setSubject(subject);
        if (contentType.startsWith("multipart/"))
        {

            jakarta.mail.internet.MimeMultipart multipart = new jakarta.mail.internet.MimeMultipart("report");
            jakarta.mail.internet.MimeBodyPart part = new jakarta.mail.internet.MimeBodyPart();
            part.setText("Delivery failed for one recipient.", "utf-8");
            multipart.addBodyPart(part);
            message.setContent(multipart);
            jakarta.mail.internet.ContentType type = new jakarta.mail.internet.ContentType(multipart.getContentType());
            type.setParameter("report-type", "delivery-status");
            message.saveChanges();
            message.setHeader("Content-Type", type.toString());
        }
        else
        {
            message.setText("Notice body");
            message.saveChanges();
        }
        jakarta.mail.Transport.send(message);
        greenMail.waitForIncomingEmail(5000, 1);
    }

    @Test
    void bounceNoticesAreFlaggedAndCountedButNormalMailIsNot() throws Exception
    {
        String u = uniq();
        String addr = "bounce-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u, true);
        createSentFolder(addr);
        deliverWithHeaders(addr, "mailer-daemon@external.test", "text/plain", "Undelivered " + u);
        deliverWithHeaders(addr, "partner@external.test", "multipart/report; report-type=delivery-status", "Status " + u);
        deliverWithHeaders(addr, "partner@external.test", "text/plain", "Normal " + u);

        as("it-" + u);
        assertThat(controller.sync(id)).containsEntry("newMessages", 3);

        assertThat(service.overview(staffIdOf("it-" + u))).containsEntry("deliveryNotices", 2L);
        Map<String, Object> page = controller.messages(id, "INBOUND", null, null, null, null, 0, 25);
        List<Map<String, Object>> items = (List<Map<String, Object>>) page.get("items");
        for (Map<String, Object> item : items)
        {
            boolean expected = ((String) item.get("subject")).startsWith("Undelivered")
                || ((String) item.get("subject")).startsWith("Status");
            assertThat(item.get("delivery_notice")).isEqualTo(expected);
        }
    }

    @Test
    void twoItMembersHavePerMemberViewStateAndRemoteUnreadIsUntouched() throws Exception
    {
        String u = uniq();
        String addr = "members-" + u + "@shl.test";
        UUID first = staff("it1-" + u, "BD");
        UUID second = staff("it2-" + u, "FINANCE");
        grant(first, READ);
        grant(first, CONFIGURE);
        grant(second, READ);
        UUID id = mailbox(addr, first, "it1-" + u, true);
        db.update("INSERT INTO mail_mailbox_scopes (staff_id, mailbox_id, granted_by) VALUES (?, ?, 'test-setup')",
            second, id);
        createSentFolder(addr);
        deliverWithHeaders(addr, "partner@external.test", "text/plain", "Members " + u);

        as("it1-" + u);
        controller.sync(id);
        assertThat(remoteSeenValue(addr)).as("sync leaves the server unread").isFalse();
        List<Map<String, Object>> items = (List<Map<String, Object>>) controller
            .messages(id, null, null, null, null, null, 0, 25).get("items");
        UUID messageId = (UUID) items.getFirst().get("id");

        controller.recordView(messageId);
        assertThat(remoteSeenValue(addr)).as("IT view leaves the server unread").isFalse();


        as("it1-" + u);
        assertThat(controller.messages(id, null, null, null, null, null, 0, 25)).containsEntry("total", 1L);
        assertThat(service.messages(staffIdOf("it1-" + u),
            new com.shl.operations.mailintelligence.MailIntelligenceService.MessageFilter(
                null, null, "mine", null, null, null, 0, 25))).containsEntry("total", 1L);
        assertThat(service.messages(staffIdOf("it1-" + u),
            new com.shl.operations.mailintelligence.MailIntelligenceService.MessageFilter(
                null, null, "notMine", null, null, null, 0, 25))).containsEntry("total", 0L);

        as("it2-" + u);
        assertThat(service.messages(staffIdOf("it2-" + u),
            new com.shl.operations.mailintelligence.MailIntelligenceService.MessageFilter(
                null, null, "notMine", null, null, null, 0, 25))).containsEntry("total", 1L);
        assertThat(service.messages(staffIdOf("it2-" + u),
            new com.shl.operations.mailintelligence.MailIntelligenceService.MessageFilter(
                null, null, "viewed", null, null, null, 0, 25))).containsEntry("total", 1L);

        List<Map<String, Object>> boxForSecond = service.mailboxes(staffIdOf("it2-" + u));
        assertThat(boxForSecond.getFirst()).containsEntry("not_viewed_by_me_count", 1L)
            .containsEntry("received_count", 1L).containsEntry("sent_count", 0L);
        List<Map<String, Object>> boxForFirst = service.mailboxes(staffIdOf("it1-" + u));
        assertThat(boxForFirst.getFirst()).containsEntry("not_viewed_by_me_count", 0L);

        Long events = db.queryForObject("SELECT count(*) FROM mail_view_events WHERE message_id = ?", Long.class, messageId);
        assertThat(events).isEqualTo(1L);
    }

    private boolean remoteSeenValue(String address) throws Exception
    {
        Properties props = new Properties();
        props.setProperty("mail.store.protocol", "imap");
        try (Store store = Session.getInstance(props).getStore("imap"))
        {
            store.connect("localhost", ServerSetupTest.IMAP.getPort(), address, AUTH_CODE);
            Folder inbox = store.getFolder("INBOX");
            inbox.open(Folder.READ_ONLY);
            try
            {
                return inbox.getMessage(1).isSet(jakarta.mail.Flags.Flag.SEEN);
            }
            finally
            {
                inbox.close(false);
            }
        }
    }

    private UUID staffIdOf(String username)
    {
        return db.queryForObject("SELECT id FROM staff_users WHERE username = ?", UUID.class, username);
    }

    @Test
    void syncRecoversAfterOutageAndCursorPersistsWithoutDuplicates() throws Exception
    {
        String u = uniq();
        String addr = "recover-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u, true);
        createSentFolder(addr);
        deliver(addr, "First " + u);

        as("it-" + u);
        setPort(id, 1);
        assertThat(controller.sync(id)).containsEntry("status", "FAILED");
        assertThat((String) syncRow(id).get("last_sync_error")).startsWith("UNREACHABLE:");

        setPort(id, ServerSetupTest.IMAP.getPort());
        assertThat(controller.sync(id)).containsEntry("status", "OK").containsEntry("newMessages", 1);
        assertThat(syncRow(id)).containsEntry("last_sync_status", "OK").containsEntry("last_sync_error", null);
        long afterFirst = cursor(id);
        assertThat(afterFirst).isGreaterThan(0L);


        assertThat(controller.sync(id)).containsEntry("newMessages", 0);
        assertThat(cursor(id)).isEqualTo(afterFirst);

        deliver(addr, "Second " + u);
        assertThat(controller.sync(id)).containsEntry("newMessages", 1);
        assertThat(cursor(id)).isGreaterThan(afterFirst);

        Long rows = db.queryForObject("SELECT count(*) FROM mail_messages WHERE mailbox_id = ?", Long.class, id);
        assertThat(rows).isEqualTo(2L);
    }
}
