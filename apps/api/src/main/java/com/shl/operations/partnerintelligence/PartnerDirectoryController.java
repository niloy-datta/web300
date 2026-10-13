package com.shl.operations.partnerintelligence;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Controller for partner directory search, profile retrieval, duplicate reviews,
 * and verification workflows.
 */
@RestController
@RequestMapping("/api/partner-intelligence")
public class PartnerDirectoryController
{
    private final PartnerDirectoryService directoryService;
    private final PartnerReviewService reviewService;

    public record DecisionRequest(String decision, String notes)
    {
    }
    public record VerificationRequest(String status, String notes)
    {
    }

    public PartnerDirectoryController(
        PartnerDirectoryService directoryService,
        PartnerReviewService reviewService
    )
    {
        this.directoryService = directoryService;
        this.reviewService = reviewService;
    }

    @GetMapping("/overview")
    @PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT', 'BD', 'SOURCING', 'LOGISTICS')")
    public PartnerDirectoryService.OverviewMetrics getOverview()
    {
        return directoryService.getOverviewMetrics();
    }

    @GetMapping("/partners")
    @PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT', 'BD', 'SOURCING', 'LOGISTICS')")
    public Map<String, Object> searchPartners(
        @RequestParam(required = false) String q,
        @RequestParam(required = false) String country,
        @RequestParam(required = false) String region,
        @RequestParam(required = false) String status,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size
    )
    {
        return directoryService.searchPartners(q, country, region, status, page, size);
    }

    @GetMapping("/partners/{id}")
    @PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT', 'BD', 'SOURCING', 'LOGISTICS')")
    public PartnerDirectoryService.PartnerDetail getPartner(@PathVariable UUID id)
    {
        return directoryService.getPartnerDetail(id);
    }

    @GetMapping("/reviews")
    @PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT')")
    public List<PartnerReviewService.DuplicateReviewItem> listPendingReviews()
    {
        return reviewService.listPendingReviews();
    }

    @PostMapping("/reviews/{id}/decide")
    @PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT')")
    public Map<String, Object> decideReview(
        @PathVariable UUID id,
        @RequestBody DecisionRequest request,
        Authentication auth
    )
    {
        String user = auth != null ? auth.getName() : "system";
        reviewService.decideReview(id, request.decision(), request.notes(), user);
        return Map.of("status", "SUCCESS", "reviewId", id);
    }

    @PostMapping("/partners/{id}/verify")
    @PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT')")
    public Map<String, Object> updateVerification(
        @PathVariable UUID id,
        @RequestBody VerificationRequest request,
        Authentication auth
    )
    {
        String user = auth != null ? auth.getName() : "system";
        reviewService.updateVerification(id, request.status(), request.notes(), user);
        return Map.of("status", "SUCCESS", "partnerId", id);
    }

    public record LinkEntityRequest(
        String entityKind
    )
    {
    }

    @PostMapping("/partners/{id}/link-entity")
    @PreAuthorize("hasAnyRole('ADMIN', 'MANAGEMENT')")
    public PartnerReviewService.LinkedEntityResult linkCorporateEntity(
        @PathVariable UUID id,
        @RequestBody(required = false) LinkEntityRequest request,
        Authentication auth
    )
    {
        String user = auth != null ? auth.getName() : "system";
        String kind = request != null ? request.entityKind() : "PARTNER";
        return reviewService.linkBusinessEntity(id, kind, user);
    }
}
