package com.shl.operations.partnerintelligence;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/**
 * Service for partner directory queries, faceted search, partner profiles,
 * and high-level partner intelligence metrics.
 */
@Service
public class PartnerDirectoryService
{
    private final JdbcTemplate db;

    public record PartnerSummary(
        UUID id,
        String reference,
        String companyName,
        String countryCode,
        String countryName,
        String sourceRegion,
        String city,
        String primaryEmail,
        String primaryPhone,
        String verificationStatus,
        int totalSourceOccurrences,
        double confidenceScore,
        Instant createdAt
    )
    {
    }

    public record ContactDto(
        UUID id,
        String fullName,
        String positionTitle,
        String email,
        String phone,
        String communicationChannel,
        boolean isPrimary,
        String consentStatus
    )
    {
    }

    public record CapabilityDto(
        UUID id,
        String capabilityType,
        String description
    )
    {
    }

    public record RouteDto(
        UUID id,
        String origin,
        String destination,
        String transportMode
    )
    {
    }

    public record DirectoryDto(
        UUID id,
        String directoryName
    )
    {
    }

    public record SourceRowEvidenceDto(
        UUID id,
        String fileName,
        String sheetName,
        int rowNumber,
        String templateType,
        String companyRaw,
        String countryRaw,
        String contactPersonRaw,
        String emailRaw,
        String validationStatus,
        Instant createdAt
    )
    {
    }

    public record PartnerDetail(
        UUID id,
        String reference,
        String companyName,
        String countryCode,
        String countryName,
        String sourceRegion,
        String city,
        String website,
        String primaryEmail,
        String primaryPhone,
        String verificationStatus,
        String outreachStatus,
        String internalNotes,
        UUID businessEntityId,
        String businessEntityReference,
        int totalSourceOccurrences,
        double confidenceScore,
        List<ContactDto> contacts,
        List<CapabilityDto> capabilities,
        List<RouteDto> routes,
        List<DirectoryDto> directories,
        List<SourceRowEvidenceDto> sourceEvidence,
        Instant createdAt,
        Instant updatedAt
    )
    {
    }

    public record OverviewMetrics(
        long totalSourceRows,
        long countryCoverageCount,
        long totalPartners,
        long verifiedPartners,
        long pendingDuplicateReviews,
        long activeImportBatches,
        List<Map<String, Object>> regionBreakdown,
        List<Map<String, Object>> topCountries
    )
    {
    }

    public PartnerDirectoryService(JdbcTemplate db)
    {
        this.db = db;
    }

    public OverviewMetrics getOverviewMetrics()
    {
        long totalRows = Objects.requireNonNullElse(
            db.queryForObject("SELECT count(*) FROM partner_import_source_rows", Long.class), 0L
        );
        long countries = Objects.requireNonNullElse(
            db.queryForObject("SELECT count(DISTINCT country_code) FROM logistics_partners WHERE country_code IS NOT NULL", Long.class), 0L
        );
        long totalPartners = Objects.requireNonNullElse(
            db.queryForObject("SELECT count(*) FROM logistics_partners", Long.class), 0L
        );
        long verified = Objects.requireNonNullElse(
            db.queryForObject("SELECT count(*) FROM logistics_partners WHERE verification_status IN ('VETTED', 'REPUTABLE_PARTNER')", Long.class), 0L
        );
        long pendingReviews = Objects.requireNonNullElse(
            db.queryForObject("SELECT count(*) FROM partner_duplicate_reviews WHERE status = 'PENDING'", Long.class), 0L
        );
        long activeBatches = Objects.requireNonNullElse(
            db.queryForObject("SELECT count(*) FROM partner_import_batches WHERE status IN ('PENDING', 'PARSING', 'STAGED', 'NORMALIZING')", Long.class), 0L
        );

        List<Map<String, Object>> regions = db.queryForList("""
            SELECT coalesce(source_region, 'Other') AS region, count(*) AS count
            FROM logistics_partners
            GROUP BY source_region
            ORDER BY count DESC
            LIMIT 8
            """);

        List<Map<String, Object>> topCountries = db.queryForList("""
            SELECT coalesce(country_name, country_code, 'Unknown') AS country, count(*) AS count
            FROM logistics_partners
            GROUP BY country_name, country_code
            ORDER BY count DESC
            LIMIT 8
            """);

        return new OverviewMetrics(totalRows, countries, totalPartners, verified, pendingReviews, activeBatches, regions, topCountries);
    }

