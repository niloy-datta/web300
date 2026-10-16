package com.shl.operations;

import com.shl.operations.partnerintelligence.*;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

public class PartnerImportWorkflowTest
{
    private PartnerImportService importService;
    private PartnerNormalizationService normalizer;
    private WorkbookTemplateDetector detector;
    private PartnerDuplicateDetector duplicateDetector;

    @BeforeEach
    public void setup()
    {
        normalizer = new PartnerNormalizationService();
        detector = new WorkbookTemplateDetector();
        duplicateDetector = new PartnerDuplicateDetector();

        importService = new PartnerImportService(null, normalizer, null);
    }

    private byte[] createSyntheticMultiSheetWorkbook() throws IOException
    {
        try (XSSFWorkbook wb = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream())
        {
            // Sheet 1: Regional 9-Column
            Sheet s1 = wb.createSheet("Asia Forwarders");
            Row r0 = s1.createRow(0);
            r0.createCell(0).setCellValue("Company");
            r0.createCell(1).setCellValue("Directory");
            r0.createCell(2).setCellValue("Strengths");
            r0.createCell(3).setCellValue("Routes");
            r0.createCell(4).setCellValue("Communication Channel");
            r0.createCell(5).setCellValue("Number");
            r0.createCell(6).setCellValue("Role");
            r0.createCell(7).setCellValue("Contact Person");
            r0.createCell(8).setCellValue("Email");

            Row r1 = s1.createRow(1);
            r1.createCell(0).setCellValue("Apex Global Logistics Pte Ltd");
            r1.createCell(1).setCellValue("WCA Network");
            r1.createCell(2).setCellValue("Air Freight, Ocean FCL, Warehousing");
            r1.createCell(3).setCellValue("SIN -> BKK, SIN -> CGK");
            r1.createCell(4).setCellValue("WhatsApp");
            r1.createCell(5).setCellValue("+65-6123-4567");
            r1.createCell(6).setCellValue("Managing Director");
            r1.createCell(7).setCellValue("Tan Ah Teck");
            r1.createCell(8).setCellValue("tan@apex-logistics.sg; ops@apex-logistics.sg");


            Sheet s2 = wb.createSheet("LATAM Partners");
            Row s2Title = s2.createRow(0);
            s2Title.createCell(0).setCellValue("CONFIDENTIAL LOGISTICS DIRECTORY 2026");

            Row s2Headers = s2.createRow(1);
            s2Headers.createCell(0).setCellValue("Empresa");
            s2Headers.createCell(1).setCellValue("Pais");
            s2Headers.createCell(2).setCellValue("Ciudad");
            s2Headers.createCell(3).setCellValue("Directorio");
            s2Headers.createCell(4).setCellValue("Servicios");
            s2Headers.createCell(5).setCellValue("Rutas");
            s2Headers.createCell(6).setCellValue("Contacto");
            s2Headers.createCell(7).setCellValue("Cargo / Puesto");
            s2Headers.createCell(8).setCellValue("Telefono / Movil");
            s2Headers.createCell(9).setCellValue("Correo Electronico");
            s2Headers.createCell(10).setCellValue("Observaciones");

            Row s2Row = s2.createRow(2);
            s2Row.createCell(0).setCellValue("Andes Cargo Express S.A.");
            s2Row.createCell(1).setCellValue("Chile");
            s2Row.createCell(2).setCellValue("Santiago");
            s2Row.createCell(3).setCellValue("ALACAT");
            s2Row.createCell(4).setCellValue("Ocean LCL, Reefer, Customs Clearance");
            s2Row.createCell(5).setCellValue("SCL -> MIA, SCL -> ROT");
            s2Row.createCell(6).setCellValue("Carlos Mendoza");
            s2Row.createCell(7).setCellValue("Head of Freight");
            s2Row.createCell(8).setCellValue("+56-2-2987-6543");
            s2Row.createCell(9).setCellValue("carlos.mendoza@andescargo.cl");
            s2Row.createCell(10).setCellValue("Formula payload: =1+1");


            Sheet s3 = wb.createSheet("Millennium Members");
            Row s3Headers = s3.createRow(0);
            s3Headers.createCell(0).setCellValue("Company Name");
            s3Headers.createCell(1).setCellValue("Country");
            s3Headers.createCell(2).setCellValue("Directory / Membership");
            s3Headers.createCell(3).setCellValue("Services Offered");
            s3Headers.createCell(4).setCellValue("Contact Person");
            s3Headers.createCell(5).setCellValue("Email Address");
            s3Headers.createCell(6).setCellValue("Phone Number");

            Row s3Row = s3.createRow(1);
            s3Row.createCell(0).setCellValue("Bavaria Trans Spedition GmbH");
            s3Row.createCell(1).setCellValue("Germany");
            s3Row.createCell(2).setCellValue("Millennium Network Tier 1");
            s3Row.createCell(3).setCellValue("Heavy Lift, Rail, Road Feeder");
            s3Row.createCell(4).setCellValue("Hans Gruber");
            s3Row.createCell(5).setCellValue("h.gruber@bavaria-trans.de");
            s3Row.createCell(6).setCellValue("+49-89-123456");


            Sheet s4 = wb.createSheet("China Freight Co");
            Row s4Headers = s4.createRow(0);
            s4Headers.createCell(0).setCellValue("Freight Forwarder / Supplier");
            s4Headers.createCell(1).setCellValue("Origin Port");
            s4Headers.createCell(2).setCellValue("Destination Port");
            s4Headers.createCell(3).setCellValue("Transport Mode (Air/Sea/Rail)");
            s4Headers.createCell(4).setCellValue("Carrier / Shipping Line");
            s4Headers.createCell(5).setCellValue("DG Cargo Capability");
            s4Headers.createCell(6).setCellValue("Trucking & Warehouse");
            s4Headers.createCell(7).setCellValue("Contact Person");
            s4Headers.createCell(8).setCellValue("WeChat / Phone");
            s4Headers.createCell(9).setCellValue("Official Email");

            Row s4Row = s4.createRow(1);
            s4Row.createCell(0).setCellValue("Shenzhen Silk Road Forwarding Co., Ltd.");
            s4Row.createCell(1).setCellValue("Shenzhen / Yantian");
            s4Row.createCell(2).setCellValue("Chittagong / Dhaka");
            s4Row.createCell(3).setCellValue("Sea FCL / Air Express");
            s4Row.createCell(4).setCellValue("COSCO, ONE, EMC");
            s4Row.createCell(5).setCellValue("Class 9 Lithium Batteries Approved");
            s4Row.createCell(6).setCellValue("5,000 sqm bonded warehouse in Bao'an");
            s4Row.createCell(7).setCellValue("Li Wei");
            s4Row.createCell(8).setCellValue("+86-755-88889999");
            s4Row.createCell(9).setCellValue("liwei@silkroad-sz.com");

            wb.write(out);
            return out.toByteArray();
        }
    }

