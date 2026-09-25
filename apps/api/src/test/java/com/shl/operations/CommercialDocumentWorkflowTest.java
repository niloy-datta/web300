package com.shl.operations;

import com.shl.operations.accesscontrol.AccessAuditService;
import com.shl.operations.accesscontrol.AccessPolicy;
import com.shl.operations.documents.commercial.CommercialDocumentService;
import com.shl.operations.documents.commercial.QuotationDocumentMapper;
import com.shl.operations.documents.commercial.QuotationDocumentRepository;
import com.shl.operations.documents.commercial.QuotationPdfRenderer;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CommercialDocumentWorkflowTest
{
    private QuotationDocumentRepository repository;
    private QuotationDocumentMapper mapper;
    private QuotationPdfRenderer renderer;
    private AccessPolicy accessPolicy;
    private AccessAuditService accessAuditService;
    private CommercialDocumentService documentService;

    @BeforeEach
    void setUp()
    {
        repository = Mockito.mock(QuotationDocumentRepository.class);
        mapper = new QuotationDocumentMapper();
        renderer = new QuotationPdfRenderer();
        accessPolicy = Mockito.mock(AccessPolicy.class);
        accessAuditService = Mockito.mock(AccessAuditService.class);

        when(accessPolicy.hasRole(any())).thenReturn(true);

        documentService = new CommercialDocumentService(
            repository,
            mapper,
            renderer,
            accessPolicy,
            accessAuditService
        );
    }

    private Map<String, Object> createMockQuoteRow(UUID quoteId, String status)
    {
        Map<String, Object> map = new HashMap<>();
        map.put("quote_id", quoteId);
        map.put("rfq_id", UUID.randomUUID());
        map.put("version", 1);
        map.put("currency", "USD");
        map.put("status", status);
        map.put("valid_until", Date.valueOf(LocalDate.now().plusDays(30)));
        map.put("total_sell", new BigDecimal("5000.00"));
        map.put("created_by", "analyst_alice");
        map.put("reviewed_by", "manager_bob");
        map.put("created_at", Timestamp.from(Instant.now()));
        map.put("rfq_reference", "RFQ-2026-001");
        map.put("rfq_subject", "High Grade Industrial Valves");
        map.put("customer_name", "Pacific Trading Alliance");
        map.put("customer_email", "procurement@pacific-trade.example");
        map.put("customer_country", "Singapore");
        return map;
    }

    private List<Map<String, Object>> createMockLineRows()
    {
        Map<String, Object> line = new HashMap<>();
        line.put("id", UUID.randomUUID());
        line.put("product_name", "Stainless Steel Ball Valve 2-Inch");
        line.put("specifications", "ANSI 150 flanged, PTFE seats");
        line.put("unit", "PCS");
        line.put("quantity", new BigDecimal("50.000"));
        line.put("sell_unit_price", new BigDecimal("100.0000"));
        line.put("sell_total", new BigDecimal("5000.00"));
        line.put("line_number", 1);
        return List.of(line);
    }

    @Test
    void testApprovedQuoteGeneratesCustomerQuotationPdf()
    {
        UUID quoteId = UUID.randomUUID();
        when(repository.findQuoteDetails(quoteId)).thenReturn(Optional.of(createMockQuoteRow(quoteId, "APPROVED")));
        when(repository.findQuoteLines(quoteId)).thenReturn(createMockLineRows());

        CommercialDocumentService.GeneratedDocument doc = documentService.generateQuotationPdf(quoteId);

        assertThat(doc).isNotNull();
        assertThat(doc.filename()).isEqualTo("SHL-Quotation-RFQ-2026-001-v1.pdf");
        assertThat(doc.contentType()).isEqualTo("application/pdf");
        assertThat(doc.content()).isNotNull();
        assertThat(doc.content().length).isGreaterThan(500);

        verify(accessAuditService).logDecision(
            anyString(),
            Mockito.eq("DOCUMENT_DOWNLOAD"),
            Mockito.eq("trading.document.download"),
            Mockito.eq("CUSTOMER_LINE_QUOTE"),
            Mockito.eq(quoteId.toString()),
            Mockito.eq(true),
            anyString()
        );
    }

    @Test
    void testDraftQuoteThrowsConflictForFormalQuotationDownload()
    {
        UUID quoteId = UUID.randomUUID();
        when(repository.findQuoteDetails(quoteId)).thenReturn(Optional.of(createMockQuoteRow(quoteId, "DRAFT")));
        when(repository.findQuoteLines(quoteId)).thenReturn(createMockLineRows());

        assertThatThrownBy(() -> documentService.generateQuotationPdf(quoteId))
            .isInstanceOf(ResponseStatusException.class)
            .hasMessageContaining("Only APPROVED quotations can be downloaded as formal customer documents");
    }

    @Test
    void testDraftQuoteGeneratesPreviewPdfSuccessfully()
    {
        UUID quoteId = UUID.randomUUID();
        when(repository.findQuoteDetails(quoteId)).thenReturn(Optional.of(createMockQuoteRow(quoteId, "DRAFT")));
        when(repository.findQuoteLines(quoteId)).thenReturn(createMockLineRows());

        CommercialDocumentService.GeneratedDocument preview = documentService.generatePreviewPdf(quoteId);

        assertThat(preview).isNotNull();
        assertThat(preview.filename()).isEqualTo("SHL-Quotation-PREVIEW-RFQ-2026-001-v1.pdf");
        assertThat(preview.content()).isNotNull();
    }

    @Test
    void testApprovedQuoteGeneratesProformaDraftPdf()
    {
        UUID quoteId = UUID.randomUUID();
        when(repository.findQuoteDetails(quoteId)).thenReturn(Optional.of(createMockQuoteRow(quoteId, "APPROVED")));
        when(repository.findQuoteLines(quoteId)).thenReturn(createMockLineRows());

        CommercialDocumentService.GeneratedDocument proforma = documentService.generateProformaDraftPdf(quoteId);

        assertThat(proforma).isNotNull();
        assertThat(proforma.filename()).isEqualTo("SHL-Proforma-DRAFT-RFQ-2026-001-v1.pdf");
        assertThat(proforma.content()).isNotNull();
    }

    @Test
    void testDraftQuoteThrowsConflictForProformaDraft()
    {
        UUID quoteId = UUID.randomUUID();
        when(repository.findQuoteDetails(quoteId)).thenReturn(Optional.of(createMockQuoteRow(quoteId, "DRAFT")));
        when(repository.findQuoteLines(quoteId)).thenReturn(createMockLineRows());

        assertThatThrownBy(() -> documentService.generateProformaDraftPdf(quoteId))
            .isInstanceOf(ResponseStatusException.class)
            .hasMessageContaining("Proforma draft generation requires an approved quotation baseline");
    }

    @Test
    void testMissingQuoteThrowsNotFound()
    {
        UUID quoteId = UUID.randomUUID();
        when(repository.findQuoteDetails(quoteId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> documentService.generateQuotationPdf(quoteId))
            .isInstanceOf(ResponseStatusException.class)
            .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
    }
}
