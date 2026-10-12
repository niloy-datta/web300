package com.shl.operations.enterprise;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.net.URI;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/finance")
@PreAuthorize("hasAnyRole('ADMIN','MANAGEMENT','FINANCE')")
public class FinanceController
{
    private final FinanceService financeService;

    public FinanceController(FinanceService financeService)
    {
        this.financeService = financeService;
    }

    public record InvoiceInput(
        @NotNull UUID salesOrderId,
        UUID purchaseOrderId,
        @NotBlank String invoiceType,
        @NotNull @DecimalMin("0.01") @Digits(integer = 18, fraction = 2) BigDecimal amount,
        LocalDate dueDate
    )
    {
    }

    public record PaymentInput(
        @NotNull @DecimalMin("0.01") @Digits(integer = 18, fraction = 2) BigDecimal amount,
        @NotBlank @Size(max = 120) String reference,
        @NotNull LocalDate paidOn
    )
    {
    }

    public record StatusInput(@NotBlank String status)
    {
    }

    @GetMapping("/invoices")
    public Pages.Result list(
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size)
    {
        return financeService.list(q, page, size);
    }

    @GetMapping("/invoices/{id}")
    public Map<String, Object> get(@PathVariable UUID id)
    {
        return financeService.get(id);
    }

    @PostMapping("/invoices")
    public ResponseEntity<Map<String, Object>> create(@Valid @RequestBody InvoiceInput input)
    {
        Map<String, Object> created = financeService.create(input);
        return ResponseEntity.created(URI.create("/api/finance/invoices/" + created.get("id"))).body(created);
    }

    @PatchMapping("/invoices/{id}/status")
    public Map<String, Object> status(@PathVariable UUID id, @Valid @RequestBody StatusInput input)
    {
        return financeService.status(id, input);
    }

    @GetMapping("/invoices/{id}/payments")
    public List<Map<String, Object>> payments(@PathVariable UUID id)
    {
        return financeService.payments(id);
    }

    @PostMapping("/invoices/{id}/payments")
    public Map<String, Object> recordPayment(@PathVariable UUID id, @Valid @RequestBody PaymentInput input)
    {
        return financeService.recordPayment(id, input);
    }

    @GetMapping("/summary")
    public Map<String, Object> summary()
    {
        return financeService.summary();
    }
}
