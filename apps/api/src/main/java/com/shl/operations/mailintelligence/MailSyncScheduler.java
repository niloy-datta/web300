package com.shl.operations.mailintelligence;

import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Background metadata sync. Off unless MAIL_SYNC_ENABLED=true, so a fresh deployment never contacts a
 * mail provider on its own. Each mailbox is synced independently; one failure does not stop the others.
 */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "mail.sync.enabled", havingValue = "true")
public class MailSyncScheduler
{
    private static final Logger log = LoggerFactory.getLogger(MailSyncScheduler.class);

    private final JdbcTemplate db;
    private final MailSyncService sync;

    public MailSyncScheduler(JdbcTemplate db, MailSyncService sync)
    {
        this.db = db;
        this.sync = sync;
    }

    @Scheduled(
        fixedDelayString = "${mail.sync.interval-ms:900000}",
        initialDelayString = "${mail.sync.initial-delay-ms:120000}")
    public void syncEnabledMailboxes()
    {
        List<UUID> mailboxes = db.queryForList(
            "SELECT id FROM mail_mailboxes WHERE enabled = true ORDER BY address", UUID.class);
        for (UUID mailboxId : mailboxes)
        {
            try
            {
                MailSyncService.SyncOutcome outcome = sync.sync(mailboxId);
                log.info("mail sync mailbox={} status={} new={}", mailboxId, outcome.status(), outcome.newMessages());
            }
            catch (RuntimeException e)
            {
                log.warn("mail sync aborted mailbox={} type={}", mailboxId, e.getClass().getSimpleName());
            }
        }
    }
}
