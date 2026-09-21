package com.shl.operations.documents.commercial;

import java.io.Serializable;
import java.math.BigDecimal;

public record QuotationLineData(
    int lineNumber,
    String productName,
    String specifications,
    BigDecimal quantity,
    String unit,
    BigDecimal unitPrice,
    BigDecimal lineTotal
) implements Serializable
{
}
