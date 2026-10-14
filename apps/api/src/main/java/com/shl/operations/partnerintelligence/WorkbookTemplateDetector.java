package com.shl.operations.partnerintelligence;

import java.util.*;

/**
 * Intelligent detector for partner workbook sheet schemas and column positions.
 */
public class WorkbookTemplateDetector
{
    public record DetectionResult(
        WorkbookTemplate template,
        Map<Integer, ColumnMapping> columnIndexMap,
        List<String> detectedHeaders,
        int headerRowIndex
    )
    {
    }

    /**
     * Inspects raw row candidate headers to detect template and column mapping.
     */
    public DetectionResult detect(String sheetName, List<List<String>> sampleRows)
    {
        if (sampleRows == null || sampleRows.isEmpty())
        {
            return new DetectionResult(WorkbookTemplate.GENERIC_LOGISTICS, Map.of(), List.of(), 0);
        }


        int headerRowIdx = 0;
        int maxMatchedKeywords = -1;
        List<String> bestHeaders = sampleRows.get(0);

        for (int i = 0; i < Math.min(sampleRows.size(), 10); i++)
        {
            List<String> row = sampleRows.get(i);
            int matchCount = countHeaderKeywords(row);
            if (matchCount > maxMatchedKeywords)
            {
                maxMatchedKeywords = matchCount;
                headerRowIdx = i;
                bestHeaders = row;
            }
        }

        String normalizedSheetName = sheetName == null ? "" : sheetName.trim().toLowerCase(Locale.ROOT);
        WorkbookTemplate template = classifyTemplate(normalizedSheetName, bestHeaders);
        Map<Integer, ColumnMapping> columnMap = buildColumnMapping(template, bestHeaders);

        return new DetectionResult(template, columnMap, bestHeaders, headerRowIdx);
    }

    private int countHeaderKeywords(List<String> row)
    {
        int score = 0;
        Set<String> keywords = Set.of(
            "company", "empresa", "directory", "directorio", "strengths", "servicios", "services",
            "routes", "rutas", "channel", "canal", "number", "numero", "phone", "telefono",
            "role", "cargo", "puesto", "contact", "contacto", "email", "correo", "origin", "origen",
            "destination", "destino", "carrier", "dg", "truck", "warehouse"
        );

        for (String cell : row)
        {
            if (cell == null) continue;
            String clean = cell.trim().toLowerCase(Locale.ROOT);
            for (String kw : keywords)
            {
                if (clean.contains(kw))
                {
                    score++;
                    break;
                }
            }
        }
        return score;
    }

    private WorkbookTemplate classifyTemplate(String sheetName, List<String> headers)
    {
        String allHeaders = String.join(" ", headers).toLowerCase(Locale.ROOT);


        if (allHeaders.contains("origin") && allHeaders.contains("destination") &&
            (allHeaders.contains("carrier") || allHeaders.contains("dg") || allHeaders.contains("truck") || allHeaders.contains("shipping line")))
        {
            return WorkbookTemplate.CHINA_SUPPLIER_LANES;
        }

        if (allHeaders.contains("ocean freight") || allHeaders.contains("fcl/lcl") ||
            allHeaders.contains("air freight") || allHeaders.contains("customs brokerage") ||
            (allHeaders.contains("warehousing") && allHeaders.contains("trade lanes")))
        {
            return WorkbookTemplate.CHINA_SUPPLIER_CAPABILITIES;
        }


        if (sheetName.contains("millennium") || allHeaders.contains("millennium") ||
            (allHeaders.contains("services offered") && allHeaders.contains("country") && allHeaders.contains("city")))
        {
            return WorkbookTemplate.MILLENNIUM_NETWORK;
        }


        if (sheetName.contains("latam") || sheetName.contains("latin") || sheetName.contains("america") ||
            allHeaders.contains("empresa") || allHeaders.contains("pais") || allHeaders.contains("contacto") ||
            (headers.size() >= 10 && allHeaders.contains("role") && allHeaders.contains("contact")))
        {
            return WorkbookTemplate.LATIN_AMERICA_VARIANT;
        }

        // Regional 9-column template
        if (allHeaders.contains("strengths") || allHeaders.contains("routes") ||
            allHeaders.contains("communication channel") ||
            (allHeaders.contains("directory") && allHeaders.contains("company") && allHeaders.contains("email")))
        {
            return WorkbookTemplate.REGIONAL_NINE_COLUMN;
        }

        return WorkbookTemplate.GENERIC_LOGISTICS;
    }

