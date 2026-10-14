package com.shl.operations.partnerintelligence;

import com.shl.operations.enterprise.AuditService;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;

import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.CONFLICT;
import static org.springframework.http.HttpStatus.NOT_FOUND;

/**
 * High-performance, asynchronous service for managing Excel partner workbooks import,
 * staging, normalization, formula sanitization, and provenance tracking.
 */
@Service
public class PartnerImportService
{
    /** Upper bound shared with spring.servlet.multipart.max-file-size; POI expands XLSX several-fold in memory. */
    static final long MAX_WORKBOOK_BYTES = 20L * 1024 * 1024;

    /** Batches in these states block a re-upload of the same file checksum. FAILED/CANCELLED may be retried. */
    static final List<String> ACTIVE_OR_DONE_STATUSES = List.of("PENDING", "PARSING", "STAGED", "NORMALIZING", "COMPLETED");

    /** Mappings that the importer writes to dedicated columns; every other recognized column is preserved in unmapped_data. */
    private static final Set<ColumnMapping> PERSISTED_MAPPINGS = EnumSet.of(
        ColumnMapping.COMPANY_NAME, ColumnMapping.COUNTRY, ColumnMapping.CITY, ColumnMapping.CONTACT_PERSON,
        ColumnMapping.JOB_TITLE_ROLE, ColumnMapping.EMAIL_ADDRESS, ColumnMapping.PHONE_NUMBER, ColumnMapping.COMM_CHANNEL,
        ColumnMapping.DIRECTORY_NAME, ColumnMapping.STRENGTHS_SERVICES, ColumnMapping.ROUTES_LANES);

    private static final Logger log = LoggerFactory.getLogger(PartnerImportService.class);

    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final PartnerNormalizationService normalizer;
    private final WorkbookTemplateDetector detector;
    private final PartnerDuplicateDetector duplicateDetector;
    private final AuditService audit;

    public record ImportBatchInfo(
        UUID id,
        String fileName,
        String fileChecksum,
        long fileSizeBytes,
        int totalSheets,
        int totalRows,
        int processedRows,
        int validRows,
        int flaggedRows,
        int rejectedRows,
        String status,
        String uploadedBy,
        String errorMessage,
        Instant startedAt,
        Instant completedAt,
        Instant createdAt
    )
    {
    }

    public record SheetPreview(
        String sheetName,
        WorkbookTemplate template,
        List<String> headers,
        Map<Integer, ColumnMapping> columnMapping,
        List<List<String>> sampleRows,
        int totalSampleRows
    )
    {
    }

    public record DetectionPreview(
        String fileName,
        long fileSizeBytes,
        int totalSheets,
        List<SheetPreview> sheets
    )
    {
    }

    /** Pure constructor for preview/unit tests that never touch the database. */
    public PartnerImportService(
        JdbcTemplate db,
        PartnerNormalizationService normalizer,
        AuditService audit
    )
    {
        this(db, normalizer, audit, null);
    }

    @Autowired
    public PartnerImportService(
        JdbcTemplate db,
        PartnerNormalizationService normalizer,
        AuditService audit,
        TransactionTemplate tx
    )
    {
        this.db = db;
        this.tx = tx;
        this.normalizer = normalizer;
        this.detector = new WorkbookTemplateDetector();
        this.duplicateDetector = new PartnerDuplicateDetector();
        this.audit = audit;
    }

