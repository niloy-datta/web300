package com.shl.operations;

import com.shl.operations.partnerintelligence.PartnerNormalizationService;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

public class PartnerNormalizationTest
{
    private final PartnerNormalizationService normalizer = new PartnerNormalizationService();

    @Test
    public void normalizesCountryAliasesAndInfersRegion()
    {
        PartnerNormalizationService.NormalizedCountry c1 = normalizer.normalizeCountry("PRC", null, "Asia Partners");
        assertEquals("CN", c1.code());
        assertEquals("China", c1.name());
        assertEquals("Asia", c1.region());

        PartnerNormalizationService.NormalizedCountry c2 = normalizer.normalizeCountry("Deutschland", null, "Europe");
        assertEquals("DE", c2.code());
        assertEquals("Germany", c2.name());
        assertEquals("Europe", c2.region());

        PartnerNormalizationService.NormalizedCountry c3 = normalizer.normalizeCountry("U.S.A.", null, "USA Directory");
        assertEquals("US", c3.code());
        assertEquals("United States", c3.name());
        assertEquals("North America", c3.region());

        PartnerNormalizationService.NormalizedCountry c4 = normalizer.normalizeCountry("Brasil", null, "Latin America");
        assertEquals("BR", c4.code());
        assertEquals("Brazil", c4.name());
        assertEquals("Latin America", c4.region());


        PartnerNormalizationService.NormalizedCountry c5 = normalizer.normalizeCountry(null, "Shanghai", null);
        assertEquals("CN", c5.code());
        assertEquals("China", c5.name());
    }

    @Test
    public void normalizesCompanyNamesForMatching()
    {
        String n1 = normalizer.normalizeCompanyName("Shenzhen Sea Star Logistics Co., Ltd.");
        String n2 = normalizer.normalizeCompanyName("Shenzhen Sea Star Freight Forwarding LLC");
        assertEquals(n1, n2);
        assertTrue(n1.contains("shenzhen sea star"));

        String n3 = normalizer.normalizeCompanyName("Hanseatic Transport GmbH & Co. KG");
        assertTrue(n3.contains("hanseatic"));
    }

    @Test
    public void extractsAndSplitsMultiEmails()
    {
        String compound = "john.smith@sinotrans.com; support@sinotrans.com / sales@sinotrans.com, none@none.com";
        List<String> emails = normalizer.extractEmails(compound);

        assertEquals(3, emails.size());
        assertTrue(emails.contains("john.smith@sinotrans.com"));
        assertTrue(emails.contains("support@sinotrans.com"));
        assertTrue(emails.contains("sales@sinotrans.com"));
        assertFalse(emails.contains("none@none.com"));
    }

    @Test
    public void cleansPhoneNumbersPreservingExtensions()
    {
        String p1 = normalizer.cleanPhone("+86 (0755) 8234-5678 ext. 102");
        assertEquals("+86 (0755) 8234-5678 ext. 102", p1);

        String p2 = normalizer.cleanPhone("Tel: +1-800-555-0199");
        assertEquals("+1-800-555-0199", p2);

        String p3 = normalizer.cleanPhone("N/A");
        assertNull(p3);
    }

    @Test
    public void detectsPlaceholdersReliably()
    {
        assertTrue(normalizer.isPlaceholder("N/A"));
        assertTrue(normalizer.isPlaceholder("TBA"));
        assertTrue(normalizer.isPlaceholder("Unknown"));
        assertTrue(normalizer.isPlaceholder(" - "));
        assertTrue(normalizer.isPlaceholder(null));
        assertTrue(normalizer.isPlaceholder(""));

        assertFalse(normalizer.isPlaceholder("Apex Shipping"));
        assertFalse(normalizer.isPlaceholder("john@apex.com"));
    }
}
