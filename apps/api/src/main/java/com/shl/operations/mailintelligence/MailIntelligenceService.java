package com.shl.operations.mailintelligence;

import com.shl.operations.enterprise.AuditService;
import com.shl.operations.mailintelligence.MailSyncService.SyncOutcome;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Database-backed Mail Intelligence queries and IT view history.
 * Every read is restricted to the caller's approved mailbox scope in SQL, not only in the controller.
 */
@Service
public class MailIntelligenceService
{
    private static final Set<String> DIRECTIONS = Set.of("INBOUND", "OUTBOUND");
    /** viewed/not: any IT member. mine/notMine: the requesting member's own history. */
    private static final Set<String> VIEWED_FILTERS = Set.of("viewed", "not", "mine", "notMine");
    static final int MAX_TEXT_CHARS = 200_000;

    public record MessageFilter(UUID mailboxId, String direction, String viewed, String q,
                                LocalDate from, LocalDate to, int page, int size)
    {
    }

    public record CreateMailbox(String address, String displayName, String authorizationCode,
                                String inboundFolder, String sentFolder, String ownerUsername)
    {
        public CreateMailbox(String address, String displayName, String authorizationCode,
                             String inboundFolder, String sentFolder)
        {
            this(address, displayName, authorizationCode, inboundFolder, sentFolder, null);
        }
    }

    /** Owner self-view filter. checked: "yes" (IT has checked) or "no". */
    public record OwnerFilter(UUID mailboxId, String direction, String checked, String q, int page, int size)
    {
    }

    private final JdbcTemplate db;
    private final MailAccess access;
    private final MailCredentialCipher cipher;
    private final MailSyncService sync;
    private final ImapMetadataReader reader;
    private final MailRateLimiter rateLimiter;
    private final AuditService audit;
    private final int syncPerMinute;
    private final int readPerMinute;

    public MailIntelligenceService(JdbcTemplate db, MailAccess access, MailCredentialCipher cipher,
        MailSyncService sync, ImapMetadataReader reader, MailRateLimiter rateLimiter, AuditService audit,
        @Value("${mail.rate.sync-per-minute:6}") int syncPerMinute,
        @Value("${mail.rate.read-per-minute:120}") int readPerMinute)
    {
        this.db = db;
        this.access = access;
        this.cipher = cipher;
        this.sync = sync;
        this.reader = reader;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.syncPerMinute = syncPerMinute;
        this.readPerMinute = readPerMinute;
    }

