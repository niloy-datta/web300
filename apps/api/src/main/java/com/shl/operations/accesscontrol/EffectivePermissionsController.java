package com.shl.operations.accesscontrol;

import java.security.Principal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/me/effective-permissions")
public class EffectivePermissionsController
{
    private final PermissionService permissionService;
    private final JdbcTemplate db;

    public EffectivePermissionsController(PermissionService permissionService, JdbcTemplate db)
    {
        this.permissionService = permissionService;
        this.db = db;
    }

    @GetMapping
    @PreAuthorize("isAuthenticated()")
    public Map<String, Object> getEffectivePermissions(Principal principal)
    {
        String username = principal == null ? "" : principal.getName();
        Set<String> effective = permissionService.getEffectivePermissions(username);

        List<String> sorted = new ArrayList<>(effective);
        Collections.sort(sorted);

        String role = db.query("SELECT role FROM staff_users WHERE username = ?",
            (rs, i) -> rs.getString(1), username)
            .stream().findFirst().orElse("UNKNOWN");

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("username", username);
        response.put("role", role);
        response.put("permissions", sorted);
        response.put("permissionCount", sorted.size());
        response.put("organizationScope", "GLOBAL");
        response.put("asOfUtc", Instant.now().toString());

        return response;
    }
}
