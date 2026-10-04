package com.shl.operations.mailintelligence;

import com.shl.operations.accesscontrol.AccessPolicy;
import com.shl.operations.security.StaffRoles;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.FORBIDDEN;

/**
 * Deny-by-default IT gate for Mail Intelligence. Monitoring access comes from one of:
 * an explicit permission override, IT team membership (mail_it_team), or the ADMIN role.
 * Non-admin business roles (MANAGEMENT, BD, ...) never inherit these permissions.
 * Mailbox visibility is enforced in SQL through the mail_effective_scopes view.
 * Mailbox owners have a separate, read-only self view of their own mailboxes.
 */
@Component
public class MailAccess
{
    public static final String READ = "mail.monitor.read";
    public static final String CONFIGURE = "mail.monitor.configure";

    private final AccessPolicy accessPolicy;
    private final JdbcTemplate db;

    MailAccess(AccessPolicy accessPolicy, JdbcTemplate db)
    {
        this.accessPolicy = accessPolicy;
        this.db = db;
    }

    void requirePermission(String permission)
    {
        if (!accessPolicy.hasPermission(permission) && !isItMonitor(currentStaffIdOrNull()))
        {
            throw denied();
        }
    }

    /** Managing the IT team and mailbox owners: ADMIN role or an explicit configure override only. */
    void requireTeamManagement()
    {
        UUID staffId = currentStaffIdOrNull();
        if (staffId == null || !(isAdmin(staffId) || accessPolicy.hasPermission(CONFIGURE)))
        {
            throw denied();
        }
    }

    /** True for enabled ADMIN-role accounts and enabled IT team members. */
    boolean isItMonitor(UUID staffId)
    {
        if (staffId == null)
        {
            return false;
        }
        Long n = db.queryForObject("""
            SELECT count(*) FROM staff_users u
            WHERE u.id = ? AND u.enabled
              AND (u.role IN ('ADMIN','CEO','MD','IT') OR EXISTS (SELECT 1 FROM mail_it_team t WHERE t.staff_id = u.id))
            """, Long.class, staffId);
        return n != null && n > 0;
    }

    boolean isAdmin(UUID staffId)
    {
        Long n = db.queryForObject(
            "SELECT count(*) FROM staff_users WHERE id = ? AND enabled AND role IN (" + StaffRoles.FULL_ACCESS_SQL + ")", Long.class, staffId);
        return n != null && n > 0;
    }

    boolean canMonitor()
    {
        return accessPolicy.hasPermission(READ) || isItMonitor(currentStaffIdOrNull());
    }

    boolean canConfigure()
    {
        return accessPolicy.hasPermission(CONFIGURE) || isItMonitor(currentStaffIdOrNull());
    }

    boolean canManageTeam()
    {
        UUID staffId = currentStaffIdOrNull();
        return staffId != null && (isAdmin(staffId) || accessPolicy.hasPermission(CONFIGURE));
    }

    private UUID currentStaffIdOrNull()
    {
        try
        {
            return currentStaffId();
        }
        catch (ResponseStatusException e)
        {
            return null;
        }
    }

    /** Resolves the authenticated, enabled staff member. Unknown or disabled accounts are denied. */
    UUID currentStaffId()
    {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || auth.getName() == null)
        {
            throw denied();
        }
        List<UUID> ids = db.queryForList(
            "SELECT id FROM staff_users WHERE lower(username) = lower(?) AND enabled = true",
            UUID.class, auth.getName());
        if (ids.size() != 1)
        {
            throw denied();
        }
        return ids.getFirst();
    }

    void requireMailboxScope(UUID staffId, UUID mailboxId)
    {
        Long n = db.queryForObject(
            "SELECT count(*) FROM mail_effective_scopes WHERE staff_id = ? AND mailbox_id = ?",
            Long.class, staffId, mailboxId);
        if (n == null || n == 0)
        {
            throw denied();
        }
    }

    void requireMessageScope(UUID staffId, UUID messageId)
    {
        Long n = db.queryForObject("""
            SELECT count(*) FROM mail_messages m
            WHERE m.id = ? AND m.mailbox_id IN (SELECT mailbox_id FROM mail_effective_scopes WHERE staff_id = ?)
            """, Long.class, messageId, staffId);
        if (n == null || n == 0)
        {
            throw denied();
        }
    }

    /** Same response for "not in scope" and "does not exist", so IDs cannot be probed. */
    static ResponseStatusException denied()
    {
        return new ResponseStatusException(FORBIDDEN, "Access denied");
    }
}
