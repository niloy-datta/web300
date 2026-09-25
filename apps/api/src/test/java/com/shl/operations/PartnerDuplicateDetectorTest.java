package com.shl.operations;

import com.shl.operations.partnerintelligence.PartnerDuplicateDetector;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

public class PartnerDuplicateDetectorTest
{
    private final PartnerDuplicateDetector detector = new PartnerDuplicateDetector();

    @Test
    public void detectsExactNormalizedMatchInSameCountry()
    {
        UUID existingId = UUID.randomUUID();
        PartnerDuplicateDetector.ExistingPartnerSummary existing = new PartnerDuplicateDetector.ExistingPartnerSummary(
            existingId, "Shenzhen Pacific Logistics Ltd", "shenzhen pacific", "CN", "ops@pacific.cn", "+86 755 123456"
        );

        Optional<PartnerDuplicateDetector.DuplicateMatch> match = detector.evaluateCandidate(
            "Shenzhen Pacific Freight Co., Ltd.", "shenzhen pacific", "CN", "info@pacific.cn", "+86 755 999999",
            List.of(existing)
        );

        assertTrue(match.isPresent());
        assertEquals(existingId, match.get().candidatePartnerId());
        assertTrue(match.get().similarityScore() >= 95.0);
        assertTrue(match.get().matchReasons().stream().anyMatch(r -> r.contains("Exact normalized")));
    }

    @Test
    public void detectsSharedEmailDomainAndHighNameSimilarity()
    {
        UUID existingId = UUID.randomUUID();
        PartnerDuplicateDetector.ExistingPartnerSummary existing = new PartnerDuplicateDetector.ExistingPartnerSummary(
            existingId, "Apex Global Logistics Inc", "apex global", "US", "contact@apexlogistics.com", "+1 312 555 0100"
        );

        Optional<PartnerDuplicateDetector.DuplicateMatch> match = detector.evaluateCandidate(
            "Apex Global Freight Corp", "apex global freight", "US", "dispatch@apexlogistics.com", "+1 312 555 9999",
            List.of(existing)
        );

        assertTrue(match.isPresent());
        assertTrue(match.get().similarityScore() >= 75.0);
        assertTrue(match.get().matchReasons().stream().anyMatch(r -> r.contains("Shared corporate email domain")));
    }

    @Test
    public void returnsEmptyForCompletelyDistinctCompanies()
    {
        UUID existingId = UUID.randomUUID();
        PartnerDuplicateDetector.ExistingPartnerSummary existing = new PartnerDuplicateDetector.ExistingPartnerSummary(
            existingId, "Sinotrans Marine", "sinotrans marine", "CN", "booking@sinotrans.com", "+86 10 11112222"
        );

        Optional<PartnerDuplicateDetector.DuplicateMatch> match = detector.evaluateCandidate(
            "Hanseatic Forwarding GmbH", "hanseatic forwarding", "DE", "info@hanseatic.de", "+49 40 33334444",
            List.of(existing)
        );

        assertFalse(match.isPresent());
    }
}