    @Test
    public void previewsMultiSheetWorkbookAccurately() throws IOException
    {
        byte[] bytes = createSyntheticMultiSheetWorkbook();
        PartnerImportService.DetectionPreview preview = importService.previewWorkbook(bytes, "logistics_partners_master.xlsx");

        assertNotNull(preview);
        assertEquals("logistics_partners_master.xlsx", preview.fileName());
        assertEquals(4, preview.totalSheets());
        assertEquals(4, preview.sheets().size());


        PartnerImportService.SheetPreview s1 = preview.sheets().get(0);
        assertEquals("Asia Forwarders", s1.sheetName());
        assertEquals(WorkbookTemplate.REGIONAL_NINE_COLUMN, s1.template());
        assertTrue(s1.headers().contains("Company"));
        assertTrue(s1.headers().contains("Email"));


        PartnerImportService.SheetPreview s2 = preview.sheets().get(1);
        assertEquals("LATAM Partners", s2.sheetName());
        assertEquals(WorkbookTemplate.LATIN_AMERICA_VARIANT, s2.template());
        assertTrue(s2.headers().contains("Empresa"));
        assertTrue(s2.headers().contains("Correo Electronico"));


        PartnerImportService.SheetPreview s3 = preview.sheets().get(2);
        assertEquals("Millennium Members", s3.sheetName());
        assertEquals(WorkbookTemplate.MILLENNIUM_NETWORK, s3.template());
        assertTrue(s3.headers().contains("Company Name"));
        assertTrue(s3.headers().contains("Email Address"));


        PartnerImportService.SheetPreview s4 = preview.sheets().get(3);
        assertEquals("China Freight Co", s4.sheetName());
        assertEquals(WorkbookTemplate.CHINA_SUPPLIER_LANES, s4.template());
        assertTrue(s4.headers().contains("Freight Forwarder / Supplier"));
        assertTrue(s4.headers().contains("DG Cargo Capability"));
    }

    @Test
    public void rejectsEmptyWorkbookOnPreview()
    {
        assertThrows(ResponseStatusException.class, () ->
            importService.previewWorkbook(new byte[0], "empty.xlsx")
        );
        assertThrows(ResponseStatusException.class, () ->
            importService.previewWorkbook(null, "null.xlsx")
        );
    }

    @Test
    public void verifiesDuplicateDetectionAcrossNormalizedPartners()
    {
        List<PartnerDuplicateDetector.ExistingPartnerSummary> existingList = List.of(
            new PartnerDuplicateDetector.ExistingPartnerSummary(
                UUID.randomUUID(),
                "Apex Global Logistics Co.",
                normalizer.normalizeCompanyName("Apex Global Logistics Co."),
                "SG",
                "operations@apex-logistics.sg",
                "+65-6123-4567"
            ),
            new PartnerDuplicateDetector.ExistingPartnerSummary(
                UUID.randomUUID(),
                "Bavaria Trans Spedition GmbH",
                normalizer.normalizeCompanyName("Bavaria Trans Spedition GmbH"),
                "DE",
                "h.gruber@bavaria-trans.de",
                "+49-89-123456"
            )
        );

        String raw = "Apex Global Logistics Pte Ltd";
        var match = duplicateDetector.evaluateCandidate(
            raw, normalizer.normalizeCompanyName(raw), "SG", "tan@apex-logistics.sg", "+65-6123-4567", existingList);

        assertTrue(match.isPresent());
        assertEquals(existingList.get(0).id(), match.get().candidatePartnerId());
        assertTrue(match.get().similarityScore() >= 70.0);
        assertTrue(match.get().matchReasons().stream().anyMatch(r ->
            r.contains("Exact normalized company name") || r.contains("Shared corporate email domain") || r.contains("Shared direct telephone")));
    }

    @Test
    public void normalizesCountryEmailsAndPhone()
    {
        PartnerNormalizationService.NormalizedCountry country = normalizer.normalizeCountry("China", "Shenzhen", "Asia");
        assertEquals("CN", country.code());

        List<String> emails = normalizer.extractEmails("info@cosco-sz.com, booking@cosco-sz.com");
        assertEquals(List.of("info@cosco-sz.com", "booking@cosco-sz.com"), emails);

        assertEquals("+86 755 1234 5678", normalizer.cleanPhone("+86 755 1234 5678"));
        assertTrue(normalizer.isPlaceholder("  "));
    }
}
