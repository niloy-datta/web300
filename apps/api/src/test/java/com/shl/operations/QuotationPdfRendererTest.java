package com.shl.operations;

import com.shl.operations.documents.commercial.DocumentIssuerProfile;
import com.shl.operations.documents.commercial.QuotationDocumentData;
import com.shl.operations.documents.commercial.QuotationLineData;
import com.shl.operations.documents.commercial.QuotationPdfRenderer;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class QuotationPdfRendererTest
{
    private QuotationPdfRenderer renderer;

    @BeforeEach
    void setUp()
    {
        renderer = new QuotationPdfRenderer();
    }

    @Test
    void testRenderApprovedQuotationPdf() throws IOException
    {
        UUID quoteId = UUID.randomUUID();
        UUID rfqId = UUID.randomUUID();

        List<QuotationLineData> items = List.of(
            new QuotationLineData(
                1,
                "Heavy-Duty Industrial Ball Bearings 6205-2RS",
                "Chrome steel GCr15, ABEC-3 precision, rubber sealed",
                new BigDecimal("1000.000"),
                "PCS",
                new BigDecimal("4.5000"),
                new BigDecimal("4500.00")
            ),
            new QuotationLineData(
                2,
                "High-Torque Synchronous Timing Belts HTD-8M",
                "Length 1200mm, width 30mm, neoprene fiberglass cord",
                new BigDecimal("250.000"),
                "PCS",
                new BigDecimal("12.8000"),
                new BigDecimal("3200.00")
            )
        );

        QuotationDocumentData data = new QuotationDocumentData(
            quoteId,
            "SHL-QT-RFQ-2026-0089-V1",
            1,
            "APPROVED",
            rfqId,
            "RFQ-2026-0089",
            "Industrial Mechanical Drive Components",
            LocalDate.of(2026, 11, 8),
            LocalDate.of(2026, 12, 8),
            "USD",
            "Global Logistics & Engineering Corp.",
            "procurement@gle-corp.example",
            "United States",
            "analyst_bd",
            "manager_bob",
            new BigDecimal("7700.00"),
            items,
            false,
            null,
            "QUOTATION",
            "Standard terms and conditions apply.",
            DocumentIssuerProfile.defaultProfile()
        );

        byte[] pdfBytes = renderer.render(data);

        assertThat(pdfBytes).isNotNull();
        assertThat(pdfBytes.length).isGreaterThan(1000);


        assertThat(pdfBytes[0]).isEqualTo((byte) '%');
        assertThat(pdfBytes[1]).isEqualTo((byte) 'P');
        assertThat(pdfBytes[2]).isEqualTo((byte) 'D');
        assertThat(pdfBytes[3]).isEqualTo((byte) 'F');
        assertThat(pdfBytes[4]).isEqualTo((byte) '-');


        try (PDDocument doc = Loader.loadPDF(pdfBytes))
        {
            assertThat(doc.getNumberOfPages()).isEqualTo(1);

            PDFTextStripper stripper = new PDFTextStripper();
            String text = stripper.getText(doc);

            assertThat(text).contains("SHL International Trading Co., Ltd.");
            assertThat(text).contains("QUOTATION");
            assertThat(text).contains("SHL-QT-RFQ-2026-0089-V1");
            assertThat(text).contains("Global Logistics & Engineering Corp.");
            assertThat(text).contains("Heavy-Duty Industrial Ball Bearings");
            assertThat(text).contains("4,500.00");
            assertThat(text).contains("3,200.00");
            assertThat(text).contains("7,700.00 USD");
            assertThat(text).contains("Page 1 of 1");


            assertThat(text).doesNotContain("supplier_id");
            assertThat(text).doesNotContain("Internal cost");
            assertThat(text).doesNotContain("Gross contribution");
            assertThat(text).doesNotContain("Commission");
        }
    }

    @Test
    void testRenderDraftWithWatermark() throws IOException
    {
        UUID quoteId = UUID.randomUUID();
        UUID rfqId = UUID.randomUUID();

        List<QuotationLineData> items = List.of(
            new QuotationLineData(
                1,
                "Sample Electronic Component Kit",
                "Evaluation samples",
                new BigDecimal("10.000"),
                "SETS",
                new BigDecimal("50.0000"),
                new BigDecimal("500.00")
            )
        );

        QuotationDocumentData data = new QuotationDocumentData(
            quoteId,
            "SHL-QT-RFQ-SAMPLE-V1",
            1,
            "DRAFT",
            rfqId,
            "RFQ-SAMPLE",
            "Evaluation inquiry",
            LocalDate.of(2026, 11, 8),
            LocalDate.of(2026, 11, 30),
            "EUR",
            "Nordic Automation AS",
            "contact@nordic.example",
            "Norway",
            "analyst_bd",
            null,
            new BigDecimal("500.00"),
            items,
            true,
            "DRAFT / INTERNAL PREVIEW",
            "QUOTATION",
            "Draft preview only.",
            DocumentIssuerProfile.defaultProfile()
        );

        byte[] pdfBytes = renderer.render(data);
        assertThat(pdfBytes).isNotNull();

        try (PDDocument doc = Loader.loadPDF(pdfBytes))
        {
            PDFTextStripper stripper = new PDFTextStripper();
            String text = stripper.getText(doc);
            assertThat(text).contains("DRAFT / INTERNAL PREVIEW");
            assertThat(text).contains("Nordic Automation AS");
            assertThat(text).contains("500.00 EUR");
        }
    }

    @Test
    void testRenderMultiPageQuotation() throws IOException
    {
        UUID quoteId = UUID.randomUUID();
        UUID rfqId = UUID.randomUUID();

        List<QuotationLineData> items = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        for (int i = 1; i <= 35; i++)
        {
            BigDecimal price = new BigDecimal("100.00");
            items.add(new QuotationLineData(
                i,
                "Commercial Equipment Spare Part #" + i,
                "Specification and inspection batch code " + (1000 + i),
                new BigDecimal("5.000"),
                "PCS",
                price,
                new BigDecimal("500.00")
            ));
            total = total.add(new BigDecimal("500.00"));
        }

        QuotationDocumentData data = new QuotationDocumentData(
            quoteId,
            "SHL-QT-LARGE-V1",
            1,
            "APPROVED",
            rfqId,
            "RFQ-LARGE",
            "Large Volume Procurement",
            LocalDate.of(2026, 11, 8),
            LocalDate.of(2026, 12, 8),
            "USD",
            "Mega Corp Industries",
            "buying@megacorp.example",
            "Singapore",
            "analyst_bd",
            "manager_bob",
            total,
            items,
            false,
            null,
            "QUOTATION",
            "Standard terms apply.",
            DocumentIssuerProfile.defaultProfile()
        );

        byte[] pdfBytes = renderer.render(data);

        try (PDDocument doc = Loader.loadPDF(pdfBytes))
        {
            assertThat(doc.getNumberOfPages()).isGreaterThanOrEqualTo(2);
            PDFTextStripper stripper = new PDFTextStripper();
            String text = stripper.getText(doc);
            assertThat(text).contains("Page 1 of 2");
            assertThat(text).contains("Page 2 of 2");
            assertThat(text).contains("Commercial Equipment Spare Part #35");
        }
    }
}
