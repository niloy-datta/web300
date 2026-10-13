package com.shl.operations.partnerintelligence;

import java.util.Map;

/**
 * Canonical partner intelligence field mappings.
 */
public enum ColumnMapping
{
    COMPANY_NAME("company_name", true),
    COUNTRY("country", false),
    CITY("city", false),
    DIRECTORY_NAME("directory_name", false),
    STRENGTHS_SERVICES("strengths_services", false),
    ROUTES_LANES("routes_lanes", false),
    COMM_CHANNEL("comm_channel", false),
    PHONE_NUMBER("phone_number", false),
    JOB_TITLE_ROLE("job_title_role", false),
    CONTACT_PERSON("contact_person", false),
    EMAIL_ADDRESS("email_address", false),
    ORIGIN("origin", false),
    DESTINATION("destination", false),
    TRANSPORT_MODE("transport_mode", false),
    CARRIER_DETAILS("carrier_details", false),
    DG_CARGO("dg_cargo", false),
    TRUCK_FLEET("truck_fleet", false),
    WAREHOUSE_DETAILS("warehouse_details", false),
    WEBSITE("website", false),
    UNMAPPED("unmapped", false);

    private final String key;
    private final boolean required;

    ColumnMapping(String key, boolean required)
    {
        this.key = key;
        this.required = required;
    }

    public String getKey()
    {
        return key;
    }

    public boolean isRequired()
    {
        return required;
    }
}
