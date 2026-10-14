package com.shl.operations.partnerintelligence;

import java.util.*;

/**
 * Intelligent duplicate detector for logistics partner companies and contacts.
 */
public class PartnerDuplicateDetector
{
    public record DuplicateMatch(
        UUID candidatePartnerId,
        String candidateName,
        double similarityScore,
        List<String> matchReasons
    )
    {
    }

    public record ExistingPartnerSummary(
        UUID id,
        String companyName,
        String normalizedName,
        String countryCode,
        String primaryEmail,
        String primaryPhone
    )
    {
    }

    public Optional<DuplicateMatch> evaluateCandidate(
        String targetName,
        String targetNormalized,
        String targetCountry,
        String targetEmail,
        String targetPhone,
        List<ExistingPartnerSummary> existingPartners
    )
    {
        if (existingPartners == null || existingPartners.isEmpty())
        {
            return Optional.empty();
        }

        DuplicateMatch bestMatch = null;
        double highestScore = 0.0;

        for (ExistingPartnerSummary existing : existingPartners)
        {
            List<String> reasons = new ArrayList<>();
            double score = calculateSimilarity(
                targetNormalized, targetCountry, targetEmail, targetPhone,
                existing.normalizedName(), existing.countryCode(), existing.primaryEmail(), existing.primaryPhone(),
                reasons
            );

            if (score >= 70.0 && score > highestScore)
            {
                highestScore = score;
                bestMatch = new DuplicateMatch(existing.id(), existing.companyName(), Math.round(score * 100.0) / 100.0, reasons);
            }
        }

        return Optional.ofNullable(bestMatch);
    }

    private double calculateSimilarity(
        String norm1, String country1, String email1, String phone1,
        String norm2, String country2, String email2, String phone2,
        List<String> reasons
    )
    {
        double score = 0.0;
        boolean sameCountry = country1 != null && country2 != null && country1.equalsIgnoreCase(country2);


        if (norm1 != null && norm2 != null && !norm1.isEmpty() && norm1.equalsIgnoreCase(norm2))
        {
            score = sameCountry ? 96.0 : 88.0;
            reasons.add(sameCountry ? "Exact normalized company name match in same country" : "Exact normalized company name match in different country");
        }
        else
        {

            double jw = jaroWinkler(norm1, norm2);
            if (jw >= 0.85)
            {
                score = sameCountry ? (jw * 95.0) : (jw * 85.0);
                reasons.add(String.format("High name similarity (%.0f%%) via Jaro-Winkler", jw * 100));
            }
        }


        if (email1 != null && email2 != null && !email1.isEmpty() && !email2.isEmpty())
        {
            if (email1.equalsIgnoreCase(email2))
            {
                score = Math.max(score, 90.0);
                reasons.add("Identical contact email: " + email1);
            }
            else
            {
                String domain1 = extractDomain(email1);
                String domain2 = extractDomain(email2);
                if (domain1 != null && domain1.equals(domain2) && !isGenericDomain(domain1))
                {
                    score = Math.max(score, 78.0);
                    reasons.add("Shared corporate email domain: @" + domain1);
                }
            }
        }


        if (phone1 != null && phone2 != null && !phone1.isEmpty() && phone1.equals(phone2))
        {
            score = Math.max(score, 80.0);
            reasons.add("Shared direct telephone number: " + phone1);
        }

        return score;
    }

    private String extractDomain(String email)
    {
        int at = email.indexOf('@');
        return at > 0 ? email.substring(at + 1).toLowerCase(Locale.ROOT) : null;
    }

    private boolean isGenericDomain(String domain)
    {
        return Set.of("gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "qq.com", "163.com", "126.com", "sina.com").contains(domain);
    }

    /**
     * Standard Jaro-Winkler distance metric.
     */
    public static double jaroWinkler(String s1, String s2)
    {
        if (s1 == null || s2 == null) return 0.0;
        if (s1.equals(s2)) return 1.0;
        if (s1.isEmpty() || s2.isEmpty()) return 0.0;

        int matchDistance = Math.max(s1.length(), s2.length()) / 2 - 1;
        boolean[] s1Matches = new boolean[s1.length()];
        boolean[] s2Matches = new boolean[s2.length()];

        int matches = 0;
        for (int i = 0; i < s1.length(); i++)
        {
            int start = Math.max(0, i - matchDistance);
            int end = Math.min(i + matchDistance + 1, s2.length());

            for (int j = start; j < end; j++)
            {
                if (s2Matches[j]) continue;
                if (s1.charAt(i) != s2.charAt(j)) continue;
                s1Matches[i] = true;
                s2Matches[j] = true;
                matches++;
                break;
            }
        }

        if (matches == 0) return 0.0;

        double t = 0;
        int k = 0;
        for (int i = 0; i < s1.length(); i++)
        {
            if (!s1Matches[i]) continue;
            while (!s2Matches[k]) k++;
            if (s1.charAt(i) != s2.charAt(k)) t++;
            k++;
        }
        t /= 2;

        double m = matches;
        double jaro = ((m / s1.length()) + (m / s2.length()) + ((m - t) / m)) / 3.0;


        int prefix = 0;
        for (int i = 0; i < Math.min(4, Math.min(s1.length(), s2.length())); i++)
        {
            if (s1.charAt(i) == s2.charAt(i)) prefix++;
            else break;
        }

        return jaro + (prefix * 0.1 * (1.0 - jaro));
    }
}