    public Map<String, Object> searchPartners(
        String query, String country, String region, String verificationStatus, int page, int size
    )
    {
        StringBuilder where = new StringBuilder(" WHERE 1=1 ");
        List<Object> args = new ArrayList<>();

        if (query != null && !query.trim().isEmpty())
        {
            where.append(" AND (lower(company_name) LIKE ? OR lower(city) LIKE ? OR lower(primary_email) LIKE ?) ");
            String q = "%" + query.trim().toLowerCase(Locale.ROOT) + "%";
            args.add(q);
            args.add(q);
            args.add(q);
        }

        if (country != null && !country.trim().isEmpty() && !"ALL".equalsIgnoreCase(country))
        {
            where.append(" AND country_code = ? ");
            args.add(country.trim().toUpperCase(Locale.ROOT));
        }

        if (region != null && !region.trim().isEmpty() && !"ALL".equalsIgnoreCase(region))
        {
            where.append(" AND source_region = ? ");
            args.add(region.trim());
        }

        if (verificationStatus != null && !verificationStatus.trim().isEmpty() && !"ALL".equalsIgnoreCase(verificationStatus))
        {
            where.append(" AND verification_status = ? ");
            args.add(verificationStatus.trim().toUpperCase(Locale.ROOT));
        }

        String countSql = "SELECT count(*) FROM logistics_partners " + where;
        long totalElements = Objects.requireNonNullElse(db.queryForObject(countSql, Long.class, args.toArray()), 0L);

        int offset = Math.max(0, page) * Math.max(1, size);
        String dataSql = "SELECT * FROM logistics_partners " + where + " ORDER BY created_at DESC LIMIT ? OFFSET ?";
        args.add(size);
        args.add(offset);

        List<PartnerSummary> partners = db.query(dataSql, this::mapPartnerSummary, args.toArray());

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("content", partners);
        response.put("totalElements", totalElements);
        response.put("totalPages", (int) Math.ceil((double) totalElements / size));
        response.put("page", page);
        response.put("size", size);
        return response;
    }

