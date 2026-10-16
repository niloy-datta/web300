package com.shl.operations;

import com.shl.operations.partnerintelligence.PartnerImportController;
import com.shl.operations.partnerintelligence.PartnerImportService;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * P0 import reliability: jsonb-safe staging, durable FAILED status, checksum
 * idempotency (including concurrent uploads) and role denial. Synthetic data only.
 */
@SpringBootTest(properties = {"BOOTSTRAP_ADMIN_USERNAME=test-admin", "BOOTSTRAP_ADMIN_PASSWORD=unique-test-password-123456"})
class PartnerImportReliabilityTest
{
    static final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17.6");

    static
    {
        postgres.start();
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry r)
    {
        r.add("DB_URL", postgres::getJdbcUrl);
        r.add("DB_USERNAME", postgres::getUsername);
        r.add("DB_PASSWORD", postgres::getPassword);
    }

    @Autowired PartnerImportService imports;
    @Autowired PartnerImportController controller;
    @Autowired JdbcTemplate db;

    /** Unique per call so tests never trip each other's checksum idempotency. */
    private static byte[] workbook(String tag) throws IOException
    {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream())
        {
            Sheet sheet = wb.createSheet("Synthetic Partners");
            Row header = sheet.createRow(0);
            String[] headers = {"Company Name", "Country", "Email Address", "Phone Number", "Warehouse Address"};
            for (int i = 0; i < headers.length; i++) header.createCell(i).setCellValue(headers[i]);
            String[][] rows = {
                {"Synthetic Alpha Freight " + tag, "Singapore", "ops@alpha.example", "+65 6000 0001", "Unit 5\\B\nTest Road \"North\""},
                {"Synthetic Beta Cargo " + tag, "Germany", "info@beta.example", "+49 30 000002", "C:\\"}
            };
            for (int r = 0; r < rows.length; r++)
            {
                Row row = sheet.createRow(r + 1);
                for (int c = 0; c < rows[r].length; c++) row.createCell(c).setCellValue(rows[r][c]);
            }
            wb.write(out);
            return out.toByteArray();
        }
    }

    @Test
    void cellsWithBackslashesQuotesAndLineBreaksImportSuccessfully() throws IOException
    {
        byte[] bytes = workbook(UUID.randomUUID().toString());
        var batch = imports.createBatch("synthetic-escape.xlsx", bytes, "test-admin");
        var done = imports.processBatch(batch.id(), bytes, "test-admin");

        assertThat(done.status()).isEqualTo("COMPLETED");
        assertThat(done.totalRows()).isEqualTo(2);
        String unmapped = db.queryForObject(
            "SELECT unmapped_data->>'Warehouse Address' FROM partner_import_source_rows WHERE batch_id = ? AND row_number = 2",
            String.class, batch.id());
        assertThat(unmapped).isEqualTo("Unit 5\\B\nTest Road \"North\"");
    }

    @Test
    void reuploadOfIdenticalWorkbookIsRejectedWithConflict() throws IOException
    {
        byte[] bytes = workbook(UUID.randomUUID().toString());
        var batch = imports.createBatch("synthetic-dup.xlsx", bytes, "test-admin");
        imports.processBatch(batch.id(), bytes, "test-admin");

        assertThatThrownBy(() -> imports.createBatch("renamed-copy.xlsx", bytes, "test-admin"))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
    }

    @Test
    void failedImportIsPersistedAsFailedAndLeavesNoPartialRecords()
    {
        byte[] corrupt = ("not a workbook " + UUID.randomUUID()).getBytes();
        var batch = imports.createBatch("corrupt.xlsx", corrupt, "test-admin");

        assertThatThrownBy(() -> imports.processBatch(batch.id(), corrupt, "test-admin"))
            .isInstanceOf(ResponseStatusException.class);

        var after = imports.getBatch(batch.id());
        assertThat(after.status()).isEqualTo("FAILED");
        assertThat(after.errorMessage()).isNotBlank();
        assertThat(db.queryForObject("SELECT count(*) FROM partner_import_source_rows WHERE batch_id = ?", Integer.class, batch.id()))
            .isZero();


        assertThat(imports.createBatch("corrupt.xlsx", corrupt, "test-admin").status()).isEqualTo("PENDING");
    }

    @Test
    void concurrentUploadsOfTheSameFileCreateExactlyOneBatch() throws Exception
    {
        byte[] bytes = workbook(UUID.randomUUID().toString());
        ExecutorService pool = Executors.newFixedThreadPool(4);
        try
        {
            List<Callable<Boolean>> attempts = new ArrayList<>();
            for (int i = 0; i < 4; i++)
            {
                attempts.add(() ->
                {
                    try
                    {
                        imports.createBatch("concurrent.xlsx", bytes, "test-admin");
                        return true;
                    }
                    catch (ResponseStatusException e)
                    {
                        return false;
                    }
                });
            }
            int created = 0;
            for (Future<Boolean> f : pool.invokeAll(attempts)) if (f.get()) created++;
            assertThat(created).isEqualTo(1);
        }
        finally
        {
            pool.shutdownNow();
        }
    }

    @Test
    @WithMockUser(username = "finance_user", roles = "FINANCE")
    void nonManagementRoleCannotUploadWorkbooks() throws IOException
    {
        var file = new MockMultipartFile("file", "x.xlsx", "application/octet-stream", workbook("denied"));
        assertThatThrownBy(() -> controller.uploadAndProcess(file, null)).isInstanceOf(AccessDeniedException.class);
    }
}
