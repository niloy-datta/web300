package com.shl.operations;

import com.shl.operations.partnerintelligence.ColumnMapping;
import com.shl.operations.partnerintelligence.WorkbookTemplate;
import com.shl.operations.partnerintelligence.WorkbookTemplateDetector;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

public class WorkbookTemplateDetectorTest
{
    private final WorkbookTemplateDetector detector = new WorkbookTemplateDetector();

    @Test
    public void detectsRegionalNineColumnTemplate()
    {
        List<String> headers = List.of(
            "Company", "Directory", "Strengths", "Routes", "Communication Channel",
            "Number", "Role", "Contact Person", "Email"
        );
        WorkbookTemplateDetector.DetectionResult res = detector.detect("Asia Partners", List.of(headers));

        assertEquals(WorkbookTemplate.REGIONAL_NINE_COLUMN, res.template());
        Map<Integer, ColumnMapping> map = res.columnIndexMap();
        assertEquals(ColumnMapping.COMPANY_NAME, map.get(0));
        assertEquals(ColumnMapping.DIRECTORY_NAME, map.get(1));
        assertEquals(ColumnMapping.STRENGTHS_SERVICES, map.get(2));
        assertEquals(ColumnMapping.ROUTES_LANES, map.get(3));
        assertEquals(ColumnMapping.COMM_CHANNEL, map.get(4));
        assertEquals(ColumnMapping.PHONE_NUMBER, map.get(5));
        assertEquals(ColumnMapping.JOB_TITLE_ROLE, map.get(6));
        assertEquals(ColumnMapping.CONTACT_PERSON, map.get(7));
        assertEquals(ColumnMapping.EMAIL_ADDRESS, map.get(8));
    }

    @Test
    public void detectsLatinAmericaShiftedHeaders()
    {
        List<String> headers = List.of(
            "Empresa", "Pais", "Ciudad", "Directorio", "Servicios", "Rutas",
            "Contacto", "Cargo / Puesto", "Telefono / Movil", "Correo Electronico", "Observaciones"
        );
        WorkbookTemplateDetector.DetectionResult res = detector.detect("LATAM Forwarders", List.of(headers));

        assertEquals(WorkbookTemplate.LATIN_AMERICA_VARIANT, res.template());
        Map<Integer, ColumnMapping> map = res.columnIndexMap();
        assertEquals(ColumnMapping.COMPANY_NAME, map.get(0));
        assertEquals(ColumnMapping.COUNTRY, map.get(1));
        assertEquals(ColumnMapping.CITY, map.get(2));
        assertEquals(ColumnMapping.DIRECTORY_NAME, map.get(3));
        assertEquals(ColumnMapping.STRENGTHS_SERVICES, map.get(4));
        assertEquals(ColumnMapping.ROUTES_LANES, map.get(5));
        assertEquals(ColumnMapping.CONTACT_PERSON, map.get(6));
        assertEquals(ColumnMapping.JOB_TITLE_ROLE, map.get(7));
        assertEquals(ColumnMapping.PHONE_NUMBER, map.get(8));
        assertEquals(ColumnMapping.EMAIL_ADDRESS, map.get(9));
    }

    @Test
    public void detectsMillenniumNetworkTemplate()
    {
        List<String> headers = List.of(
            "Company Name", "Country", "City", "Directory", "Services Offered",
            "Contact Person", "Job Title", "Email", "Phone / Mobile", "Website"
        );
        WorkbookTemplateDetector.DetectionResult res = detector.detect("Millennium Directory", List.of(headers));

        assertEquals(WorkbookTemplate.MILLENNIUM_NETWORK, res.template());
        Map<Integer, ColumnMapping> map = res.columnIndexMap();
        assertEquals(ColumnMapping.COMPANY_NAME, map.get(0));
        assertEquals(ColumnMapping.COUNTRY, map.get(1));
        assertEquals(ColumnMapping.CITY, map.get(2));
        assertEquals(ColumnMapping.DIRECTORY_NAME, map.get(3));
        assertEquals(ColumnMapping.STRENGTHS_SERVICES, map.get(4));
        assertEquals(ColumnMapping.CONTACT_PERSON, map.get(5));
        assertEquals(ColumnMapping.JOB_TITLE_ROLE, map.get(6));
        assertEquals(ColumnMapping.EMAIL_ADDRESS, map.get(7));
        assertEquals(ColumnMapping.PHONE_NUMBER, map.get(8));
        assertEquals(ColumnMapping.WEBSITE, map.get(9));
    }

    @Test
    public void detectsChinaSupplierLanesTemplate()
    {
        List<String> headers = List.of(
            "Company", "Origin", "Destination", "Transport Mode", "Carrier / Shipping Line",
            "DG Cargo Handling", "Truck Fleet Details", "Warehouse SQM", "Contact Person", "Phone", "Email"
        );
        WorkbookTemplateDetector.DetectionResult res = detector.detect("China Forwarding", List.of(headers));

        assertEquals(WorkbookTemplate.CHINA_SUPPLIER_LANES, res.template());
        Map<Integer, ColumnMapping> map = res.columnIndexMap();
        assertEquals(ColumnMapping.COMPANY_NAME, map.get(0));
        assertEquals(ColumnMapping.ORIGIN, map.get(1));
        assertEquals(ColumnMapping.DESTINATION, map.get(2));
        assertEquals(ColumnMapping.TRANSPORT_MODE, map.get(3));
        assertEquals(ColumnMapping.CARRIER_DETAILS, map.get(4));
        assertEquals(ColumnMapping.DG_CARGO, map.get(5));
        assertEquals(ColumnMapping.TRUCK_FLEET, map.get(6));
        assertEquals(ColumnMapping.WAREHOUSE_DETAILS, map.get(7));
        assertEquals(ColumnMapping.CONTACT_PERSON, map.get(8));
        assertEquals(ColumnMapping.PHONE_NUMBER, map.get(9));
        assertEquals(ColumnMapping.EMAIL_ADDRESS, map.get(10));
    }

    @Test
    public void detectsChinaSupplierCapabilitiesTemplate()
    {
        List<String> headers = List.of(
            "Company Name", "Main Trade Lanes", "Air Freight Capability", "Ocean Freight (FCL/LCL)",
            "Rail Freight", "Customs Brokerage", "Warehousing & 3PL", "Contact Person", "Contact Email"
        );
        WorkbookTemplateDetector.DetectionResult res = detector.detect("China Commercial Capabilities", List.of(headers));

        assertEquals(WorkbookTemplate.CHINA_SUPPLIER_CAPABILITIES, res.template());
    }

    @Test
    public void detectsHeaderRowWithPrecedingTitleBanner()
    {
        List<List<String>> rows = List.of(
            List.of("SHL Global Operations Directory - 2026"),
            List.of("Confidential Internal Logistics Network"),
            List.of("Company", "Country", "Contact Person", "Email", "Phone", "Services")
        );
        WorkbookTemplateDetector.DetectionResult res = detector.detect("Partners", rows);

        assertEquals(2, res.headerRowIndex());
        assertEquals("Company", res.detectedHeaders().get(0));
        assertEquals(ColumnMapping.COMPANY_NAME, res.columnIndexMap().get(0));
        assertEquals(ColumnMapping.COUNTRY, res.columnIndexMap().get(1));
    }
}
