package com.shl.operations.trading;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.net.URI;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/rfqs")
public class TradingController
{
    private final TradingService tradingService;

    public TradingController(TradingService tradingService)
    {
        this.tradingService = tradingService;
    }

    public record RfqInput(
        @NotNull UUID customerId,
        @NotBlank @Size(max = 180) String subject,
        @Size(max = 4000) String details,
        @NotNull @DecimalMin("0.001") BigDecimal quantity,
        @NotBlank @Size(max = 32) String unit,
        @NotBlank @Pattern(regexp = "[A-Z]{3}") String currency,
        LocalDate deadline
    )
    {
    }

    public record OfferInput(
        @NotNull UUID supplierId,
        @NotNull @DecimalMin("0.0001") BigDecimal unitPrice,
        @NotNull @DecimalMin("0.001") BigDecimal moq,
        @NotNull @Min(1) @Max(3650) Integer leadDays,
        @Size(max = 2000) String notes
    )
    {
    }

    public record StatusInput(@NotBlank String status)
    {
    }

    public record RfqRow(
        UUID id, String reference, UUID customerId, String customerName,
        String subject, String details, BigDecimal quantity, String unit, String currency,
        LocalDate deadline, String status, long offerCount, Instant createdAt
    )
    {
    }

    public record RfqPage(List<RfqRow> content, long totalElements, int totalPages)
    {
    }

    public record OfferRow(UUID id, UUID supplierId, String supplierName,
        BigDecimal unitPrice, BigDecimal moq, int leadDays, String notes, Instant updatedAt)
        {
        }

    public record ActivityRow(String actor, String action, String detail, Instant createdAt)
    {
    }

    @GetMapping
    public RfqPage list(
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size)
    {
        return tradingService.list(q, page, size);
    }

    @GetMapping("/stats")
    public Map<String, Long> stats()
    {
        return tradingService.stats();
    }

    @GetMapping("/{id}")
    public RfqRow get(@PathVariable UUID id)
    {
        return tradingService.get(id);
    }

    @PostMapping
    public ResponseEntity<RfqRow> create(@Valid @RequestBody RfqInput input)
    {
        RfqRow created = tradingService.create(input);
        return ResponseEntity.created(URI.create("/api/rfqs/" + created.id())).body(created);
    }

    @GetMapping("/{id}/offers")
    public List<OfferRow> offers(@PathVariable UUID id)
    {
        return tradingService.offers(id);
    }

    @PostMapping("/{id}/offers")
    public List<OfferRow> saveOffer(@PathVariable UUID id, @Valid @RequestBody OfferInput input)
    {
        return tradingService.saveOffer(id, input);
    }

    @PatchMapping("/{id}/status")
    public RfqRow changeStatus(@PathVariable UUID id, @Valid @RequestBody StatusInput input)
    {
        return tradingService.changeStatus(id, input);
    }

    @GetMapping("/{id}/history")
    public List<ActivityRow> history(@PathVariable UUID id)
    {
        return tradingService.history(id);
    }
}
