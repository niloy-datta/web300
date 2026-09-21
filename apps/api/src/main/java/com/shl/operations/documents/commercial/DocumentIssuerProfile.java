package com.shl.operations.documents.commercial;

import java.io.Serializable;

public record DocumentIssuerProfile(
    String legalName,
    String divisionName,
    String addressLine1,
    String addressLine2,
    String email,
    String phone,
    String website,
    String defaultIncoterms,
    String standardPaymentTerms,
    String issuingEntityStatement
) implements Serializable
{
    public static DocumentIssuerProfile defaultProfile()
    {
        return new DocumentIssuerProfile(
            "SHL International Trading Co., Ltd.",
            "SHL Operations — Global Supply & Procurement Division",
            "Floor 18, Enterprise Center, Commercial Port District",
            "Hong Kong SAR / Singapore Operations Gateway",
            "commercial@shl-trading.com",
            "+852 2855 0199",
            "https://operations.shl.internal",
            "FOB / CIF as per agreed delivery schedule",
            "30 days from quotation issue date unless otherwise confirmed in writing",
            "Issued by SHL International Trading Co., Ltd. Confidential and proprietary."
        );
    }
}
