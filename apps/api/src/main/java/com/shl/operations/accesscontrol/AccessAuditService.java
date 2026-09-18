package com.shl.operations.accesscontrol;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AccessAuditService
{
    private final JdbcTemplate db;

    public AccessAuditService(JdbcTemplate db)
    {
        this.db = db;
    }

    public void logDecision(
        String actor,
        String action,
        String permissionId,
        String resourceType,
        String resourceId,
        boolean allowed,
        String detail)
    {
        db.update("""
            INSERT INTO access_audit_events(id, actor, action, permission_id, resource_type, resource_id, decision, detail)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            UUID.randomUUID(),
            actor,
            action,
            permissionId,
            resourceType,
            resourceId,
            allowed ? "ALLOWED" : "DENIED",
            detail != null && detail.length() > 400 ? detail.substring(0, 400) : detail
        );
    }
}
