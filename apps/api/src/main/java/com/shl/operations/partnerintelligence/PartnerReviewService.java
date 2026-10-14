package com.shl.operations.partnerintelligence;

import com.shl.operations.enterprise.AuditService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;

import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.NOT_FOUND;

/**
 * Service for authorized human-in-the-loop duplicate review decisions
 * and partner verification status workflow.
 */
@Service
public class PartnerReviewService
{
    private final JdbcTemplate db;
    private final AuditService audit;

    public record DuplicateReviewItem(
        UUID id,
        UUID targetPartnerId,
        String targetCompanyName,
        String targetCountry,
        UUID candidatePartnerId,
        String candidateCompanyName,
        String candidateCountry,
        double similarityScore,
        String matchReasonsJson,
        String status,
        String reviewedBy,
        String decisionNotes,
        Instant decisionAt,
        Instant createdAt
    )
    {
    }

    public PartnerReviewService(JdbcTemplate db, AuditService audit)
    {
        this.db = db;
        this.audit = audit;
    }

    public List<DuplicateReviewItem> listPendingReviews()
    {
        return db.query("""
            SELECT r.id, r.target_partner_id, p1.company_name AS target_name, p1.country_name AS target_country,
                   r.candidate_partner_id, p2.company_name AS candidate_name, p2.country_name AS candidate_country,
                   r.similarity_score, r.match_reasons::text AS match_reasons, r.status,
                   r.reviewed_by, r.decision_notes, r.decision_at, r.created_at
            FROM partner_duplicate_reviews r
            JOIN logistics_partners p1 ON p1.id = r.target_partner_id
            LEFT JOIN logistics_partners p2 ON p2.id = r.candidate_partner_id
            WHERE r.status = 'PENDING'
            ORDER BY r.similarity_score DESC, r.created_at ASC
            LIMIT 50
            """,
            this::mapReviewItem
        );
    }

    @Transactional
    public void decideReview(UUID reviewId, String decision, String notes, String reviewer)
    {
        List<DuplicateReviewItem> rows = db.query("""
            SELECT r.id, r.target_partner_id, '' AS target_name, '' AS target_country,
                   r.candidate_partner_id, '' AS candidate_name, '' AS candidate_country,
                   r.similarity_score, r.match_reasons::text AS match_reasons, r.status,
                   r.reviewed_by, r.decision_notes, r.decision_at, r.created_at
            FROM partner_duplicate_reviews r WHERE r.id = ?
            """,
            this::mapReviewItem, reviewId
        );

        if (rows.isEmpty()) throw new ResponseStatusException(NOT_FOUND, "Review not found: " + reviewId);
        DuplicateReviewItem review = rows.get(0);

        if (!"PENDING".equals(review.status()))
        {
            throw new ResponseStatusException(BAD_REQUEST, "Review has already been decided: " + review.status());
        }

        String dec = decision.toUpperCase(Locale.ROOT);
        if (!Set.of("MERGE", "SEPARATE_CONFIRMED", "DISMISSED").contains(dec))
        {
            throw new ResponseStatusException(BAD_REQUEST, "Invalid decision: " + decision);
        }

        java.time.OffsetDateTime now = JdbcTime.nowUtc();

        if ("MERGE".equals(dec))
        {
            if (review.candidatePartnerId() != null)
            {

                db.update("UPDATE partner_contacts SET partner_id = ? WHERE partner_id = ?", review.targetPartnerId(), review.candidatePartnerId());
                db.update("UPDATE partner_freight_routes SET partner_id = ? WHERE partner_id = ?", review.targetPartnerId(), review.candidatePartnerId());
                db.update("UPDATE partner_import_source_rows SET normalized_partner_id = ? WHERE normalized_partner_id = ?", review.targetPartnerId(), review.candidatePartnerId());


                db.update("""
                    UPDATE logistics_partners
                    SET total_source_occurrences = total_source_occurrences + (SELECT coalesce(total_source_occurrences, 1) FROM logistics_partners WHERE id = ?),
                        updated_at = now()
                    WHERE id = ?
                    """,
                    review.candidatePartnerId(), review.targetPartnerId()
                );


                db.update("UPDATE logistics_partners SET verification_status = 'INACTIVE', internal_notes = 'Merged into partner " + review.targetPartnerId() + "', updated_at = now() WHERE id = ?", review.candidatePartnerId());
            }
        }

        db.update("""
            UPDATE partner_duplicate_reviews
            SET status = ?, reviewed_by = ?, decision_notes = ?, decision_at = ?
            WHERE id = ?
            """,
            dec, reviewer, notes, now, reviewId
        );

        audit.record(reviewer, "partner.intelligence.duplicate." + dec.toLowerCase(Locale.ROOT), "partner_duplicate_reviews", reviewId.toString(), dec);
    }

    @Transactional
    public void updateVerification(UUID partnerId, String newStatus, String notes, String reviewer)
    {
        String st = newStatus.toUpperCase(Locale.ROOT);
        if (!Set.of("UNVERIFIED", "CONTACTED", "VETTED", "REPUTABLE_PARTNER", "REJECTED", "INACTIVE").contains(st))
        {
            throw new ResponseStatusException(BAD_REQUEST, "Invalid verification status: " + newStatus);
        }

        int updated = db.update("""
            UPDATE logistics_partners
            SET verification_status = ?, internal_notes = coalesce(?, internal_notes), updated_at = now()
            WHERE id = ?
            """,
            st, notes, partnerId
        );

        if (updated == 0) throw new ResponseStatusException(NOT_FOUND, "Partner not found: " + partnerId);

        audit.record(reviewer, "partner.intelligence.verify", "logistics_partners", partnerId.toString(), st);
    }

