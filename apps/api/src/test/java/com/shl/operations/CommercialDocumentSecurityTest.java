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
import org.springframework.security.access.AccessDeniedException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;

class CommercialDocumentSecurityTest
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
        map.put("total_sell", new BigDecimal("1000.00"));
        map.put("created_by", "analyst_alice");
        map.put("reviewed_by", "manager_bob");
        map.put("created_at", Timestamp.from(Instant.now()));
        map.put("rfq_reference", "RFQ-SEC-001");
        map.put("rfq_subject", "Security test quotation");
        map.put("customer_name", "Secure Systems Ltd.");
        map.put("customer_email", "admin@securesystems.example");
        map.put("customer_country", "UK");
        return map;
    }

    private List<Map<String, Object>> createMockLineRows()
    {
        Map<String, Object> line = new HashMap<>();
        line.put("id", UUID.randomUUID());
        line.put("product_name", "Industrial Firewall Appliance");
        line.put("specifications", "1U rackmount, dual power supply");
        line.put("unit", "UNIT");
        line.put("quantity", new BigDecimal("1.000"));
        line.put("sell_unit_price", new BigDecimal("1000.0000"));
        line.put("sell_total", new BigDecimal("1000.00"));
        line.put("line_number", 1);
        return List.of(line);
    }

    @Test
    void testDownloadDeniedWhenRoleAndPermissionMissing()
    {
        UUID quoteId = UUID.randomUUID();
        when(accessPolicy.hasRole("ADMIN", "MANAGEMENT", "BD")).thenReturn(false);
        doThrow(new AccessDeniedException("Access denied: missing trading.document.download"))
            .when(accessPolicy).check("trading.document.download");

        assertThatThrownBy(() -> documentService.generateQuotationPdf(quoteId))
            .isInstanceOf(AccessDeniedException.class)
            .hasMessageContaining("missing trading.document.download");
    }

    @Test
    void testPreviewDeniedWhenRoleAndPermissionMissing()
    {
        UUID quoteId = UUID.randomUUID();
        when(accessPolicy.hasRole("ADMIN", "MANAGEMENT", "BD", "SOURCING", "FINANCE")).thenReturn(false);
        doThrow(new AccessDeniedException("Access denied: missing trading.quote.read"))
            .when(accessPolicy).check("trading.quote.read");

        assertThatThrownBy(() -> documentService.generatePreviewPdf(quoteId))
            .isInstanceOf(AccessDeniedException.class)
            .hasMessageContaining("missing trading.quote.read");
    }

    @Test
    void testDownloadAllowedWhenUserHasAdminRole()
    {
        UUID quoteId = UUID.randomUUID();
        when(accessPolicy.hasRole("ADMIN", "MANAGEMENT", "BD")).thenReturn(true);
        when(repository.findQuoteDetails(quoteId)).thenReturn(Optional.of(createMockQuoteRow(quoteId, "APPROVED")));
        when(repository.findQuoteLines(quoteId)).thenReturn(createMockLineRows());

        CommercialDocumentService.GeneratedDocument doc = documentService.generateQuotationPdf(quoteId);
        assertThat(doc).isNotNull();
        assertThat(doc.filename()).isEqualTo("SHL-Quotation-RFQ-SEC-001-v1.pdf");
    }
}
