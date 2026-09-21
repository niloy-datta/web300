package com.shl.operations.documents.commercial;

import java.io.Serializable;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record QuotationDocumentData(
    UUID quoteId,
    String quoteReference,
    int version,
    String status,
    UUID rfqId,
    String rfqReference,
    String rfqSubject,
    LocalDate issueDate,
    LocalDate validUntil,
    String currency,
    String customerName,
    String customerEmail,
    String customerCountry,
    String createdBy,
    String reviewedBy,
    BigDecimal grandTotal,
    List<QuotationLineData> items,
    boolean isWatermarked,
    String watermarkText,
    String documentType,
    String legalNotice,
    DocumentIssuerProfile issuer
) implements Serializable
{
}
