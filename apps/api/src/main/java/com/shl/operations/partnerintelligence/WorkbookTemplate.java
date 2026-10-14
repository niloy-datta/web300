package com.shl.operations.partnerintelligence;

/**
 * Supported Excel logistics partner import workbook templates.
 */
public enum WorkbookTemplate
{
    REGIONAL_NINE_COLUMN("Regional 9-Column (Asia, Europe, ME, India, USA, Canada, Australia)"),
    LATIN_AMERICA_VARIANT("Latin America 10/11-Column Variant"),
    MILLENNIUM_NETWORK("Millennium Logistics Network Directory"),
    CHINA_SUPPLIER_LANES("China Supplier Form — Freight Forwarding & Trade Lanes"),
    CHINA_SUPPLIER_CAPABILITIES("China Supplier Form — Commercial & Logistics Capabilities"),
    GENERIC_LOGISTICS("Generic Logistics Partner Sheet");

    private final String description;

    WorkbookTemplate(String description)
    {
        this.description = description;
    }

    public String getDescription()
    {
        return description;
    }
}
