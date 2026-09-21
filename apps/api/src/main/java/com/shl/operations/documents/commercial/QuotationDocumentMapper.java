package com.shl.operations.documents.commercial;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
public class QuotationDocumentMapper
{
    private static final String DEFAULT_QUOTATION_NOTICE =
        "This commercial quotation is subject to final contract and standard trading terms. "
        + "All prices are based on confirmed specifications, quantities and agreed shipping terms.";

    private static final String PROFORMA_DRAFT_NOTICE =
        "This document is a commercial proforma draft issued for advance planning and import clearance preparation. "
        + "It does not constitute a legal tax invoice, accounts receivable posting, or customs entry.";

    public QuotationDocumentData toQuotationData(Map<String, Object> quoteRow, List<Map<String, Object>> lineRows)
    {
        return mapToDocumentData(quoteRow, lineRows, "QUOTATION", false);
    }

    public QuotationDocumentData toPreviewData(Map<String, Object> quoteRow, List<Map<String, Object>> lineRows)
    {
        return mapToDocumentData(quoteRow, lineRows, "QUOTATION", true);
    }

    public QuotationDocumentData toProformaDraftData(Map<String, Object> quoteRow, List<Map<String, Object>> lineRows)
    {
        return mapToDocumentData(quoteRow, lineRows, "PROFORMA INVOICE", true);
    }

    private QuotationDocumentData mapToDocumentData(
        Map<String, Object> quoteRow,
        List<Map<String, Object>> lineRows,
        String documentType,
        boolean isPreviewOrDraftMode)
    {
        UUID quoteId = (UUID) quoteRow.get("quote_id");
        UUID rfqId = (UUID) quoteRow.get("rfq_id");
        int version = ((Number) quoteRow.get("version")).intValue();
        String status = (String) quoteRow.get("status");
        String currency = ((String) quoteRow.get("currency")).trim();
        BigDecimal totalSell = ((BigDecimal) quoteRow.get("total_sell")).setScale(2, RoundingMode.HALF_UP);

        String rfqReference = (String) quoteRow.get("rfq_reference");
        String rfqSubject = (String) quoteRow.get("rfq_subject");

        String customerName = (String) quoteRow.get("customer_name");
        String customerEmail = (String) quoteRow.get("customer_email");
        String customerCountry = (String) quoteRow.get("customer_country");

        String createdBy = (String) quoteRow.get("created_by");
        String reviewedBy = (String) quoteRow.get("reviewed_by");

        Timestamp createdAt = (Timestamp) quoteRow.get("created_at");
        LocalDate issueDate = createdAt != null ? createdAt.toLocalDateTime().toLocalDate() : LocalDate.now();

        Date validUntilSql = (Date) quoteRow.get("valid_until");
        LocalDate validUntil = validUntilSql != null ? validUntilSql.toLocalDate() : null;

        String quoteReference = "SHL-QT-" + rfqReference + "-V" + version;

        List<QuotationLineData> items = new ArrayList<>();
        BigDecimal calculatedSum = BigDecimal.ZERO;

        for (Map<String, Object> line : lineRows)
        {
            int lineNumber = ((Number) line.get("line_number")).intValue();
            String productName = (String) line.get("product_name");
            String specifications = (String) line.get("specifications");
            String unit = (String) line.get("unit");
            BigDecimal quantity = (BigDecimal) line.get("quantity");
            BigDecimal sellUnitPrice = ((BigDecimal) line.get("sell_unit_price")).setScale(4, RoundingMode.HALF_UP);
            BigDecimal sellTotal = ((BigDecimal) line.get("sell_total")).setScale(2, RoundingMode.HALF_UP);

            calculatedSum = calculatedSum.add(sellTotal);
            items.add(new QuotationLineData(
                lineNumber,
                productName,
                specifications,
                quantity,
                unit,
                sellUnitPrice,
                sellTotal
            ));
        }

        boolean isWatermarked;
        String watermarkText;
        String legalNotice;

        if ("PROFORMA INVOICE".equals(documentType))
        {
            isWatermarked = true;
            watermarkText = "PROFORMA DRAFT";
            legalNotice = PROFORMA_DRAFT_NOTICE;
        }
        else
        {
            boolean isApproved = "APPROVED".equalsIgnoreCase(status);
            if (!isApproved)
            {
                isWatermarked = true;
                watermarkText = "DRAFT / INTERNAL PREVIEW";
            }
            else
            {
                isWatermarked = false;
                watermarkText = null;
            }
            legalNotice = DEFAULT_QUOTATION_NOTICE;
        }

        return new QuotationDocumentData(
            quoteId,
            quoteReference,
            version,
            status,
            rfqId,
            rfqReference,
            rfqSubject,
            issueDate,
            validUntil,
            currency,
            customerName,
            customerEmail,
            customerCountry,
            createdBy,
            reviewedBy,
            totalSell,
            items,
            isWatermarked,
            watermarkText,
            documentType,
            legalNotice,
            DocumentIssuerProfile.defaultProfile()
        );
    }
}
