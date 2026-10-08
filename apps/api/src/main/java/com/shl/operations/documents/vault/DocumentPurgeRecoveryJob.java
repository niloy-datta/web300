package com.shl.operations.documents.vault;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Resumes Document Vault purges interrupted by a crash or left in PURGE_FAILED. Enables scheduling
 * itself because the only other {@code @EnableScheduling} (mail sync) is off by default. Switch off
 * with {@code shl.vault.purge-recovery.enabled=false}.
 */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "shl.vault.purge-recovery.enabled", havingValue = "true", matchIfMissing = true)
public class DocumentPurgeRecoveryJob
{

    private static final Logger log = LoggerFactory.getLogger(DocumentPurgeRecoveryJob.class);

    private final DocumentVaultService vault;

    public DocumentPurgeRecoveryJob(DocumentVaultService vault)
    {
        this.vault = vault;
    }

    @Scheduled(
        initialDelayString = "${shl.vault.purge-recovery.initial-delay-ms:300000}",
        fixedDelayString = "${shl.vault.purge-recovery.interval-ms:900000}"
    )
    public void resumeInterruptedPurges()
    {
        int completed = vault.recoverInterruptedPurges();
        if (completed > 0)
        {
            log.info("Document Vault purge recovery completed {} interrupted purge(s)", completed);
        }
    }
}