    /**
     * Plain-text preview fetched live from the provider with BODY.PEEK. Nothing is stored on SHL's side.
     * Attachments are listed as metadata only. Fails closed on stale identity and on provider errors.
     */
    public Map<String, Object> content(UUID staffId, UUID messageId)
    {
        access.requireMessageScope(staffId, messageId);
        rateLimiter.acquire("read", staffId, readPerMinute);

        Map<String, Object> row = db.queryForMap(
            "SELECT mailbox_id, folder, uid_validity, uid FROM mail_messages WHERE id = ?", messageId);
        ImapMetadataReader.Endpoint endpoint;
        try
        {
            endpoint = sync.endpointFor((UUID) row.get("mailbox_id"));
        }
        catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Mailbox is not connected");
        }
        try
        {
            ImapMetadataReader.Content content = reader.fetchContent(endpoint, (String) row.get("folder"),
                ((Number) row.get("uid_validity")).longValue(), ((Number) row.get("uid")).longValue(),
                MAX_TEXT_CHARS);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("text", content.text());
            out.put("htmlOnly", content.htmlOnly());
            out.put("truncated", content.truncated());
            out.put("attachments", content.attachments());
            out.put("htmlRendered", false);
            out.put("externalContentLoaded", false);
            return out;
        }
        catch (ImapMetadataReader.StaleMailboxException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
        catch (Exception e)
        {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                ImapMetadataReader.describe(e, endpoint.password()));
        }
    }

    public Map<String, Object> overview(UUID staffId)
    {
        Map<String, Object> row = db.queryForMap("""
            SELECT
              count(*) FILTER (WHERE m.direction = 'OUTBOUND') AS sent,
              count(*) FILTER (WHERE m.direction = 'INBOUND') AS received,
              count(*) FILTER (WHERE m.direction = 'INBOUND' AND m.delivery_notice) AS delivery_notices,
              count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)) AS not_viewed,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)) AS viewed
            FROM mail_messages m
            WHERE m.mailbox_id IN (SELECT mailbox_id FROM mail_effective_scopes WHERE staff_id = ?)
            """, staffId);

        Map<String, Object> health = db.queryForMap("""
            SELECT count(*) AS mailboxes,
                   count(*) FILTER (WHERE mb.last_sync_status = 'FAILED') AS sync_failures,
                   max(mb.last_success_at) AS last_success_at
            FROM mail_mailboxes mb
            JOIN mail_effective_scopes s ON s.mailbox_id = mb.id AND s.staff_id = ?
            """, staffId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mailboxes", health.get("mailboxes"));
        out.put("sent", row.get("sent"));
        out.put("received", row.get("received"));
        out.put("deliveryNotices", row.get("delivery_notices"));
        out.put("notViewed", row.get("not_viewed"));
        out.put("viewed", row.get("viewed"));
        out.put("syncFailures", health.get("sync_failures"));
        out.put("lastSuccessfulSyncAt", health.get("last_success_at"));

        out.put("deliveryStatusAvailable", false);
        return out;
    }

    public List<Map<String, Object>> mailboxes(UUID staffId)
    {
        return db.queryForList("""
            SELECT mb.id, mb.address, mb.display_name, mb.enabled, mb.inbound_folder, mb.sent_folder,
                   mb.owner_staff_id, (SELECT o.username FROM staff_users o WHERE o.id = mb.owner_staff_id) AS owner_username,
                   mb.last_attempt_at, mb.last_success_at, mb.last_sync_status, mb.last_sync_error,
                   (SELECT count(*) FROM mail_messages m WHERE m.mailbox_id = mb.id) AS message_count,
                   (SELECT count(*) FROM mail_messages m WHERE m.mailbox_id = mb.id AND m.direction = 'OUTBOUND') AS sent_count,
                   (SELECT count(*) FROM mail_messages m WHERE m.mailbox_id = mb.id AND m.direction = 'INBOUND') AS received_count,
                   (SELECT count(*) FROM mail_messages m
                     WHERE m.mailbox_id = mb.id
                       AND NOT EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)) AS not_viewed_count,
                   (SELECT count(*) FROM mail_messages m
                     WHERE m.mailbox_id = mb.id
                       AND NOT EXISTS (SELECT 1 FROM mail_it_views v
                                       WHERE v.message_id = m.id AND v.staff_id = ?)) AS not_viewed_by_me_count
            FROM mail_mailboxes mb
            JOIN mail_effective_scopes s ON s.mailbox_id = mb.id AND s.staff_id = ?
            ORDER BY mb.address
            """, staffId, staffId);
    }

    public Map<String, Object> messages(UUID staffId, MessageFilter filter)
    {
        if (filter.direction() != null && !filter.direction().isBlank() && !DIRECTIONS.contains(filter.direction()))
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid direction");
        }
        if (filter.viewed() != null && !filter.viewed().isBlank() && !VIEWED_FILTERS.contains(filter.viewed()))
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid viewed filter");
        }
        if (filter.mailboxId() != null)
        {
            access.requireMailboxScope(staffId, filter.mailboxId());
        }

        StringBuilder where = new StringBuilder(
            " WHERE m.mailbox_id IN (SELECT mailbox_id FROM mail_effective_scopes WHERE staff_id = ?)");
        List<Object> args = new ArrayList<>();
        args.add(staffId);

        if (filter.mailboxId() != null)
        {
            where.append(" AND m.mailbox_id = ?");
            args.add(filter.mailboxId());
        }
        if (filter.direction() != null && !filter.direction().isBlank())
        {
            where.append(" AND m.direction = ?");
            args.add(filter.direction());
        }
        if ("viewed".equals(filter.viewed()))
        {
            where.append(" AND EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)");
        }
        else if ("not".equals(filter.viewed()))
        {
            where.append(" AND NOT EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)");
        }
        else if ("mine".equals(filter.viewed()))
        {
            where.append(" AND EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id AND v.staff_id = ?)");
            args.add(staffId);
        }
        else if ("notMine".equals(filter.viewed()))
        {
            where.append(" AND NOT EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id AND v.staff_id = ?)");
            args.add(staffId);
        }
        if (filter.q() != null && !filter.q().isBlank())
        {
            String like = "%" + escapeLike(filter.q().trim()) + "%";
            where.append(" AND (m.subject ILIKE ? ESCAPE '\\' OR m.sender ILIKE ? ESCAPE '\\'"
                + " OR m.recipients ILIKE ? ESCAPE '\\' OR m.cc ILIKE ? ESCAPE '\\')");
            args.add(like);
            args.add(like);
            args.add(like);
            args.add(like);
        }
        if (filter.from() != null)
        {
            where.append(" AND m.sent_at >= ?");
            args.add(Timestamp.from(filter.from().atStartOfDay().toInstant(ZoneOffset.UTC)));
        }
        if (filter.to() != null)
        {
            where.append(" AND m.sent_at < ?");
            args.add(Timestamp.from(filter.to().plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC)));
        }

        int size = Math.clamp(filter.size(), 1, 100);
        int page = Math.max(filter.page(), 0);

        Long total = db.queryForObject("SELECT count(*) FROM mail_messages m" + where, Long.class, args.toArray());

        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((long) page * size);
        List<Map<String, Object>> items = db.queryForList("""
            SELECT m.id, m.mailbox_id, mb.address AS mailbox_address, m.folder, m.direction,
                   m.sender, m.recipients, m.cc, m.subject, m.sent_at, m.synced_at, m.delivery_notice,
                   EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id) AS viewed_by_it,
                   (SELECT count(*) FROM mail_it_views v WHERE v.message_id = m.id) AS viewer_count
            FROM mail_messages m
            JOIN mail_mailboxes mb ON mb.id = m.mailbox_id
            """ + where + """
             ORDER BY m.sent_at DESC NULLS LAST, m.synced_at DESC, m.id
             LIMIT ? OFFSET ?
            """, pageArgs.toArray());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("page", page);
        out.put("size", size);
        out.put("total", total == null ? 0L : total);
        return out;
    }

    public Map<String, Object> message(UUID staffId, UUID messageId)
    {
        access.requireMessageScope(staffId, messageId);

        Map<String, Object> row = db.queryForMap("""
            SELECT m.id, m.mailbox_id, mb.address AS mailbox_address, m.folder, m.direction, m.message_id_header,
                   m.sender, m.recipients, m.cc, m.subject, m.sent_at, m.synced_at
            FROM mail_messages m
            JOIN mail_mailboxes mb ON mb.id = m.mailbox_id
            WHERE m.id = ?
            """, messageId);

        List<Map<String, Object>> viewers = db.queryForList("""
            SELECT u.username, v.first_viewed_at, v.last_viewed_at, v.view_count
            FROM mail_it_views v
            JOIN staff_users u ON u.id = v.staff_id
            WHERE v.message_id = ?
            ORDER BY v.first_viewed_at
            """, messageId);

        Map<String, Object> myView = db.queryForList("""
            SELECT first_viewed_at, last_viewed_at, view_count FROM mail_it_views
            WHERE message_id = ? AND staff_id = ?
            """, messageId, staffId).stream().findFirst().orElse(null);

        row.put("viewers", viewers);
        row.put("viewedByMe", myView != null);
        row.put("myView", myView);
        row.put("viewedByIt", !viewers.isEmpty());

        row.put("contentRetrieval", "ON_DEMAND_TEXT_ONLY");
        return row;
    }

    /** Records a local IT view. Never writes anything to the mailbox provider. */
    @Transactional
    public Map<String, Object> recordView(UUID staffId, String actor, UUID messageId)
    {
        access.requireMessageScope(staffId, messageId);
        db.update("""
            INSERT INTO mail_view_events (id, message_id, staff_id, actor, action, viewed_at)
            VALUES (?, ?, ?, ?, 'VIEWED', now())
            """, UUID.randomUUID(), messageId, staffId, actor);
        db.update("""
            INSERT INTO mail_it_views (message_id, staff_id, first_viewed_at, last_viewed_at, view_count)
            VALUES (?, ?, now(), now(), 1)
            ON CONFLICT (message_id, staff_id) DO UPDATE SET
                last_viewed_at = now(), view_count = mail_it_views.view_count + 1
            """, messageId, staffId);
        return message(staffId, messageId);
    }

    public List<Map<String, Object>> viewAudit(UUID staffId, int limit)
    {
        return db.queryForList("""
            SELECT e.actor, e.viewed_at, e.message_id, m.subject, m.direction, mb.address AS mailbox_address
            FROM mail_view_events e
            JOIN mail_messages m ON m.id = e.message_id
            JOIN mail_mailboxes mb ON mb.id = m.mailbox_id
            WHERE m.mailbox_id IN (SELECT mailbox_id FROM mail_effective_scopes WHERE staff_id = ?)
            ORDER BY e.viewed_at DESC
            LIMIT ?
            """, staffId, Math.clamp(limit, 1, 200));
    }

    @Transactional
    public Map<String, Object> createMailbox(UUID staffId, String actor, CreateMailbox input)
    {
        if (!cipher.configured())
        {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Mail encryption is not configured");
        }
        String address = input.address().trim().toLowerCase(Locale.ROOT);
        Long existing = db.queryForObject("SELECT count(*) FROM mail_mailboxes WHERE address = ?", Long.class, address);
        if (existing != null && existing > 0)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Mailbox is already registered");
        }

        UUID ownerId = input.ownerUsername() == null || input.ownerUsername().isBlank()
            ? null : resolveStaff(input.ownerUsername());
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO mail_mailboxes (id, address, display_name, inbound_folder, sent_folder,
                credential_ciphertext, enabled, created_by, owner_staff_id)
            VALUES (?, ?, ?, ?, ?, ?, true, ?, ?)
            """,
            id, address, input.displayName().trim(),
            folderOrDefault(input.inboundFolder(), "INBOX"),
            folderOrDefault(input.sentFolder(), "Sent Messages"),
            cipher.encrypt(input.authorizationCode()), actor, ownerId);
        db.update("INSERT INTO mail_mailbox_scopes (staff_id, mailbox_id, granted_by) VALUES (?, ?, ?)",
            staffId, id, actor);
        audit.log("CREATED", "MAIL_MAILBOX", id, "Registered for IT metadata monitoring");

        return mailboxes(staffId).stream()
            .filter(m -> id.equals(m.get("id")))
            .findFirst()
            .orElseThrow();
    }

    /**
     * Provider configuration check for onboarding and troubleshooting. Authenticates and lists folders only.
     * Changes no mailbox state and fetches no message content.
     */
    public Map<String, Object> testConnection(UUID staffId, String actor, UUID mailboxId)
    {
        access.requireMailboxScope(staffId, mailboxId);
        ImapMetadataReader.Endpoint endpoint;
        try
        {
            endpoint = sync.endpointFor(mailboxId);
        }
        catch (IllegalStateException e)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Mailbox is not connected");
        }
        ImapMetadataReader.ConnectionCheck check = reader.checkConnection(endpoint);
        audit.log("CONNECTION_TESTED", "MAIL_MAILBOX", mailboxId, check.ok() ? "OK" : check.code());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", check.ok());
        out.put("code", check.code());
        out.put("message", check.message());
        out.put("folders", check.folders());
        return out;
    }

    public Map<String, Object> syncMailbox(UUID staffId, UUID mailboxId)
    {
        access.requireMailboxScope(staffId, mailboxId);
        Long enabled = db.queryForObject(
            "SELECT count(*) FROM mail_mailboxes WHERE id = ? AND enabled = true", Long.class, mailboxId);
        if (enabled == null || enabled == 0)
        {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Mailbox monitoring is disabled");
        }
        rateLimiter.acquire("sync", staffId, syncPerMinute);

        SyncOutcome outcome = sync.sync(mailboxId);
        audit.log("SYNCED", "MAIL_MAILBOX", mailboxId, outcome.status() + ", new messages " + outcome.newMessages());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", outcome.status());
        out.put("newMessages", outcome.newMessages());
        out.put("error", outcome.error());
        return out;
    }

    private static String folderOrDefault(String value, String fallback)
    {
        return value == null || value.isBlank() ? fallback : value.trim();
    }

    static String escapeLike(String value)
    {
        return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }



    /** What the signed-in staff member can do here. Used by the UI to choose views; the API still enforces. */
    public Map<String, Object> accessSummary(UUID staffId)
    {
        Long owned = db.queryForObject(
            "SELECT count(*) FROM mail_mailboxes WHERE owner_staff_id = ?", Long.class, staffId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("canMonitor", access.canMonitor());
        out.put("canConfigure", access.canConfigure());
        out.put("canManageTeam", access.canManageTeam());
        out.put("ownedMailboxes", owned == null ? 0L : owned);
        return out;
    }



    /** Explicit IT team members plus enabled ADMIN-role accounts, which are IT team implicitly. */
    public List<Map<String, Object>> team()
    {
        return db.queryForList("""
            SELECT u.id AS staff_id, u.username, u.role, u.enabled,
                   t.granted_by, t.created_at, false AS implicit
            FROM mail_it_team t JOIN staff_users u ON u.id = t.staff_id
            UNION ALL
            SELECT u.id, u.username, u.role, u.enabled, 'ADMIN role', u.created_at, true
            FROM staff_users u
            WHERE u.role IN ('ADMIN','CEO','MD','IT') AND u.enabled
              AND NOT EXISTS (SELECT 1 FROM mail_it_team t WHERE t.staff_id = u.id)
            ORDER BY username
            """);
    }

    @Transactional
    public List<Map<String, Object>> addTeamMember(String actor, String username)
    {
        UUID staffId = resolveStaff(username);
        int added = db.update("""
            INSERT INTO mail_it_team (staff_id, granted_by) VALUES (?, ?)
            ON CONFLICT (staff_id) DO NOTHING
            """, staffId, actor);
        if (added > 0)
        {
            audit.log("CREATED", "MAIL_IT_TEAM", staffId, "Added to IT mail monitoring team");
        }
        return team();
    }

    @Transactional
    public List<Map<String, Object>> removeTeamMember(String actor, UUID staffId)
    {
        int removed = db.update("DELETE FROM mail_it_team WHERE staff_id = ?", staffId);
        if (removed == 0)
        {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Not an IT team member");
        }
        audit.log("DELETED", "MAIL_IT_TEAM", staffId, "Removed from IT mail monitoring team by " + actor);
        return team();
    }

    /** Links a mailbox to the staff member who owns it, or unlinks it when username is blank. */
    @Transactional
    public Map<String, Object> setOwner(UUID staffId, UUID mailboxId, String ownerUsername)
    {
        access.requireMailboxScope(staffId, mailboxId);
        UUID ownerId = ownerUsername == null || ownerUsername.isBlank() ? null : resolveStaff(ownerUsername);
        db.update("UPDATE mail_mailboxes SET owner_staff_id = ? WHERE id = ?", ownerId, mailboxId);
        audit.log("UPDATED", "MAIL_MAILBOX", mailboxId,
            ownerId == null ? "Owner removed" : "Owner set to " + ownerUsername.trim());
        return mailboxes(staffId).stream()
            .filter(m -> mailboxId.equals(m.get("id")))
            .findFirst()
            .orElseThrow();
    }

    private UUID resolveStaff(String username)
    {
        List<UUID> ids = db.queryForList(
            "SELECT id FROM staff_users WHERE lower(username) = lower(?) AND enabled = true",
            UUID.class, username.trim());
        if (ids.size() != 1)
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown or disabled staff account");
        }
        return ids.getFirst();
    }



    /** The caller's own mailboxes with IT check counts. Owners never see other mailboxes. */
    public List<Map<String, Object>> ownedMailboxes(UUID staffId)
    {
        return db.queryForList("""
            SELECT mb.id, mb.address, mb.display_name, mb.last_success_at, mb.last_sync_status,
                   count(m.id) AS message_count,
                   count(m.id) FILTER (WHERE m.direction = 'OUTBOUND') AS sent_count,
                   count(m.id) FILTER (WHERE m.direction = 'INBOUND') AS received_count,
                   count(m.id) FILTER (WHERE EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)) AS checked_count,
                   count(m.id) FILTER (WHERE NOT EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)) AS unchecked_count
            FROM mail_mailboxes mb
            LEFT JOIN mail_messages m ON m.mailbox_id = mb.id
            WHERE mb.owner_staff_id = ?
            GROUP BY mb.id
            ORDER BY mb.address
            """, staffId);
    }

    /**
     * The caller's own messages and whether IT has checked each one. Shows when it was first checked,
     * not which IT member checked it. Reading this never records an IT view.
     */
    public Map<String, Object> ownedMessages(UUID staffId, OwnerFilter filter)
    {
        if (filter.direction() != null && !filter.direction().isBlank() && !DIRECTIONS.contains(filter.direction()))
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid direction");
        }
        if (filter.checked() != null && !filter.checked().isBlank() && !Set.of("yes", "no").contains(filter.checked()))
        {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid checked filter");
        }

        StringBuilder where = new StringBuilder(" WHERE mb.owner_staff_id = ?");
        List<Object> args = new ArrayList<>();
        args.add(staffId);
        if (filter.mailboxId() != null)
        {
            where.append(" AND m.mailbox_id = ?");
            args.add(filter.mailboxId());
        }
        if (filter.direction() != null && !filter.direction().isBlank())
        {
            where.append(" AND m.direction = ?");
            args.add(filter.direction());
        }
        if ("yes".equals(filter.checked()))
        {
            where.append(" AND EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)");
        }
        else if ("no".equals(filter.checked()))
        {
            where.append(" AND NOT EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id)");
        }
        if (filter.q() != null && !filter.q().isBlank())
        {
            String like = "%" + escapeLike(filter.q().trim()) + "%";
            where.append(" AND (m.subject ILIKE ? ESCAPE '\\' OR m.sender ILIKE ? ESCAPE '\\'"
                + " OR m.recipients ILIKE ? ESCAPE '\\')");
            args.add(like);
            args.add(like);
            args.add(like);
        }

        int size = Math.clamp(filter.size(), 1, 100);
        int page = Math.max(filter.page(), 0);
        String from = " FROM mail_messages m JOIN mail_mailboxes mb ON mb.id = m.mailbox_id";
        Long total = db.queryForObject("SELECT count(*)" + from + where, Long.class, args.toArray());

        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        pageArgs.add((long) page * size);
        List<Map<String, Object>> items = db.queryForList("""
            SELECT m.id, m.mailbox_id, mb.address AS mailbox_address, m.direction,
                   m.sender, m.recipients, m.subject, m.sent_at,
                   EXISTS (SELECT 1 FROM mail_it_views v WHERE v.message_id = m.id) AS checked_by_it,
                   (SELECT min(v.first_viewed_at) FROM mail_it_views v WHERE v.message_id = m.id) AS first_checked_at
            """ + from + where + """
             ORDER BY m.sent_at DESC NULLS LAST, m.synced_at DESC, m.id
             LIMIT ? OFFSET ?
            """, pageArgs.toArray());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("page", page);
        out.put("size", size);
        out.put("total", total == null ? 0L : total);
        return out;
    }
}