    private Map<Integer, ColumnMapping> buildColumnMapping(WorkbookTemplate template, List<String> headers)
    {
        Map<Integer, ColumnMapping> map = new LinkedHashMap<>();

        for (int i = 0; i < headers.size(); i++)
        {
            String h = headers.get(i);
            if (h == null)
            {
                map.put(i, ColumnMapping.UNMAPPED);
                continue;
            }

            String norm = h.trim().toLowerCase(Locale.ROOT);
            ColumnMapping mapped = matchColumn(norm);
            map.put(i, mapped);
        }

        return map;
    }

    private ColumnMapping matchColumn(String norm)
    {
        if (norm.contains("company") || norm.contains("empresa") || norm.contains("shipper") || norm.contains("partner name"))
        {
            return ColumnMapping.COMPANY_NAME;
        }
        if (norm.equals("country") || norm.contains("pais") || (norm.contains("nation") && !norm.contains("destination")))
        {
            return ColumnMapping.COUNTRY;
        }
        if (norm.equals("city") || norm.contains("ciudad") || norm.contains("location"))
        {
            return ColumnMapping.CITY;
        }
        if (norm.contains("directory") || norm.contains("directorio") || norm.contains("network") || norm.contains("association"))
        {
            return ColumnMapping.DIRECTORY_NAME;
        }
        if (norm.contains("strength") || norm.contains("service") || norm.contains("servicio") || norm.contains("capability"))
        {
            return ColumnMapping.STRENGTHS_SERVICES;
        }
        if (norm.contains("route") || norm.contains("ruta") || norm.contains("lane") || norm.contains("trade lane"))
        {
            return ColumnMapping.ROUTES_LANES;
        }
        if (norm.contains("channel") || norm.contains("canal") || norm.contains("medium"))
        {
            return ColumnMapping.COMM_CHANNEL;
        }
        if (norm.contains("phone") || norm.contains("tel") || norm.contains("mobile") || norm.contains("celular") || norm.equals("number") || norm.contains("contact number"))
        {
            return ColumnMapping.PHONE_NUMBER;
        }
        if (norm.contains("role") || norm.contains("title") || norm.contains("position") || (norm.contains("cargo") && !norm.contains("dg") && !norm.contains("hazard") && !norm.contains("dangerous")) || norm.contains("puesto") || norm.contains("designation"))
        {
            return ColumnMapping.JOB_TITLE_ROLE;
        }
        if (norm.contains("contact person") || norm.contains("person") || norm.contains("persona") || norm.contains("contact name") || norm.equals("contact") || norm.equals("contacto"))
        {
            return ColumnMapping.CONTACT_PERSON;
        }
        if (norm.contains("email") || norm.contains("e-mail") || norm.contains("correo") || norm.contains("mail"))
        {
            return ColumnMapping.EMAIL_ADDRESS;
        }
        if (norm.contains("origin") || norm.contains("origen") || norm.contains("pol") || norm.contains("from"))
        {
            return ColumnMapping.ORIGIN;
        }
        if (norm.contains("destination") || norm.contains("destino") || norm.contains("pod") || norm.contains("to"))
        {
            return ColumnMapping.DESTINATION;
        }
        if (norm.contains("transport") || norm.contains("mode") || norm.contains("air/sea") || norm.contains("sea/air"))
        {
            return ColumnMapping.TRANSPORT_MODE;
        }
        if (norm.contains("carrier") || norm.contains("shipping line") || norm.contains("airline"))
        {
            return ColumnMapping.CARRIER_DETAILS;
        }
        if (norm.contains("dg") || norm.contains("hazard") || norm.contains("dangerous"))
        {
            return ColumnMapping.DG_CARGO;
        }
        if (norm.contains("truck") || norm.contains("fleet") || norm.contains("vehicle"))
        {
            return ColumnMapping.TRUCK_FLEET;
        }
        if (norm.contains("warehouse") || norm.contains("almacen") || norm.contains("storage") || norm.contains("sqm"))
        {
            return ColumnMapping.WAREHOUSE_DETAILS;
        }
        if (norm.contains("web") || norm.contains("site") || norm.contains("url"))
        {
            return ColumnMapping.WEBSITE;
        }

        return ColumnMapping.UNMAPPED;
    }
}
