package com.shl.operations.documents.commercial;

import com.shl.operations.accesscontrol.AccessAuditService;
import com.shl.operations.accesscontrol.AccessPolicy;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CommercialDocumentService
{
    private final QuotationDocumentRepository repository;
    private final QuotationDocumentMapper mapper;
    private final QuotationPdfRenderer renderer;
    private final AccessPolicy accessPolicy;
    private final AccessAuditService accessAuditService;

    public record GeneratedDocument(
        byte[] content,
        String filename,
        String contentType
    )
    {
    }

    public CommercialDocumentService(
        QuotationDocumentRepository repository,
        QuotationDocumentMapper mapper,
        QuotationPdfRenderer renderer,
        AccessPolicy accessPolicy,
        AccessAuditService accessAuditService)
    {
        this.repository = repository;
        this.mapper = mapper;
        this.renderer = renderer;
        this.accessPolicy = accessPolicy;
        this.accessAuditService = accessAuditService;
    }

    public GeneratedDocument generateQuotationPdf(UUID quoteId)
    {
        verifyDownloadAccess();

        Map<String, Object> quoteRow = repository.findQuoteDetails(quoteId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer line quote not found"));

        String status = (String) quoteRow.get("status");
        if (!"APPROVED".equalsIgnoreCase(status))
        {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Quotation is in " + status + " status. Only APPROVED quotations can be downloaded as formal customer documents; use preview.pdf for internal drafts."
            );
        }

        List<Map<String, Object>> lineRows = repository.findQuoteLines(quoteId);
        QuotationDocumentData documentData = mapper.toQuotationData(quoteRow, lineRows);

        byte[] pdfBytes = renderPdf(documentData);

        String rfqRef = sanitizeFilename((String) quoteRow.get("rfq_reference"));
        int version = ((Number) quoteRow.get("version")).intValue();
        String filename = "SHL-Quotation-" + rfqRef + "-v" + version + ".pdf";

        logAudit("DOCUMENT_DOWNLOAD", "trading.document.download", quoteId.toString(), "Formal quotation PDF generated");

        return new GeneratedDocument(pdfBytes, filename, "application/pdf");
    }

    public GeneratedDocument generatePreviewPdf(UUID quoteId)
    {
        verifyViewAccess();

        Map<String, Object> quoteRow = repository.findQuoteDetails(quoteId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer line quote not found"));

        List<Map<String, Object>> lineRows = repository.findQuoteLines(quoteId);
        QuotationDocumentData documentData = mapper.toPreviewData(quoteRow, lineRows);

        byte[] pdfBytes = renderPdf(documentData);

        String rfqRef = sanitizeFilename((String) quoteRow.get("rfq_reference"));
        int version = ((Number) quoteRow.get("version")).intValue();
        String filename = "SHL-Quotation-PREVIEW-" + rfqRef + "-v" + version + ".pdf";

        logAudit("DOCUMENT_PREVIEW", "trading.quote.read", quoteId.toString(), "Quotation draft preview generated");

        return new GeneratedDocument(pdfBytes, filename, "application/pdf");
    }

    public GeneratedDocument generateProformaDraftPdf(UUID quoteId)
    {
        verifyDownloadAccess();

        Map<String, Object> quoteRow = repository.findQuoteDetails(quoteId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer line quote not found"));

        String status = (String) quoteRow.get("status");
        if (!"APPROVED".equalsIgnoreCase(status))
        {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Quotation is in " + status + " status. Proforma draft generation requires an approved quotation baseline."
            );
        }

        List<Map<String, Object>> lineRows = repository.findQuoteLines(quoteId);
        QuotationDocumentData documentData = mapper.toProformaDraftData(quoteRow, lineRows);

        byte[] pdfBytes = renderPdf(documentData);

        String rfqRef = sanitizeFilename((String) quoteRow.get("rfq_reference"));
        int version = ((Number) quoteRow.get("version")).intValue();
        String filename = "SHL-Proforma-DRAFT-" + rfqRef + "-v" + version + ".pdf";

        logAudit("DOCUMENT_DOWNLOAD", "trading.document.download", quoteId.toString(), "Proforma draft PDF generated");

        return new GeneratedDocument(pdfBytes, filename, "application/pdf");
    }

    private void verifyDownloadAccess()
    {
        if (accessPolicy.hasRole("ADMIN", "MANAGEMENT", "BD"))
        {
            return;
        }
        accessPolicy.check("trading.document.download");
    }

    private void verifyViewAccess()
    {
        if (accessPolicy.hasRole("ADMIN", "MANAGEMENT", "BD", "SOURCING", "FINANCE"))
        {
            return;
        }
        accessPolicy.check("trading.quote.read");
    }

    private byte[] renderPdf(QuotationDocumentData data)
    {
        try
        {
            return renderer.render(data);
        }
        catch (IOException e)
        {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to render PDF document", e);
        }
    }

    private void logAudit(String action, String permissionId, String quoteId, String detail)
    {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        String actor = (auth != null && auth.getName() != null) ? auth.getName() : "system";
        accessAuditService.logDecision(actor, action, permissionId, "CUSTOMER_LINE_QUOTE", quoteId, true, detail);
    }

    private static String sanitizeFilename(String input)
    {
        if (input == null || input.isBlank())
        {
            return "UNKNOWN";
        }
        return input.replaceAll("[^a-zA-Z0-9.-]", "_");
    }
}
