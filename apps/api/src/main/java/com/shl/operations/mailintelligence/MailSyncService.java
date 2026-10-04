package com.shl.operations.mailintelligence;

import com.shl.operations.mailintelligence.ImapMetadataReader.Batch;
import com.shl.operations.mailintelligence.ImapMetadataReader.Endpoint;
import com.shl.operations.mailintelligence.ImapMetadataReader.Header;
import jakarta.mail.MessagingException;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Metadata sync for approved mailboxes. Read-only at the provider (see ImapMetadataReader).
 * Idempotent: re-running adds only messages not seen before, keyed by mailbox, folder, UIDVALIDITY and UID.
 */
@Service
public class MailSyncService
{
    public record SyncOutcome(String status, int newMessages, String error)
    {
    }

    static final int BATCH_LIMIT = 500;

    private final JdbcTemplate db;
    private final ImapMetadataReader reader;
    private final MailCredentialCipher cipher;
    private final TransactionTemplate tx;
    private final ConcurrentHashMap<UUID, Object> locks = new ConcurrentHashMap<>();

    public MailSyncService(JdbcTemplate db, ImapMetadataReader reader, MailCredentialCipher cipher,
        PlatformTransactionManager transactions)
    {
        this.db = db;
        this.reader = reader;
        this.cipher = cipher;
        this.tx = new TransactionTemplate(transactions);
    }

    /** Serialises syncs per mailbox so overlapping requests cannot race on the same cursor. */
    public SyncOutcome sync(UUID mailboxId)
    {
        Object lock = locks.computeIfAbsent(mailboxId, id -> new Object());
        synchronized (lock)
        {
            return doSync(mailboxId);
        }
    }

    private SyncOutcome doSync(UUID mailboxId)
    {
        Map<String, Object> mailbox = db.queryForMap("""
            SELECT address, imap_host, imap_port, imap_ssl, inbound_folder, sent_folder, credential_ciphertext
            FROM mail_mailboxes WHERE id = ? AND enabled = true
            """, mailboxId);

        db.update("UPDATE mail_mailboxes SET last_attempt_at = now() WHERE id = ?", mailboxId);

        String password = null;
        int inserted = 0;
        try
        {
            String ciphertext = (String) mailbox.get("credential_ciphertext");
            if (ciphertext == null)
            {
                throw new IllegalStateException("No mailbox authorization code is configured");
            }
            password = cipher.decrypt(ciphertext);
            Endpoint endpoint = new Endpoint(
                (String) mailbox.get("imap_host"),
                ((Number) mailbox.get("imap_port")).intValue(),
                Boolean.TRUE.equals(mailbox.get("imap_ssl")),
                (String) mailbox.get("address"),
                password);

            inserted += syncFolder(mailboxId, endpoint, (String) mailbox.get("inbound_folder"), "INBOUND");
            inserted += syncFolder(mailboxId, endpoint, (String) mailbox.get("sent_folder"), "OUTBOUND");

            db.update("""
                UPDATE mail_mailboxes SET last_success_at = now(), last_sync_status = 'OK', last_sync_error = NULL
                WHERE id = ?
                """, mailboxId);
            return new SyncOutcome("OK", inserted, null);
        }
        catch (Exception e)
        {
            String safe = ImapMetadataReader.describe(e, password);
            db.update("UPDATE mail_mailboxes SET last_sync_status = 'FAILED', last_sync_error = ? WHERE id = ?",
                safe, mailboxId);
            return new SyncOutcome("FAILED", inserted, safe);
        }
    }

    /** Connection details for one mailbox, decrypting its authorization code. Never logged or returned. */
    Endpoint endpointFor(UUID mailboxId)
    {
        Map<String, Object> mailbox = db.queryForMap(
            "SELECT address, imap_host, imap_port, imap_ssl, credential_ciphertext FROM mail_mailboxes WHERE id = ?",
            mailboxId);
        String ciphertext = (String) mailbox.get("credential_ciphertext");
        if (ciphertext == null)
        {
            throw new IllegalStateException("No mailbox authorization code is configured");
        }
        return new Endpoint(
            (String) mailbox.get("imap_host"),
            ((Number) mailbox.get("imap_port")).intValue(),
            Boolean.TRUE.equals(mailbox.get("imap_ssl")),
            (String) mailbox.get("address"),
            cipher.decrypt(ciphertext));
    }

    private int syncFolder(UUID mailboxId, Endpoint endpoint, String folder, String direction)
        throws MessagingException
    {
        List<Map<String, Object>> state = db.queryForList(
            "SELECT uid_validity, last_uid FROM mail_folder_sync_state WHERE mailbox_id = ? AND folder = ?",
            mailboxId, folder);
        long knownValidity = state.isEmpty() ? -1L : ((Number) state.getFirst().get("uid_validity")).longValue();
        long lastUid = state.isEmpty() ? 0L : ((Number) state.getFirst().get("last_uid")).longValue();


        Batch batch = reader.fetch(endpoint, folder, knownValidity, lastUid, BATCH_LIMIT);

        return tx.execute(status ->
        {
            int inserted = 0;
            long maxUid = batch.uidValidityChanged() ? 0L : lastUid;
            for (Header header : batch.headers())
            {
                inserted += db.update("""
                    INSERT INTO mail_messages (id, mailbox_id, folder, direction, uid_validity, uid,
                        message_id_header, sender, recipients, cc, subject, sent_at, delivery_notice)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (mailbox_id, folder, uid_validity, uid) DO NOTHING
                    """,
                    UUID.randomUUID(), mailboxId, folder, direction, batch.uidValidity(), header.uid(),
                    truncate(header.messageId(), 400), truncate(header.sender(), 400),
                    header.recipients(), header.cc(), truncate(header.subject(), 998),
                    header.sentAt() == null ? null : Timestamp.from(header.sentAt()),
                    header.deliveryNotice());
                maxUid = Math.max(maxUid, header.uid());
            }
            db.update("""
                INSERT INTO mail_folder_sync_state (mailbox_id, folder, uid_validity, last_uid, synced_at)
                VALUES (?, ?, ?, ?, now())
                ON CONFLICT (mailbox_id, folder) DO UPDATE SET
                    uid_validity = EXCLUDED.uid_validity, last_uid = EXCLUDED.last_uid, synced_at = EXCLUDED.synced_at
                """, mailboxId, folder, batch.uidValidity(), maxUid);
            return inserted;
        });
    }

    /** Error text for the UI. The password is removed and the message is length-limited. */
    static String safeError(Exception e, String secret)
    {
        String message = e.getMessage() == null ? "" : e.getMessage();
        if (secret != null && !secret.isEmpty())
        {
            message = message.replace(secret, "[redacted]");
        }
        String text = e.getClass().getSimpleName() + (message.isBlank() ? "" : ": " + message);
        return truncate(text, 300);
    }

    static String truncate(String value, int max)
    {
        if (value == null || value.length() <= max)
        {
            return value;
        }
        return value.substring(0, max);
    }
}
