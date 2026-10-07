package com.shl.operations;

import com.icegreen.greenmail.junit5.GreenMailExtension;
import com.icegreen.greenmail.util.GreenMailUtil;
import com.icegreen.greenmail.util.ServerSetupTest;
import com.shl.operations.mailintelligence.MailIntelligenceController;
import com.shl.operations.mailintelligence.MailIntelligenceService;
import com.shl.operations.mailintelligence.MailIntelligenceService.CreateMailbox;
import com.shl.operations.mailintelligence.MailIntelligenceService.MessageFilter;
import jakarta.mail.Flags;
import jakarta.mail.Folder;
import jakarta.mail.Message;
import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.Store;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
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
 * Mail Intelligence security and behaviour tests. The IMAP side is GreenMail, a real in-process IMAP server,
 * so flag behaviour is checked over the wire. Tencent / Foxmail itself is NOT covered here.
 *
 * Each test uses fresh usernames and mailbox addresses: mail view events are immutable and cannot be cleaned up.
 */
@SpringBootTest(properties = {
    "BOOTSTRAP_ADMIN_USERNAME=test-admin",
    "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456",
    "MAIL_ENCRYPTION_KEY=00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
    "mail.imap.allow-plaintext=true",
    "mail.owner-view.enabled=true"
})
class MailIntelligenceTest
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
            VALUES (?, ?, ?, 'ALLOW', 'test-setup', 'mail intelligence test')
            """, UUID.randomUUID(), staffId, permission);
    }

    private void as(String username)
    {
        SecurityContextHolder.getContext().setAuthentication(
            new UsernamePasswordAuthenticationToken(username, null, List.of()));
    }

    /** Creates a mailbox through the service and points it at the in-process GreenMail IMAP server. */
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

    private void deliver(String address, String subject)
    {
        GreenMailUtil.sendTextEmailTest(address, "partner@external.test", subject, "Body text");
        greenMail.waitForIncomingEmail(5000, 1);
    }

    private static void assertForbidden(Runnable action)
    {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(ResponseStatusException.class,
            e -> assertThat(e.getStatusCode().value()).isEqualTo(HttpStatus.FORBIDDEN.value()));
    }



    @Test
    void businessRolesAndUnknownAccountsAreDeniedWithoutExplicitGrant()
    {
        String u = uniq();

        for (String role : List.of("MANAGEMENT", "BD", "SOURCING", "LOGISTICS", "FINANCE"))
        {
            staff(role.toLowerCase() + "-" + u, role);
            as(role.toLowerCase() + "-" + u);
            assertForbidden(() -> controller.overview());
            assertForbidden(() -> controller.mailboxes());
        }
        as("ghost-" + u);
        assertForbidden(() -> controller.overview());
    }

    @Test
    void disabledStaffWithGrantIsDenied()
    {
        String u = uniq();
        UUID id = staff("disabled-" + u, "FINANCE");
        grant(id, READ);
        db.update("UPDATE staff_users SET enabled = false WHERE id = ?", id);
        as("disabled-" + u);
        assertForbidden(() -> controller.overview());
    }

    @Test
    void grantedMemberSeesOnlyScopedMailboxes()
    {
        String u = uniq();
        String addrA = "a-" + u + "@shl.test";
        String addrB = "b-" + u + "@shl.test";
        UUID admin = staff("admin-" + u, "ADMIN");
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);

        mailbox(addrA, itMember, "admin-" + u);
        mailbox(addrB, admin, "admin-" + u);


        as("it-" + u);
        List<Map<String, Object>> visible = controller.mailboxes();
        assertThat(visible).extracting(m -> m.get("address")).containsExactly(addrA);
        assertThat(visible.getFirst()).doesNotContainKey("credential_ciphertext");

        UUID outOfScope = (UUID) db.queryForObject(
            "SELECT id FROM mail_mailboxes WHERE address = ?", UUID.class, addrB);
        assertForbidden(() -> controller.messages(outOfScope, null, null, null, null, null, 0, 25));
    }

    @Test
    void syncRequiresConfigurePermission()
    {
        String u = uniq();
        String addr = "cfg-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        UUID id = mailbox(addr, itMember, "it-" + u);

        as("it-" + u);
        assertForbidden(() -> controller.sync(id));
    }



    @Test
    void syncNeverChangesRemoteSeenFlagAndIsIdempotent() throws Exception
    {
        String u = uniq();
        String addr = "flags-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u);
        createSentFolder(addr);
        deliver(addr, "Quarterly terms " + u);

        assertThat(remoteSeen(addr)).isFalse();

        as("it-" + u);
        Map<String, Object> first = controller.sync(id);
        assertThat(first).containsEntry("status", "OK").containsEntry("newMessages", 1);
        assertThat(remoteSeen(addr)).as("sync must not set \\Seen on the provider").isFalse();

        Map<String, Object> second = controller.sync(id);
        assertThat(second).containsEntry("status", "OK").containsEntry("newMessages", 0);
        assertThat(remoteSeen(addr)).isFalse();

        Map<String, Object> page = controller.messages(id, "INBOUND", null, null, null, null, 0, 25);
        assertThat(page).containsEntry("total", 1L);
    }

    @Test
    void providerOutageIsRecordedWithoutCrashing()
    {
        String u = uniq();
        String addr = "down-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u);
        db.update("UPDATE mail_mailboxes SET imap_port = 1 WHERE id = ?", id);

        as("it-" + u);
        Map<String, Object> result = controller.sync(id);
        assertThat(result).containsEntry("status", "FAILED");
        assertThat((String) result.get("error")).doesNotContain(AUTH_CODE);
        Map<String, Object> row = db.queryForMap("SELECT last_sync_status, last_sync_error FROM mail_mailboxes WHERE id = ?", id);
        assertThat(row).containsEntry("last_sync_status", "FAILED");
    }



    @Test
    void viewHistoryIsIndependentPerMemberAndAuditIsImmutable() throws Exception
    {
        String u = uniq();
        String addr = "views-" + u + "@shl.test";
        UUID first = staff("it1-" + u, "BD");
        UUID second = staff("it2-" + u, "FINANCE");
        grant(first, READ);
        grant(first, CONFIGURE);
        UUID id = mailbox(addr, first, "it1-" + u);
        grant(second, READ);
        db.update("INSERT INTO mail_mailbox_scopes (staff_id, mailbox_id, granted_by) VALUES (?, ?, 'test-setup')",
            second, id);
        createSentFolder(addr);
        deliver(addr, "Views test " + u);

        as("it1-" + u);
        controller.sync(id);
        List<Map<String, Object>> items = (List<Map<String, Object>>) controller
            .messages(id, null, null, null, null, null, 0, 25).get("items");
        UUID messageId = (UUID) items.getFirst().get("id");

        controller.recordView(messageId);
        controller.recordView(messageId);
        as("it2-" + u);
        controller.recordView(messageId);

        Map<String, Object> detail = controller.message(messageId);
        assertThat(detail).containsEntry("viewedByIt", true);
        List<Map<String, Object>> viewers = (List<Map<String, Object>>) detail.get("viewers");
        assertThat(viewers).hasSize(2);
        assertThat(viewers).anySatisfy(v ->
        {
            assertThat(v.get("username")).isEqualTo("it1-" + u);
            assertThat(v.get("view_count")).isEqualTo(2);
        });
        assertThat(viewers).anySatisfy(v ->
        {
            assertThat(v.get("username")).isEqualTo("it2-" + u);
            assertThat(v.get("view_count")).isEqualTo(1);
        });

        as("it1-" + u);
        assertThat(controller.message(messageId)).containsEntry("viewedByMe", true);

        Long events = db.queryForObject(
            "SELECT count(*) FROM mail_view_events WHERE message_id = ?", Long.class, messageId);
        assertThat(events).isEqualTo(3L);

        assertThatThrownBy(() -> db.update("UPDATE mail_view_events SET actor = 'tampered' WHERE message_id = ?", messageId))
            .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> db.update("DELETE FROM mail_view_events WHERE message_id = ?", messageId))
            .isInstanceOf(DataAccessException.class);
    }

    @Test
    void searchAndFiltersStayInsideScope() throws Exception
    {
        String u = uniq();
        String addr = "search-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        UUID id = mailbox(addr, itMember, "it-" + u);
        createSentFolder(addr);
        deliver(addr, "Needle " + u);
        as("it-" + u);
        controller.sync(id);

        MessageFilter byText = new MessageFilter(null, null, "not", "needle " + u.toUpperCase(), null, null, 0, 25);
        Map<String, Object> hits = service.messages(staffIdOf("it-" + u), byText);
        assertThat(hits).containsEntry("total", 1L);

        MessageFilter wildcard = new MessageFilter(null, null, null, "%", null, null, 0, 25);
        assertThat(service.messages(staffIdOf("it-" + u), wildcard)).containsEntry("total", 0L);
    }



    @Test
    void adminSeesEveryMailboxWithoutAGrant()
    {
        String u = uniq();
        String addr = "adm-" + u + "@shl.test";
        UUID owner = staff("it-" + u, "BD");
        mailbox(addr, owner, "it-" + u);
        staff("admin-" + u, "ADMIN");

        as("admin-" + u);
        assertThat(controller.mailboxes()).extracting(m -> m.get("address")).contains(addr);
        assertThat(controller.accessSummary())
            .containsEntry("canMonitor", true)
            .containsEntry("canManageTeam", true);
    }

    @Test
    void itTeamMemberSeesCurrentAndFutureMailboxesUntilRemoved()
    {
        String u = uniq();
        String before = "before-" + u + "@shl.test";
        String after = "after-" + u + "@shl.test";
        UUID registrar = staff("reg-" + u, "BD");
        mailbox(before, registrar, "reg-" + u);
        UUID member = staff("team-" + u, "LOGISTICS");
        staff("admin-" + u, "ADMIN");

        as("team-" + u);
        assertForbidden(() -> controller.mailboxes());
        assertForbidden(() -> controller.addTeamMember(new MailIntelligenceController.TeamMemberRequest("team-" + u)));

        as("admin-" + u);
        controller.addTeamMember(new MailIntelligenceController.TeamMemberRequest("team-" + u));
        mailbox(after, registrar, "reg-" + u);

        as("team-" + u);
        assertThat(controller.mailboxes()).extracting(m -> m.get("address")).contains(before, after);
        assertThat(controller.accessSummary()).containsEntry("canManageTeam", false);
        assertForbidden(() -> controller.addTeamMember(new MailIntelligenceController.TeamMemberRequest("reg-" + u)));

        as("admin-" + u);
        controller.removeTeamMember(member);
        as("team-" + u);
        assertForbidden(() -> controller.mailboxes());
    }

    @Test
    void disabledItTeamMemberIsDenied()
    {
        String u = uniq();
        UUID member = staff("team-" + u, "BD");
        db.update("INSERT INTO mail_it_team (staff_id, granted_by) VALUES (?, 'test-setup')", member);
        db.update("UPDATE staff_users SET enabled = false WHERE id = ?", member);
        as("team-" + u);
        assertForbidden(() -> controller.overview());
    }



    @Test
    void ownerSeesOnlyOwnMailboxAndItCheckStatus() throws Exception
    {
        String u = uniq();
        String own = "own-" + u + "@shl.test";
        String other = "other-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        grant(itMember, CONFIGURE);
        staff("owner-" + u, "SOURCING");
        UUID ownId = mailbox(own, itMember, "it-" + u);
        mailbox(other, itMember, "it-" + u);
        createSentFolder(own);
        deliver(own, "Owner check " + u);

        staff("admin-" + u, "ADMIN");
        as("admin-" + u);
        controller.setOwner(ownId, new MailIntelligenceController.OwnerRequest("owner-" + u));

        as("it-" + u);
        controller.sync(ownId);

        as("owner-" + u);
        assertForbidden(() -> controller.overview());
        assertThat(controller.accessSummary())
            .containsEntry("canMonitor", false)
            .containsEntry("ownedMailboxes", 1L)
            .containsEntry("ownerViewEnabled", true);
        assertThat(controller.myMailboxes()).extracting(m -> m.get("address")).containsExactly(own);

        Map<String, Object> page = controller.myMessages(null, null, null, null, 0, 25);
        assertThat(page).containsEntry("total", 1L);
        Map<String, Object> item = ((List<Map<String, Object>>) page.get("items")).getFirst();
        assertThat(item).containsEntry("checked_by_it", false).doesNotContainKey("viewers");
        assertThat(controller.myMessages(null, null, "no", null, 0, 25)).containsEntry("total", 1L);


        Long views = db.queryForObject("SELECT count(*) FROM mail_it_views WHERE message_id = ?", Long.class, item.get("id"));
        assertThat(views).isZero();

        as("it-" + u);
        controller.recordView((UUID) item.get("id"));

        as("owner-" + u);
        Map<String, Object> checked = ((List<Map<String, Object>>) controller
            .myMessages(null, null, "yes", null, 0, 25).get("items")).getFirst();
        assertThat(checked).containsEntry("checked_by_it", true);
        assertThat(checked.get("first_checked_at")).isNotNull();
    }

    @Test
    void ownerLinkRequiresTeamManagement()
    {
        String u = uniq();
        String addr = "link-" + u + "@shl.test";
        UUID itMember = staff("it-" + u, "BD");
        grant(itMember, READ);
        UUID id = mailbox(addr, itMember, "it-" + u);
        staff("owner-" + u, "BD");

        as("it-" + u);
        assertForbidden(() -> controller.setOwner(id, new MailIntelligenceController.OwnerRequest("owner-" + u)));
    }

    private UUID staffIdOf(String username)
    {
        return db.queryForObject("SELECT id FROM staff_users WHERE username = ?", UUID.class, username);
    }
}