    public PartnerDetail getPartnerDetail(UUID partnerId)
    {
        List<PartnerDetail> list = db.query(
            "SELECT * FROM logistics_partners WHERE id = ?",
            (rs, i) -> mapPartnerDetailBase(rs),
            partnerId
        );
        if (list.isEmpty()) throw new ResponseStatusException(NOT_FOUND, "Partner not found: " + partnerId);

        PartnerDetail base = list.get(0);

        List<ContactDto> contacts = db.query("""
            SELECT id, full_name, position_title, email, phone, communication_channel, is_primary, consent_status
            FROM partner_contacts WHERE partner_id = ? ORDER BY is_primary DESC, created_at ASC
            """,
            (rs, i) -> new ContactDto(
                rs.getObject("id", UUID.class),
                rs.getString("full_name"),
                rs.getString("position_title"),
                rs.getString("email"),
                rs.getString("phone"),
                rs.getString("communication_channel"),
                rs.getBoolean("is_primary"),
                rs.getString("consent_status")
            ),
            partnerId
        );

        List<CapabilityDto> capabilities = db.query("""
            SELECT id, capability_type, description FROM partner_capabilities WHERE partner_id = ?
            """,
            (rs, i) -> new CapabilityDto(
                rs.getObject("id", UUID.class),
                rs.getString("capability_type"),
                rs.getString("description")
            ),
            partnerId
        );

        List<RouteDto> routes = db.query("""
            SELECT id, origin_raw, destination_raw, transport_mode FROM partner_freight_routes WHERE partner_id = ?
            """,
            (rs, i) -> new RouteDto(
                rs.getObject("id", UUID.class),
                rs.getString("origin_raw"),
                rs.getString("destination_raw"),
                rs.getString("transport_mode")
            ),
            partnerId
        );

        List<DirectoryDto> directories = db.query("""
            SELECT id, directory_name FROM partner_network_directories WHERE partner_id = ?
            """,
            (rs, i) -> new DirectoryDto(
                rs.getObject("id", UUID.class),
                rs.getString("directory_name")
            ),
            partnerId
        );

        List<SourceRowEvidenceDto> evidence = db.query("""
            SELECT id, file_name, sheet_name, row_number, template_type, company_raw, country_raw,
                   contact_person_raw, email_raw, validation_status, created_at
            FROM partner_import_source_rows WHERE normalized_partner_id = ? ORDER BY created_at DESC LIMIT 10
            """,
            (rs, i) -> new SourceRowEvidenceDto(
                rs.getObject("id", UUID.class),
                rs.getString("file_name"),
                rs.getString("sheet_name"),
                rs.getInt("row_number"),
                rs.getString("template_type"),
                rs.getString("company_raw"),
                rs.getString("country_raw"),
                rs.getString("contact_person_raw"),
                rs.getString("email_raw"),
                rs.getString("validation_status"),
                JdbcTime.instant(rs.getObject("created_at", java.time.OffsetDateTime.class))
            ),
            partnerId
        );

        return new PartnerDetail(
            base.id(), base.reference(), base.companyName(), base.countryCode(), base.countryName(),
            base.sourceRegion(), base.city(), base.website(), base.primaryEmail(), base.primaryPhone(),
            base.verificationStatus(), base.outreachStatus(), base.internalNotes(),
            base.businessEntityId(), base.businessEntityReference(),
            base.totalSourceOccurrences(),
            base.confidenceScore(), contacts, capabilities, routes, directories, evidence, base.createdAt(), base.updatedAt()
        );
    }

    private PartnerSummary mapPartnerSummary(ResultSet rs, int i) throws SQLException
    {
        return new PartnerSummary(
            rs.getObject("id", UUID.class),
            rs.getString("reference"),
            rs.getString("company_name"),
            rs.getString("country_code"),
            rs.getString("country_name"),
            rs.getString("source_region"),
            rs.getString("city"),
            rs.getString("primary_email"),
            rs.getString("primary_phone"),
            rs.getString("verification_status"),
            rs.getInt("total_source_occurrences"),
            rs.getDouble("confidence_score"),
            JdbcTime.instant(rs.getObject("created_at", java.time.OffsetDateTime.class))
        );
    }

    private PartnerDetail mapPartnerDetailBase(ResultSet rs) throws SQLException
    {
        UUID entityId = rs.getObject("business_entity_id", UUID.class);
        String entityRef = null;
        if (entityId != null)
        {
            try
            {
                entityRef = db.queryForObject("SELECT reference FROM business_entities WHERE id = ?", String.class, entityId);
            }
            catch (Exception ignored)
            {
            }
        }

        return new PartnerDetail(
            rs.getObject("id", UUID.class),
            rs.getString("reference"),
            rs.getString("company_name"),
            rs.getString("country_code"),
            rs.getString("country_name"),
            rs.getString("source_region"),
            rs.getString("city"),
            rs.getString("website"),
            rs.getString("primary_email"),
            rs.getString("primary_phone"),
            rs.getString("verification_status"),
            rs.getString("outreach_status"),
            rs.getString("internal_notes"),
            entityId,
            entityRef,
            rs.getInt("total_source_occurrences"),
            rs.getDouble("confidence_score"),
            List.of(), List.of(), List.of(), List.of(), List.of(),
            JdbcTime.instant(rs.getObject("created_at", java.time.OffsetDateTime.class)),
            JdbcTime.instant(rs.getObject("updated_at", java.time.OffsetDateTime.class))
        );
    }
}
