package com.shl.operations.documents.commercial;

import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce/line-quotes/{quoteId}/documents")
@PreAuthorize("isAuthenticated()")
public class CommercialDocumentController
{
    private final CommercialDocumentService documentService;

    public CommercialDocumentController(CommercialDocumentService documentService)
    {
        this.documentService = documentService;
    }

    @GetMapping("/quotation.pdf")
    public ResponseEntity<byte[]> downloadQuotationPdf(@PathVariable UUID quoteId)
    {
        CommercialDocumentService.GeneratedDocument doc = documentService.generateQuotationPdf(quoteId);
        return buildPdfResponse(doc.content(), doc.filename());
    }

    @GetMapping("/preview.pdf")
    public ResponseEntity<byte[]> downloadPreviewPdf(@PathVariable UUID quoteId)
    {
        CommercialDocumentService.GeneratedDocument doc = documentService.generatePreviewPdf(quoteId);
        return buildPdfResponse(doc.content(), doc.filename());
    }

    @GetMapping("/proforma-draft.pdf")
    public ResponseEntity<byte[]> downloadProformaDraftPdf(@PathVariable UUID quoteId)
    {
        CommercialDocumentService.GeneratedDocument doc = documentService.generateProformaDraftPdf(quoteId);
        return buildPdfResponse(doc.content(), doc.filename());
    }

    private ResponseEntity<byte[]> buildPdfResponse(byte[] content, String filename)
    {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_PDF);
        headers.set(HttpHeaders.CONTENT_DISPOSITION, "inline; filename=\"" + filename + "\"");
        headers.set(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate, max-age=0");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.setContentLength(content.length);

        return new ResponseEntity<>(content, headers, HttpStatus.OK);
    }
}
