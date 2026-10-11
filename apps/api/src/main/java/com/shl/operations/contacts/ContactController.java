package com.shl.operations.contacts;

import com.shl.operations.enterprise.AuditService;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.NOT_FOUND;

@RestController
@RequestMapping("/api")
public class ContactController
{
    private final CustomerRepository customers;
    private final SupplierRepository suppliers;
    private final JdbcTemplate db;
    private final AuditService audit;

    public ContactController(
        CustomerRepository customers,
        SupplierRepository suppliers,
        JdbcTemplate db,
        AuditService audit)
    {
        this.customers = customers;
        this.suppliers = suppliers;
        this.db = db;
        this.audit = audit;
    }

    private PageRequest page(int index, int size)
    {
        return PageRequest.of(Math.max(0, index), Math.min(100, Math.max(1, size)), Sort.by(Sort.Direction.DESC, "createdAt"));
    }

    @GetMapping("/customers")
    @PreAuthorize("hasPermission(null, 'crm.customer.read')")
    public Page<Customer> customers(
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size)
    {
        return customers.findByNameContainingIgnoreCase(q, page(page, size));
    }

    @PostMapping("/customers")
    @PreAuthorize("hasPermission(null, 'crm.customer.create')")
    @Transactional
    public ResponseEntity<Customer> createCustomer(@Valid @RequestBody ContactInput input)
    {
        Customer saved = customers.save(new Customer(input));
        audit.log("CREATED", "CUSTOMER", saved.id, saved.name);
        return ResponseEntity.created(URI.create("/api/customers/" + saved.id)).body(saved);
    }

    @PutMapping("/customers/{id}")
    @PreAuthorize("hasPermission(#id, 'customer', 'crm.customer.update')")
    @Transactional
    public Customer updateCustomer(@PathVariable UUID id, @Valid @RequestBody ContactInput input)
    {
        Customer saved = customers.findById(id).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        audit.log("UPDATED", "CUSTOMER", id, input.name());
        saved.update(input);
        return saved;
    }

    @GetMapping("/suppliers")
    @PreAuthorize("hasPermission(null, 'sourcing.supplier.read')")
    public Page<Supplier> suppliers(
        @RequestParam(defaultValue = "") String q,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size)
    {
        return suppliers.findByNameContainingIgnoreCase(q, page(page, size));
    }

    @GetMapping("/suppliers/{id}")
    @PreAuthorize("hasPermission(#id, 'supplier', 'sourcing.supplier.read')")
    public Supplier supplier(@PathVariable UUID id)
    {
        return suppliers.findById(id).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    @PostMapping("/suppliers")
    @PreAuthorize("hasPermission(null, 'sourcing.supplier.create')")
    @Transactional
    public ResponseEntity<Supplier> createSupplier(@Valid @RequestBody ContactInput input)
    {
        Supplier saved = suppliers.save(new Supplier(input));
        audit.log("CREATED", "SUPPLIER", saved.id, saved.name);
        return ResponseEntity.created(URI.create("/api/suppliers/" + saved.id)).body(saved);
    }

    @PutMapping("/suppliers/{id}")
    @PreAuthorize("hasPermission(#id, 'supplier', 'sourcing.supplier.update')")
    @Transactional
    public Supplier updateSupplier(@PathVariable UUID id, @Valid @RequestBody ContactInput input)
    {
        Supplier saved = suppliers.findById(id).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        audit.log("UPDATED", "SUPPLIER", id, input.name());
        saved.update(input);
        return saved;
    }

    @GetMapping("/dashboard")
    public Map<String, Long> dashboard()
    {
        Long custCount = db.queryForObject("SELECT count(*) FROM customers", Long.class);
        Long suppCount = db.queryForObject("SELECT count(*) FROM suppliers", Long.class);
        return Map.of("customers", custCount == null ? 0L : custCount,
                      "suppliers", suppCount == null ? 0L : suppCount);
    }
}
