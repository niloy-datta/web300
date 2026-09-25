package com.shl.operations.partnerintelligence;

import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class JsonTextTest
{
    @Test
    void escapesCharactersThatPreviouslyBrokeTheJsonbCast()
    {
        Map<String, String> unmapped = new LinkedHashMap<>();
        unmapped.put("Address", "Unit 5\\B\nWarehouse Rd\t\"North\"");
        unmapped.put("Note", "bell\u0007end");

        assertThat(JsonText.object(unmapped)).isEqualTo(
            "{\"Address\":\"Unit 5\\\\B\\nWarehouse Rd\\t\\\"North\\\"\",\"Note\":\"bell\\u0007end\"}");
    }

    @Test
    void trailingBackslashCannotEscapeTheClosingQuote()
    {

        assertThat(JsonText.array(List.of("C:\\", "x"))).isEqualTo("[\"C:\\\\\",\"x\"]");
    }

    @Test
    void dropsNulCharactersThatPostgresJsonbRejectsAndHandlesNulls()
    {
        assertThat(JsonText.array(List.of("a\u0000b"))).isEqualTo("[\"ab\"]");
        Map<String, String> withNull = new LinkedHashMap<>();
        withNull.put("Empty", null);
        assertThat(JsonText.object(withNull)).isEqualTo("{\"Empty\":\"\"}");
        assertThat(JsonText.array(null)).isEqualTo("[]");
        assertThat(JsonText.object(Map.of())).isEqualTo("{}");
    }

    @Test
    void keepsInternationalTextIntact()
    {
        assertThat(JsonText.array(List.of("上海物流 — São Paulo"))).isEqualTo("[\"上海物流 — São Paulo\"]");
    }

    @Test
    void partnerReferenceFitsColumnAndDoesNotCollideWithinABatch()
    {
        Set<String> refs = new HashSet<>();
        for (int i = 0; i < 10_000; i++)
        {
            String ref = PartnerImportService.partnerReference(UUID.randomUUID());
            assertThat(ref).matches("LP-[0-9A-F]{16}").hasSizeLessThanOrEqualTo(32);
            refs.add(ref);
        }
        assertThat(refs).hasSize(10_000);
    }
}