    public record LinkedEntityResult(
        UUID partnerId,
        UUID businessEntityId,
        String entityReference,
        String legalName,
        String kind,
        boolean createdNew
    )
    {
    }

    @Transactional
    public LinkedEntityResult linkBusinessEntity(UUID partnerId, String entityKind, String actor)
    {
        var partnerRows = db.query("""
            SELECT id, company_name, country_code, city, website, primary_phone, primary_email, business_entity_id
            FROM logistics_partners
            WHERE id = ?
            """,
            (rs, i) -> Map.<String, Object>of(
                "id", rs.getObject("id", UUID.class),
                "name", rs.getString("company_name"),
                "country", rs.getString("country_code") != null ? rs.getString("country_code") : "XX",
                "city", rs.getString("city") != null ? rs.getString("city") : "",
                "website", rs.getString("website") != null ? rs.getString("website") : "",
                "phone", rs.getString("primary_phone") != null ? rs.getString("primary_phone") : "",
                "email", rs.getString("primary_email") != null ? rs.getString("primary_email") : "",
                "entityId", rs.getObject("business_entity_id") != null ? rs.getObject("business_entity_id", UUID.class).toString() : ""
            ),
            partnerId
        );

        if (partnerRows.isEmpty())
        {
            throw new ResponseStatusException(NOT_FOUND, "Partner not found: " + partnerId);
        }

        Map<String, Object> p = partnerRows.get(0);
        String existingEntityIdStr = (String) p.get("entityId");
        if (existingEntityIdStr != null && !existingEntityIdStr.isBlank())
        {
            UUID existingEntityId = UUID.fromString(existingEntityIdStr);
            String existingRef = db.queryForObject(
                "SELECT reference FROM business_entities WHERE id = ?",
                String.class,
                existingEntityId
            );
            return new LinkedEntityResult(partnerId, existingEntityId, existingRef, (String) p.get("name"), "PARTNER", false);
        }

        String kind = (entityKind != null && (entityKind.equalsIgnoreCase("SUPPLIER") || entityKind.equalsIgnoreCase("PARTNER")))
            ? entityKind.toUpperCase(Locale.ROOT)
            : "PARTNER";

        UUID entityId = UUID.randomUUID();
        String hexSuffix = UUID.randomUUID().toString().replace("-", "").substring(0, 6).toUpperCase(Locale.ROOT);
        String ref = "ENT-PRT-" + hexSuffix;
        String rawName = (String) p.get("name");
        String legalName = rawName.length() > 180 ? rawName.substring(0, 180) : rawName;
        String countryCode = (String) p.get("country");
        if (countryCode == null || countryCode.length() != 2 || !countryCode.matches("^[A-Z]{2}$"))
        {
            countryCode = "SG";
        }

        db.update("""
            INSERT INTO business_entities (
                id, reference, kind, legal_name, branch_name, country_code, city, website, status, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'Global Logistics Hub', ?, ?, ?, 'ACTIVE', ?, now(), now())
            """,
            entityId, ref, kind, legalName, countryCode,
            p.get("city"), p.get("website"), actor
        );

        String email = (String) p.get("email");
        String phone = (String) p.get("phone");
        if (!email.isBlank() || !phone.isBlank())
        {
            UUID contactId = UUID.randomUUID();
            db.update("""
                INSERT INTO business_entity_contacts (
                    id, entity_id, full_name, position_title, contact_role, email, phone, is_primary, active, created_by, created_at, updated_at
                ) VALUES (?, ?, ?, 'Operations Liaison', 'LOGISTICS', ?, ?, true, true, ?, now(), now())
                """,
                contactId, entityId, legalName + " Desk",
                email.isBlank() ? null : (email.length() > 240 ? email.substring(0, 240) : email),
                phone.isBlank() ? null : (phone.length() > 60 ? phone.substring(0, 60) : phone),
                actor
            );
        }

        db.update("""
            UPDATE logistics_partners
            SET business_entity_id = ?, verification_status = 'REPUTABLE_PARTNER', updated_at = now()
            WHERE id = ?
            """,
            entityId, partnerId
        );

        audit.record(actor, "partner.intelligence.link_entity", "logistics_partners", partnerId.toString(), ref);

        return new LinkedEntityResult(partnerId, entityId, ref, legalName, kind, true);
    }

    private DuplicateReviewItem mapReviewItem(ResultSet rs, int i) throws SQLException
    {
        return new DuplicateReviewItem(
            rs.getObject("id", UUID.class),
            rs.getObject("target_partner_id", UUID.class),
            rs.getString("target_name"),
            rs.getString("target_country"),
            rs.getObject("candidate_partner_id", UUID.class),
            rs.getString("candidate_name"),
            rs.getString("candidate_country"),
            rs.getDouble("similarity_score"),
            rs.getString("match_reasons"),
            rs.getString("status"),
            rs.getString("reviewed_by"),
            rs.getString("decision_notes"),
            JdbcTime.instant(rs.getObject("decision_at", java.time.OffsetDateTime.class)),
            JdbcTime.instant(rs.getObject("created_at", java.time.OffsetDateTime.class))
        );
    }
}
