package com.shl.operations.accesscontrol;

import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.NOT_FOUND;

@Service
public class PermissionService
{
    private final JdbcTemplate db;
    private final AccessAuditService accessAudit;

    public PermissionService(JdbcTemplate db, AccessAuditService accessAudit)
    {
        this.db = db;
        this.accessAudit = accessAudit;
    }

    public Set<String> getEffectivePermissions(String username)
    {
        if (username == null || username.isBlank())
        {
            return Collections.emptySet();
        }

        List<Map<String, Object>> users = db.queryForList("""
            SELECT id, role, enabled FROM staff_users WHERE lower(username) = ?
            """, username.trim().toLowerCase(Locale.ROOT));

        if (users.isEmpty())
        {
            return Collections.emptySet();
        }

        Map<String, Object> user = users.getFirst();
        if (!Boolean.TRUE.equals(user.get("enabled")))
        {
            return Collections.emptySet();
        }

        UUID staffId = (UUID) user.get("id");
        String role = (String) user.get("role");


        List<String> rolePermissions = db.queryForList("""
            SELECT permission_id FROM role_permission_grants WHERE role = ?
            """, String.class, com.shl.operations.security.StaffRoles.accessRole(role));

        Set<String> effective = new HashSet<>(rolePermissions);


        List<Map<String, Object>> overrides = db.queryForList("""
            SELECT permission_id, grant_type FROM user_permission_overrides WHERE staff_id = ?
            """, staffId);


        for (Map<String, Object> override : overrides)
        {
            String perm = (String) override.get("permission_id");
            String grantType = (String) override.get("grant_type");
            if ("ALLOW".equalsIgnoreCase(grantType))
            {
                effective.add(perm);
            }
        }

        for (Map<String, Object> override : overrides)
        {
            String perm = (String) override.get("permission_id");
            String grantType = (String) override.get("grant_type");
            if ("DENY".equalsIgnoreCase(grantType))
            {
                effective.remove(perm);
            }
        }

        return Collections.unmodifiableSet(effective);
    }

    public AccessDecision checkPermission(
        String username,
        String permission,
        String resourceType,
        String resourceId)
    {
        if (username == null || username.isBlank())
        {
            accessAudit.logDecision("anonymous", "CHECK", permission, resourceType, resourceId, false, "Unauthenticated access attempt");
            return AccessDecision.deny("anonymous", permission, "Unauthenticated");
        }

        Set<String> effective = getEffectivePermissions(username);
        boolean granted = effective.contains(permission);

        String detail = granted
            ? "Permission granted through effective policy"
            : "Permission denied by default or explicit deny override";

        accessAudit.logDecision(username, "CHECK", permission, resourceType, resourceId, granted, detail);

        return granted
            ? AccessDecision.allow(username, permission, "Allowed")
            : AccessDecision.deny(username, permission, "Access denied: missing permission " + permission);
    }

    @Transactional
    public void setOverride(
        String grantedBy,
        UUID staffId,
        String permissionId,
        String grantType,
        String reason)
    {
        String normalizedGrant = grantType == null ? "" : grantType.trim().toUpperCase(Locale.ROOT);
        if (!List.of("ALLOW", "DENY").contains(normalizedGrant))
        {
            throw new ResponseStatusException(BAD_REQUEST, "Grant type must be ALLOW or DENY");
        }

        Integer count = db.queryForObject(
            "SELECT count(*) FROM permission_definitions WHERE id = ?", Integer.class, permissionId);
        if (count == null || count == 0)
        {
            throw new ResponseStatusException(NOT_FOUND, "Permission definition not found");
        }

        db.update("""
            INSERT INTO user_permission_overrides (id, staff_id, permission_id, grant_type, granted_by, reason)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (staff_id, permission_id) DO UPDATE
            SET grant_type = excluded.grant_type,
                granted_by = excluded.granted_by,
                reason = excluded.reason,
                created_at = now()
            """,
            UUID.randomUUID(),
            staffId,
            permissionId,
            normalizedGrant,
            grantedBy,
            reason
        );

        accessAudit.logDecision(
            grantedBy,
            "OVERRIDE_SET",
            permissionId,
            "STAFF",
            staffId.toString(),
            true,
            "Override set to " + normalizedGrant + ": " + reason
        );
    }

    @Transactional
    public void revokeOverride(String revokedBy, UUID staffId, String permissionId)
    {
        int deleted = db.update("""
            DELETE FROM user_permission_overrides WHERE staff_id = ? AND permission_id = ?
            """, staffId, permissionId);

        if (deleted > 0)
        {
            accessAudit.logDecision(
                revokedBy,
                "OVERRIDE_REVOKED",
                permissionId,
                "STAFF",
                staffId.toString(),
                true,
                "Override removed"
            );
        }
    }

    public List<Map<String, Object>> listUserOverrides(UUID staffId)
    {
        return db.queryForList("""
            SELECT o.id, o.permission_id, p.description, o.grant_type, o.granted_by, o.reason, o.created_at
            FROM user_permission_overrides o
            JOIN permission_definitions p ON p.id = o.permission_id
            WHERE o.staff_id = ?
            ORDER BY o.created_at DESC
            """, staffId);
    }

    public List<Map<String, Object>> listDefinitions()
    {
        return db.queryForList("""
            SELECT id, domain, resource, action, description, created_at
            FROM permission_definitions
            ORDER BY domain, resource, action
            """);
    }
}
