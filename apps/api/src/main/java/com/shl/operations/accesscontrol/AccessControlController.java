package com.shl.operations.accesscontrol;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping({"/api/access-control", "/api/enterprise/access-control"})
public class AccessControlController
{
    private final PermissionService permissionService;
    private final JdbcTemplate db;

    public AccessControlController(PermissionService permissionService, JdbcTemplate db)
    {
        this.permissionService = permissionService;
        this.db = db;
    }

    public record OverrideRequest(
        @NotBlank String permissionId,
        @NotBlank @Pattern(regexp = "(?i)ALLOW|DENY") String grantType,
        @Size(max = 255) String reason
    )
    {
    }

    @GetMapping("/permissions")
    @PreAuthorize("hasPermission(null, 'security.permission.read')")
    public List<Map<String, Object>> listPermissions()
    {
        List<Map<String, Object>> rows = db.queryForList("""
            SELECT p.id, p.domain, p.resource, p.action, p.description, p.created_at,
                   COALESCE(array_agg(r.role ORDER BY r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS granted_roles
            FROM permission_definitions p
            LEFT JOIN role_permission_grants r ON p.id = r.permission_id
            GROUP BY p.id, p.domain, p.resource, p.action, p.description, p.created_at
            ORDER BY p.domain, p.resource, p.action
            """);


        for (Map<String, Object> row : rows)
        {
            row.put("granted_roles", toList(row.get("granted_roles")));
        }
        return rows;
    }

    private static List<Object> toList(Object value)
    {
        if (value instanceof java.sql.Array array)
        {
            try
            {
                return List.of((Object[]) array.getArray());
            }
            catch (java.sql.SQLException e)
            {
                throw new IllegalStateException("Unable to read granted roles", e);
            }
            finally
            {
                try
                {
                    array.free();
                }
                catch (java.sql.SQLException ignored)
                {

                }
            }
        }
        return value == null ? List.of() : List.of(value);
    }

    @GetMapping("/users")
    @PreAuthorize("hasPermission(null, 'security.permission.read')")
    public List<Map<String, Object>> listUsers()
    {
        List<Map<String, Object>> users = db.queryForList("""
            SELECT u.id, u.username, u.role, u.enabled, u.created_at,
                   COUNT(o.id) AS override_count
            FROM staff_users u
            LEFT JOIN user_permission_overrides o ON u.id = o.staff_id
            GROUP BY u.id, u.username, u.role, u.enabled, u.created_at
            ORDER BY u.role, u.username
            """);

        for (Map<String, Object> user : users)
        {
            String username = (String) user.get("username");
            Set<String> effective = permissionService.getEffectivePermissions(username);
            user.put("effective_count", effective.size());
        }
        return users;
    }

    @GetMapping("/users/{staffId}/overrides")
    @PreAuthorize("hasPermission(null, 'security.permission.read')")
    public List<Map<String, Object>> getUserOverrides(@PathVariable UUID staffId)
    {
        return permissionService.listUserOverrides(staffId);
    }

    @PostMapping("/users/{staffId}/overrides")
    @PreAuthorize("hasPermission(null, 'security.permission.grant')")
    @Transactional
    public Map<String, Object> setOverride(
        @PathVariable UUID staffId,
        @Valid @RequestBody OverrideRequest request,
        Principal principal
    )
    {
        String actor = principal == null ? "SYSTEM" : principal.getName();

        // Confidentiality rule (Part 3.3): IT Root/Admin cannot grant confidential commission privileges via overrides
        String permLower = request.permissionId().toLowerCase(Locale.ROOT);
        if (permLower.contains("commission") || permLower.contains("confidential"))
        {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Confidential commission privileges cannot be granted through general permission overrides");
        }

        permissionService.setOverride(actor, staffId, request.permissionId(), request.grantType(), request.reason());
        return Map.of("ok", true, "staffId", staffId, "permissionId", request.permissionId(), "grantType", request.grantType().toUpperCase(Locale.ROOT));
    }

    @DeleteMapping("/users/{staffId}/overrides/{permissionId}")
    @PreAuthorize("hasPermission(null, 'security.permission.grant')")
    @Transactional
    public Map<String, Object> revokeOverride(
        @PathVariable UUID staffId,
        @PathVariable String permissionId,
        Principal principal
    )
    {
        String actor = principal == null ? "SYSTEM" : principal.getName();
        permissionService.revokeOverride(actor, staffId, permissionId);
        return Map.of("ok", true, "staffId", staffId, "permissionId", permissionId);
    }

    @GetMapping("/audit")
    @PreAuthorize("hasPermission(null, 'security.permission.read')")
    public List<Map<String, Object>> listAuditEvents(
        @RequestParam(required = false) String actor,
        @RequestParam(required = false) String decision,
        @RequestParam(defaultValue = "50") int limit
    )
    {
        int boundedLimit = Math.max(1, Math.min(200, limit));
        StringBuilder sql = new StringBuilder("SELECT * FROM access_audit_events WHERE 1=1 ");
        List<Object> params = new ArrayList<>();

        if (actor != null && !actor.isBlank())
        {
            sql.append("AND lower(actor) = ? ");
            params.add(actor.trim().toLowerCase(Locale.ROOT));
        }
        if (decision != null && !decision.isBlank())
        {
            sql.append("AND decision = ? ");
            params.add(decision.trim().toUpperCase(Locale.ROOT));
        }
        sql.append("ORDER BY created_at DESC LIMIT ?");
        params.add(boundedLimit);

        return db.queryForList(sql.toString(), params.toArray());
    }
}