    /**
     * Previews an uploaded workbook by detecting sheet schemas, headers, and column mappings.
     */
    public DetectionPreview previewWorkbook(byte[] content, String fileName)
    {
        if (content == null || content.length == 0)
        {
            throw new ResponseStatusException(BAD_REQUEST, "Workbook content cannot be empty.");
        }

        try (InputStream is = new ByteArrayInputStream(MarkdownWorkbookAdapter.toWorkbook(content, fileName));
             Workbook workbook = WorkbookFactory.create(is))
        {
            int sheetCount = workbook.getNumberOfSheets();
            List<SheetPreview> sheetPreviews = new ArrayList<>();

            for (int s = 0; s < sheetCount; s++)
            {
                Sheet sheet = workbook.getSheetAt(s);
                String sheetName = sheet.getSheetName();

                List<List<String>> sampleRows = new ArrayList<>();
                int rowLimit = Math.min(sheet.getLastRowNum() + 1, 15);
                DataFormatter formatter = new DataFormatter();

                for (int r = 0; r < rowLimit; r++)
                {
                    Row row = sheet.getRow(r);
                    if (row == null) continue;

                    List<String> cells = new ArrayList<>();
                    for (int c = 0; c < Math.max(row.getLastCellNum(), 0); c++)
                    {
                        Cell cell = row.getCell(c, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
                        cells.add(cell == null ? "" : formatter.formatCellValue(cell).trim());
                    }
                    if (cells.stream().anyMatch(v -> !v.isEmpty()))
                    {
                        sampleRows.add(cells);
                    }
                }

                WorkbookTemplateDetector.DetectionResult detected = detector.detect(sheetName, sampleRows);
                List<List<String>> dataSamples = sampleRows.size() > detected.headerRowIndex() + 1
                    ? sampleRows.subList(detected.headerRowIndex() + 1, Math.min(sampleRows.size(), detected.headerRowIndex() + 5))
                    : List.of();

                sheetPreviews.add(new SheetPreview(
                    sheetName,
                    detected.template(),
                    detected.detectedHeaders(),
                    detected.columnIndexMap(),
                    dataSamples,
                    sheet.getLastRowNum()
                ));
            }

            return new DetectionPreview(fileName, content.length, sheetCount, sheetPreviews);
        }
        catch (Exception e)
        {
            log.warn("Workbook preview failed for file of {} bytes: {}", content.length, e.toString());
            throw new ResponseStatusException(BAD_REQUEST, "The workbook could not be read. Upload a valid .xlsx or .xls file.");
        }
    }

    /**
     * Creates an import batch record with SHA-256 checksum and bounds validation.
     */
    @Transactional
    public ImportBatchInfo createBatch(String fileName, byte[] content, String uploadedBy)
    {
        if (content == null || content.length == 0)
        {
            throw new ResponseStatusException(BAD_REQUEST, "File is empty.");
        }
        if (content.length > MAX_WORKBOOK_BYTES)
        {
            throw new ResponseStatusException(BAD_REQUEST, "File exceeds maximum 20 MB limit.");
        }

        String checksum = calculateSha256(content);



        db.query("SELECT pg_advisory_xact_lock(hashtext(?))", rs -> null, "partner-import:" + checksum);
        List<UUID> existing = db.queryForList(
            "SELECT id FROM partner_import_batches WHERE file_checksum = ? AND status IN ("
                + String.join(",", Collections.nCopies(ACTIVE_OR_DONE_STATUSES.size(), "?"))
                + ") ORDER BY created_at DESC LIMIT 1",
            UUID.class,
            prepend(checksum, ACTIVE_OR_DONE_STATUSES)
        );
        if (!existing.isEmpty())
        {
            throw new ResponseStatusException(CONFLICT,
                "This exact workbook was already imported or is being imported (batch " + existing.get(0) + ").");
        }

        UUID batchId = UUID.randomUUID();
        java.time.OffsetDateTime now = JdbcTime.nowUtc();

        db.update("""
            INSERT INTO partner_import_batches (
                id, file_name, file_checksum, file_size_bytes, total_sheets, total_rows,
                processed_rows, valid_rows, flagged_rows, rejected_rows, status,
                uploaded_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 'PENDING', ?, ?, ?)
            """,
            batchId, fileName, checksum, (long) content.length, uploadedBy, now, now
        );

        audit.record(uploadedBy, "partner.intelligence.batch.create", "partner_import_batch", batchId.toString(), "CREATED");

        return getBatch(batchId);
    }

    /**
     * Runs the import inside one transaction. If anything fails, all partner/staging
     * writes roll back and the batch is then marked FAILED in a separate statement,
     * so a failed import is visible instead of remaining PENDING forever.
     */
    public ImportBatchInfo processBatch(UUID batchId, byte[] content, String actor)
    {
        try
        {
            return tx.execute(status -> processBatchInTransaction(batchId, content, actor));
        }
        catch (RuntimeException e)
        {
            java.time.OffsetDateTime completed = JdbcTime.nowUtc();
            String reason = e.getClass().getSimpleName() + ": " + truncate(e.getMessage(), 1000);
            db.update("""
                UPDATE partner_import_batches
                SET status = 'FAILED', error_message = ?, completed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                reason, completed, completed, batchId
            );
            audit.record(actor, "partner.intelligence.batch.failed", "partner_import_batch", batchId.toString(), "FAILED");
            log.warn("Partner import batch {} failed: {}", batchId, reason);
            throw new ResponseStatusException(BAD_REQUEST,
                "Import failed and no records were saved. Review batch " + batchId + " for the recorded reason.");
        }
    }

    private ImportBatchInfo processBatchInTransaction(UUID batchId, byte[] content, String actor)
    {
        ImportBatchInfo batch = getBatch(batchId);
        java.time.OffsetDateTime started = JdbcTime.nowUtc();

        db.update("""
            UPDATE partner_import_batches
            SET status = 'PARSING', started_at = ?, updated_at = ?
            WHERE id = ?
            """,
            started, started, batchId
        );

        try (InputStream is = new ByteArrayInputStream(MarkdownWorkbookAdapter.toWorkbook(content, batch.fileName()));
             Workbook workbook = WorkbookFactory.create(is))
        {
            int sheetCount = workbook.getNumberOfSheets();
            int totalRows = 0;
            int validRows = 0;
            int flaggedRows = 0;
            int rejectedRows = 0;

            List<PartnerDuplicateDetector.ExistingPartnerSummary> existingPartners = loadExistingPartners();
            DataFormatter formatter = new DataFormatter();

            for (int s = 0; s < sheetCount; s++)
            {
                Sheet sheet = workbook.getSheetAt(s);
                String sheetName = sheet.getSheetName();


                List<List<String>> sampleRows = new ArrayList<>();
                for (int r = 0; r < Math.min(sheet.getLastRowNum() + 1, 12); r++)
                {
                    Row row = sheet.getRow(r);
                    if (row == null) continue;
                    List<String> cells = new ArrayList<>();
                    for (int c = 0; c < Math.max(row.getLastCellNum(), 0); c++)
                    {
                        Cell cell = row.getCell(c, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
                        cells.add(cell == null ? "" : formatter.formatCellValue(cell).trim());
                    }
                    if (cells.stream().anyMatch(v -> !v.isEmpty())) sampleRows.add(cells);
                }

                WorkbookTemplateDetector.DetectionResult detected = detector.detect(sheetName, sampleRows);
                Map<Integer, ColumnMapping> colMap = detected.columnIndexMap();
                int headerIdx = detected.headerRowIndex();

                int lastRow = sheet.getLastRowNum();
                for (int r = headerIdx + 1; r <= lastRow; r++)
                {
                    Row row = sheet.getRow(r);
                    if (row == null) continue;

                    List<String> values = new ArrayList<>();
                    int lastCol = Math.max(row.getLastCellNum(), 0);
                    for (int c = 0; c < lastCol; c++)
                    {
                        Cell cell = row.getCell(c, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
                        String val = cell == null ? "" : formatter.formatCellValue(cell).trim();

                        val = sanitizeFormula(val);
                        values.add(val);
                    }

                    if (values.stream().allMatch(String::isEmpty)) continue;

                    totalRows++;


                    Map<ColumnMapping, String> mapped = new EnumMap<>(ColumnMapping.class);
                    Map<String, String> unmapped = new LinkedHashMap<>();

                    for (int c = 0; c < values.size(); c++)
                    {
                        String val = values.get(c);
                        ColumnMapping cm = colMap.getOrDefault(c, ColumnMapping.UNMAPPED);
                        boolean persisted = PERSISTED_MAPPINGS.contains(cm) && !mapped.containsKey(cm);
                        if (persisted)
                        {
                            mapped.put(cm, val);
                        }
                        else if (!val.isEmpty())
                        {


                            String headerName = c < detected.detectedHeaders().size() ? detected.detectedHeaders().get(c) : "Column_" + (c + 1);
                            unmapped.put(headerName, val);
                        }
                    }

                    String rawCompany = mapped.get(ColumnMapping.COMPANY_NAME);
                    String rawCountry = mapped.get(ColumnMapping.COUNTRY);
                    String rawCity = mapped.get(ColumnMapping.CITY);
                    String rawContact = mapped.get(ColumnMapping.CONTACT_PERSON);
                    String rawRole = mapped.get(ColumnMapping.JOB_TITLE_ROLE);
                    String rawEmail = mapped.get(ColumnMapping.EMAIL_ADDRESS);
                    String rawPhone = mapped.get(ColumnMapping.PHONE_NUMBER);
                    String rawChannel = mapped.get(ColumnMapping.COMM_CHANNEL);
                    String rawDirectory = mapped.get(ColumnMapping.DIRECTORY_NAME);
                    String rawStrengths = mapped.get(ColumnMapping.STRENGTHS_SERVICES);
                    String rawRoutes = mapped.get(ColumnMapping.ROUTES_LANES);

                    if (normalizer.isPlaceholder(rawCompany))
                    {
                        rejectedRows++;
                        stageRow(batchId, batch.fileName(), sheetName, r + 1, detected.template().name(),
                            rawCompany, rawCountry, rawCity, rawContact, rawRole, rawEmail, rawPhone,
                            rawChannel, rawDirectory, rawStrengths, rawRoutes, "REJECTED",
                            List.of("Missing company name"), null, unmapped);
                        continue;
                    }

                    PartnerNormalizationService.NormalizedCountry nc = normalizer.normalizeCountry(rawCountry, rawCity, sheetName);
                    String normName = normalizer.normalizeCompanyName(rawCompany);
                    List<String> emails = normalizer.extractEmails(rawEmail);
                    String cleanPhone = normalizer.cleanPhone(rawPhone);

                    List<String> validationErrors = new ArrayList<>();
                    if (emails.isEmpty() && rawEmail != null && !normalizer.isPlaceholder(rawEmail))
                    {
                        validationErrors.add("Unrecognized or malformed email format: " + rawEmail);
                    }
                    if (cleanPhone == null && rawPhone != null && !normalizer.isPlaceholder(rawPhone))
                    {
                        validationErrors.add("Phone number had non-standard formatting: " + rawPhone);
                    }

                    String status = validationErrors.isEmpty() ? "VALID" : "FLAGGED";
                    if ("VALID".equals(status)) validRows++;
                    else flaggedRows++;


                    Optional<PartnerDuplicateDetector.DuplicateMatch> dupMatch = duplicateDetector.evaluateCandidate(
                        rawCompany, normName, nc.code(), emails.isEmpty() ? null : emails.get(0), cleanPhone, existingPartners
                    );

                    UUID partnerId;
                    if (dupMatch.isPresent() && dupMatch.get().similarityScore() >= 90.0)
                    {
                        partnerId = dupMatch.get().candidatePartnerId();

                        db.update("UPDATE logistics_partners SET total_source_occurrences = total_source_occurrences + 1, updated_at = now() WHERE id = ?", partnerId);
                    }
                    else
                    {
                        partnerId = insertLogisticsPartner(rawCompany, normName, nc, rawCity, cleanPhone, emails.isEmpty() ? null : emails.get(0), actor);
                        existingPartners.add(new PartnerDuplicateDetector.ExistingPartnerSummary(
                            partnerId, rawCompany, normName, nc.code(), emails.isEmpty() ? null : emails.get(0), cleanPhone
                        ));


                        if (dupMatch.isPresent())
                        {
                            recordDuplicateReview(partnerId, dupMatch.get(), actor);
                        }
                    }


                    UUID sourceRowId = stageRow(batchId, batch.fileName(), sheetName, r + 1, detected.template().name(),
                        rawCompany, rawCountry, rawCity, rawContact, rawRole, rawEmail, rawPhone,
                        rawChannel, rawDirectory, rawStrengths, rawRoutes, status,
                        validationErrors, partnerId, unmapped);


                    if (!normalizer.isPlaceholder(rawContact) || !emails.isEmpty() || cleanPhone != null)
                    {
                        insertContact(partnerId, rawContact, rawRole, emails.isEmpty() ? null : emails.get(0), cleanPhone, rawChannel, sourceRowId);
                    }


                    if (!normalizer.isPlaceholder(rawStrengths))
                    {
                        insertCapability(partnerId, rawStrengths, sourceRowId);
                    }


                    if (!normalizer.isPlaceholder(rawRoutes))
                    {
                        insertRoute(partnerId, rawRoutes, sourceRowId);
                    }


                    if (!normalizer.isPlaceholder(rawDirectory))
                    {
                        insertDirectory(partnerId, rawDirectory, sourceRowId);
                    }
                }
            }

            java.time.OffsetDateTime completed = JdbcTime.nowUtc();
            String finalStatus = rejectedRows > 0 && validRows == 0 ? "FAILED" : "COMPLETED";

            db.update("""
                UPDATE partner_import_batches
                SET total_sheets = ?, total_rows = ?, processed_rows = ?, valid_rows = ?,
                    flagged_rows = ?, rejected_rows = ?, status = ?, completed_at = ?, updated_at = ?
                WHERE id = ?
                """,
                sheetCount, totalRows, totalRows, validRows, flaggedRows, rejectedRows, finalStatus, completed, completed, batchId
            );

            audit.record(actor, "partner.intelligence.batch.complete", "partner_import_batch", batchId.toString(), "COMPLETED");

            return getBatch(batchId);
        }
        catch (java.io.IOException e)
        {
            throw new java.io.UncheckedIOException(e);
        }
    }

    public ImportBatchInfo getBatch(UUID batchId)
    {
        List<ImportBatchInfo> rows = db.query(
            "SELECT * FROM partner_import_batches WHERE id = ?",
            this::mapBatch, batchId
        );
        if (rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND, "Batch not found: " + batchId);
        return rows.get(0);
    }

    public List<ImportBatchInfo> listBatches()
    {
        return db.query(
            "SELECT * FROM partner_import_batches ORDER BY created_at DESC LIMIT 50",
            this::mapBatch
        );
    }

    private ImportBatchInfo mapBatch(ResultSet rs, int rowNum) throws SQLException
    {
        return new ImportBatchInfo(
            rs.getObject("id", UUID.class),
            rs.getString("file_name"),
            rs.getString("file_checksum"),
            rs.getLong("file_size_bytes"),
            rs.getInt("total_sheets"),
            rs.getInt("total_rows"),
            rs.getInt("processed_rows"),
            rs.getInt("valid_rows"),
            rs.getInt("flagged_rows"),
            rs.getInt("rejected_rows"),
            rs.getString("status"),
            rs.getString("uploaded_by"),
            rs.getString("error_message"),
            JdbcTime.instant(rs.getObject("started_at", java.time.OffsetDateTime.class)),
            JdbcTime.instant(rs.getObject("completed_at", java.time.OffsetDateTime.class)),
            JdbcTime.instant(rs.getObject("created_at", java.time.OffsetDateTime.class))
        );
    }

    private UUID stageRow(
        UUID batchId, String fileName, String sheetName, int rowNum, String template,
        String company, String country, String city, String contact, String role,
        String email, String phone, String channel, String directory, String strengths,
        String routes, String validationStatus, List<String> errors, UUID partnerId,
        Map<String, String> unmapped
    )
    {
        UUID id = UUID.randomUUID();
        String sourceHash = calculateSha256((fileName + "#" + sheetName + "#" + rowNum + "#" + company).getBytes());

        db.update("""
            INSERT INTO partner_import_source_rows (
                id, batch_id, file_name, sheet_name, row_number, template_type, source_hash,
                company_raw, country_raw, city_raw, contact_person_raw, role_raw,
                email_raw, phone_raw, channel_raw, directory_raw, strengths_raw, routes_raw,
                validation_status, validation_errors, normalized_partner_id, unmapped_data, created_at
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?,
                ?, ?::jsonb, ?, ?::jsonb, now()
            )
            """,
            id, batchId, fileName, sheetName, rowNum, template, sourceHash,
            company, country, city, contact, role,
            email, phone, channel, directory, strengths, routes,
            validationStatus, toJsonArray(errors), partnerId, toJsonObject(unmapped)
        );

        return id;
    }

    private UUID insertLogisticsPartner(
        String companyName, String normalizedName, PartnerNormalizationService.NormalizedCountry country,
        String city, String phone, String email, String creator
    )
    {
        UUID id = UUID.randomUUID();
        String ref = partnerReference(id);

        db.update("""
            INSERT INTO logistics_partners (
                id, reference, company_name, company_name_normalized, country_code, country_name,
                source_region, city, primary_phone, primary_email, verification_status,
                outreach_status, total_source_occurrences, confidence_score, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNVERIFIED', 'DO_NOT_CONTACT', 1, 50.00, ?, now(), now())
            """,
            id, ref, companyName, normalizedName, country.code(), country.name(),
            country.region(), normalizer.cleanText(city), phone, email, creator
        );

        return id;
    }

    private void insertContact(UUID partnerId, String name, String title, String email, String phone, String channel, UUID sourceRowId)
    {
        UUID id = UUID.randomUUID();
        String cleanName = normalizer.cleanText(name);
        if (cleanName == null) cleanName = "Contact Representative";

        db.update("""
            INSERT INTO partner_contacts (
                id, partner_id, full_name, position_title, email, phone,
                communication_channel, is_primary, consent_status, source_row_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, false, 'UNKNOWN', ?, now(), now())
            """,
            id, partnerId, cleanName, normalizer.cleanText(title), email, phone, normalizer.cleanText(channel), sourceRowId
        );
    }

    private void insertCapability(UUID partnerId, String desc, UUID sourceRowId)
    {
        UUID id = UUID.randomUUID();
        String cleanDesc = normalizer.cleanText(desc);
        if (cleanDesc == null) return;

        String capType = "GENERAL_FORWARDING";
        String lower = cleanDesc.toLowerCase(Locale.ROOT);
        if (lower.contains("air")) capType = "AIR_FREIGHT";
        else if (lower.contains("sea") || lower.contains("ocean") || lower.contains("fcl")) capType = "OCEAN_FREIGHT";
        else if (lower.contains("rail")) capType = "RAIL_FREIGHT";
        else if (lower.contains("dg") || lower.contains("hazard")) capType = "DG_CARGO";
        else if (lower.contains("warehouse")) capType = "WAREHOUSING";

        db.update("""
            INSERT INTO partner_capabilities (
                id, partner_id, capability_type, description, source_row_id, created_at
            ) VALUES (?, ?, ?, ?, ?, now())
            ON CONFLICT (partner_id, capability_type) DO UPDATE SET description = EXCLUDED.description
            """,
            id, partnerId, capType, cleanDesc, sourceRowId
        );
    }

    private void insertRoute(UUID partnerId, String routesText, UUID sourceRowId)
    {
        UUID id = UUID.randomUUID();
        String cleanRoutes = normalizer.cleanText(routesText);
        if (cleanRoutes == null) return;

        String origin = "Global / Origin Desk";
        String dest = "Global / Destination Desk";
        if (cleanRoutes.contains("->") || cleanRoutes.contains("→") || cleanRoutes.contains("-"))
        {
            String[] parts = cleanRoutes.split("(->|→|-)", 2);
            if (parts.length >= 2)
            {
                origin = parts[0].trim();
                dest = parts[1].trim();
            }
        }

        db.update("""
            INSERT INTO partner_freight_routes (
                id, partner_id, origin_raw, destination_raw, transport_mode, source_row_id, created_at
            ) VALUES (?, ?, ?, ?, 'MULTIMODAL', ?, now())
            """,
            id, partnerId, origin, dest, sourceRowId
        );
    }

    private void insertDirectory(UUID partnerId, String directoryName, UUID sourceRowId)
    {
        UUID id = UUID.randomUUID();
        String cleanDir = normalizer.cleanText(directoryName);
        if (cleanDir == null) return;

        db.update("""
            INSERT INTO partner_network_directories (
                id, partner_id, directory_name, source_row_id, created_at
            ) VALUES (?, ?, ?, ?, now())
            ON CONFLICT (partner_id, directory_name) DO NOTHING
            """,
            id, partnerId, cleanDir, sourceRowId
        );
    }

    private void recordDuplicateReview(UUID targetPartnerId, PartnerDuplicateDetector.DuplicateMatch match, String actor)
    {
        UUID id = UUID.randomUUID();
        db.update("""
            INSERT INTO partner_duplicate_reviews (
                id, target_partner_id, candidate_partner_id, similarity_score,
                match_reasons, status, created_at
            ) VALUES (?, ?, ?, ?, ?::jsonb, 'PENDING', now())
            """,
            id, targetPartnerId, match.candidatePartnerId(), match.similarityScore(), toJsonArray(match.matchReasons())
        );
    }

    private List<PartnerDuplicateDetector.ExistingPartnerSummary> loadExistingPartners()
    {
        return db.query("""
            SELECT id, company_name, company_name_normalized, country_code, primary_email, primary_phone
            FROM logistics_partners
            LIMIT 5000
            """,
            (rs, i) -> new PartnerDuplicateDetector.ExistingPartnerSummary(
                rs.getObject("id", UUID.class),
                rs.getString("company_name"),
                rs.getString("company_name_normalized"),
                rs.getString("country_code"),
                rs.getString("primary_email"),
                rs.getString("primary_phone")
            )
        );
    }

    private String sanitizeFormula(String val)
    {
        if (val == null || val.isEmpty()) return val;
        char first = val.charAt(0);
        if (first == '=' || first == '+' || first == '-' || first == '@')
        {
            return "'" + val;
        }
        return val;
    }

    private String calculateSha256(byte[] data)
    {
        try
        {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(data);
            StringBuilder hex = new StringBuilder();
            for (byte b : hash)
            {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        }
        catch (NoSuchAlgorithmException e)
        {
            throw new RuntimeException("SHA-256 unavailable", e);
        }
    }

    private String toJsonArray(List<String> list)
    {
        return JsonText.array(list);
    }

    private String toJsonObject(Map<String, String> map)
    {
        return JsonText.object(map);
    }

    /** Collision-resistant reference derived from the random partner UUID (fits varchar(32)). */
    static String partnerReference(UUID id)
    {
        return "LP-" + id.toString().replace("-", "").substring(0, 16).toUpperCase(Locale.ROOT);
    }

    private static Object[] prepend(Object first, List<?> rest)
    {
        Object[] args = new Object[rest.size() + 1];
        args[0] = first;
        for (int i = 0; i < rest.size(); i++) args[i + 1] = rest.get(i);
        return args;
    }

    private static String truncate(String value, int max)
    {
        if (value == null) return "";
        return value.length() <= max ? value : value.substring(0, max);
    }
}
