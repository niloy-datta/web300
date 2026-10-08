package com.shl.operations.documents.vault;

import com.shl.operations.accesscontrol.PermissionService;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class DocumentAccessPolicy
{

    public enum DocumentAction
    {
    READ,
    DOWNLOAD,
    PREVIEW,
    UPLOAD,
    UPDATE,
    DELETE,
    RESTORE,
    PERMANENT_DELETE,
    SHARE,
    AUDIT_READ
    }

    public enum FolderAction
    {
        READ,
        /** Put a document into an existing folder (upload or move). Document write, not folder admin. */
        PLACE_DOCUMENT,
        CREATE,
        UPDATE,
        DELETE
    }

    public record UserContext(
            UUID staffId,
            String username,
            String role,
            boolean enabled,
            Set<String> permissions)
            {
        public boolean hasPermission(String perm)
        {
            return permissions != null && permissions.contains(perm);
        }

        public boolean isManagement()
        {
            return "MANAGEMENT".equalsIgnoreCase(role);
        }

        public boolean isAdmin()
        {
            return com.shl.operations.security.StaffRoles.isFullAccess(role);
        }
    }

    public record AccessDecision(boolean allowed, String reason)
    {
        public static AccessDecision allow()
        {
            return new AccessDecision(true, null);
        }

        public static AccessDecision deny(String reason)
        {
            return new AccessDecision(false, reason);
        }
    }

    private final JdbcTemplate db;
    private final PermissionService permissionService;
    private final Set<String> commissionAuthorizedUsers;

    public DocumentAccessPolicy(
        JdbcTemplate db,
        PermissionService permissionService,
        @Value("${COMMISSION_AUTHORIZED_USERS:}") String commissionMembers
    )
    {
        this.db = db;
        this.permissionService = permissionService;

        Set<String> members = new HashSet<>();
        if (commissionMembers != null)
        {
            for (String m : commissionMembers.split(","))
            {

                String trimmed = m.trim();
                if (!trimmed.isBlank())
                {
                    members.add(trimmed);
                }
            }
        }
        this.commissionAuthorizedUsers = Collections.unmodifiableSet(members);
    }

    /**
     * Resolves the acting user for an interactive request. The persisted staff record and the
     * database-effective permissions are authoritative; the Spring Security context is only used
     * to detect a principal mismatch or a role that no longer matches the database (demotion).
     * Session authorities never grant anything, so a revoked permission cannot be restored by a
     * stale authority.
     */
    public UserContext resolveUser(String username)
    {
        if (username == null || username.isBlank())
        {
            return new UserContext(null, "anonymous", "ANONYMOUS", false, Collections.emptySet());
        }

        var auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && !"anonymousUser".equals(auth.getName()))
        {
            if (!auth.getName().equalsIgnoreCase(username.trim()))
            {
                return new UserContext(null, username, "MISMATCHED", false, Collections.emptySet());
            }
        }

        UserContext persisted = resolvePersistedUser(username);
        if (!persisted.enabled())
        {
            return persisted;
        }
        // Sessions always carry the stored username. A differently-cased spelling is not the same

        if (!persisted.username().equals(username.trim()))
        {
            return new UserContext(null, username, "MISMATCHED", false, Collections.emptySet());
        }

        if (auth != null && auth.getAuthorities() != null)
        {
            for (var granted : auth.getAuthorities())
            {
                String a = granted.getAuthority();
                if (a != null && a.startsWith("ROLE_"))
                {
                    String claimedRole = a.substring(5).toUpperCase(Locale.ROOT);
                    boolean impliedAdmin = "ADMIN".equals(claimedRole)
                        && com.shl.operations.security.StaffRoles.isFullAccess(persisted.role());
                    if (!impliedAdmin && !claimedRole.equalsIgnoreCase(persisted.role()))
                    {
                        return new UserContext(persisted.staffId(), username, "STALE_SESSION", false, Collections.emptySet());
                    }
                }
            }
        }
        return persisted;
    }

    /**
     * Resolves a user purely from the database, ignoring any security context. Used where the
     * caller is not the subject being authorized: bearer-token downloads (the token issuer) and
     * background purge recovery (the original purge requester).
     */
    public UserContext resolvePersistedUser(String username)
    {
        if (username == null || username.isBlank())
        {
            return new UserContext(null, "anonymous", "ANONYMOUS", false, Collections.emptySet());
        }
        List<Map<String, Object>> rows = db.queryForList("""
                SELECT id, username, role, enabled FROM staff_users WHERE lower(username) = ?
                """, username.trim().toLowerCase(Locale.ROOT));

        if (rows.isEmpty())
        {
            return new UserContext(null, username, "UNKNOWN", false, Collections.emptySet());
        }

        Map<String, Object> r = rows.get(0);
        UUID staffId = (UUID) r.get("id");
        // Canonical stored username (unique ignoring case since V40): authorization never depends

        String canonical = (String) r.get("username");
        String dbRole = ((String) r.get("role")).toUpperCase(Locale.ROOT);
        if (!Boolean.TRUE.equals(r.get("enabled")))
        {
            return new UserContext(staffId, canonical, dbRole, false, Collections.emptySet());
        }

        Set<String> perms = Collections.unmodifiableSet(new HashSet<>(permissionService.getEffectivePermissions(username)));
        return new UserContext(staffId, canonical, dbRole, true, perms);
    }

    public boolean isCommissionAuthorized(String username)
    {
        if (username == null || username.isBlank())
        {
            return false;
        }
        return commissionAuthorizedUsers.contains(username.trim());
    }

    public AccessDecision checkDocumentAccess(
            UserContext user,
            UUID folderId,
            String department,
            String classification,
            String entityType,
            boolean isDeleted,
            boolean isQuarantined,
            UUID docId,
            DocumentAction action)
            {
        if (!user.enabled())
        {
            if ("MISMATCHED".equals(user.role()))
            {
                return AccessDecision.deny("Security context authentication does not match principal: " + user.username());
            }
            if ("STALE_SESSION".equals(user.role()))
            {
                return AccessDecision.deny("Stale session detected: authority role does not match database record");
            }
            return AccessDecision.deny("User account is disabled or unauthenticated: " + user.username());
        }


        if (isQuarantined && action != DocumentAction.AUDIT_READ)
        {
            return AccessDecision.deny("Document is quarantined due to integrity failure");
        }


        if (isDeleted)
        {
            if (action == DocumentAction.RESTORE)
            {
                if (!user.hasPermission("document.file.restore") && !user.isManagement() && !user.isAdmin())
                {
                    return AccessDecision.deny("Missing authority 'document.file.restore'");
                }
            } else if (action == DocumentAction.PERMANENT_DELETE)
            {
                if (!user.hasPermission("document.file.permanent_delete") && !user.isAdmin())
                {
                    return AccessDecision.deny("Missing authority 'document.file.permanent_delete'");
                }
            } else if (action == DocumentAction.AUDIT_READ)
            {
                if (!user.hasPermission("document.file.read"))
                {
                    return AccessDecision.deny("Missing authority 'document.file.read'");
                }
            } else
            {
                return AccessDecision.deny("Document has been soft-deleted");
            }
        } else
        {

            switch (action)
            {
                case READ, PREVIEW, DOWNLOAD ->
                {
                    if (!user.hasPermission("document.file.read"))
                    {
                        return AccessDecision.deny("Missing authority 'document.file.read'");
                    }
                }
                case UPLOAD, UPDATE ->
                {
                    if (!user.hasPermission("document.file.upload"))
                    {
                        return AccessDecision.deny("Missing authority 'document.file.upload'");
                    }
                }
                case DELETE ->
                {
                    if (!user.hasPermission("document.file.delete"))
                    {
                        return AccessDecision.deny("Missing authority 'document.file.delete'");
                    }
                }
                case PERMANENT_DELETE ->
                {
                    if (!user.hasPermission("document.file.permanent_delete") && !user.isAdmin())
                    {
                        return AccessDecision.deny("Missing authority 'document.file.permanent_delete'");
                    }
                }
                case SHARE ->
                {
                    if (!user.hasPermission("document.file.share") && !user.isManagement() && !user.isAdmin())
                    {
                        return AccessDecision.deny("Missing authority 'document.file.share'");
                    }
                }
                case AUDIT_READ ->
                {
                    if (!user.hasPermission("document.file.read"))
                    {
                        return AccessDecision.deny("Missing authority 'document.file.read'");
                    }
                }
                default ->
                {
                }
            }
        }


        if ("COMMISSION".equalsIgnoreCase(entityType))
        {
            if (!isCommissionAuthorized(user.username()))
            {
                return AccessDecision.deny(
                        "Confidential commission documents strictly restricted to authorized commission committee");
            }
            return AccessDecision.allow();
        }

        String safeClass = (classification != null) ? classification.toUpperCase(Locale.ROOT) : "INTERNAL";
        String safeDept = (department != null) ? department.toUpperCase(Locale.ROOT) : "GLOBAL";


        if (docId != null && hasActiveShare(docId, user, action))
        {
            return AccessDecision.allow();
        }


        if ("CONFIDENTIAL".equals(safeClass))
        {

            if (user.isManagement())
            {
                return AccessDecision.allow();
            }
            if (!"GLOBAL".equals(safeDept) && safeDept.equalsIgnoreCase(user.role()))
            {
                return AccessDecision.allow();
            }

            return AccessDecision.deny(
                    "Access denied: CONFIDENTIAL document restricted to management and " + safeDept + " department");
        }


        if ("RESTRICTED".equals(safeClass))
        {
            if (user.isManagement())
            {
                return AccessDecision.allow();
            }

            // authorization
            if ("FINANCE".equalsIgnoreCase(safeDept))
            {
                if ("FINANCE".equalsIgnoreCase(user.role()))
                {
                    return AccessDecision.allow();
                }
                return AccessDecision
                        .deny("Access denied: RESTRICTED finance documents require finance department membership");
            }

            if (safeDept.equalsIgnoreCase(user.role()))
            {
                return AccessDecision.allow();
            }

            if (user.isAdmin())
            {
                return AccessDecision.allow();
            }
            return AccessDecision.deny("Access denied: RESTRICTED document is isolated to department " + safeDept);
        }


        if ("INTERNAL".equals(safeClass))
        {
            if ("GLOBAL".equals(safeDept) || user.isManagement() || user.isAdmin())
            {
                return AccessDecision.allow();
            }
            if (safeDept.equalsIgnoreCase(user.role()))
            {
                return AccessDecision.allow();
            }
            return AccessDecision.deny("Access denied: INTERNAL document isolated to " + safeDept + " department");
        }


        if ("PUBLIC".equals(safeClass))
        {
            return AccessDecision.allow();
        }

        return AccessDecision.deny("Access denied by zero-trust document policy");
    }

    public AccessDecision checkFolderAccess(UserContext user, String folderScope, FolderAction action)
    {
        if (!user.enabled())
        {
            if ("MISMATCHED".equals(user.role()))
            {
                return AccessDecision.deny("Security context authentication does not match principal: " + user.username());
            }
            if ("STALE_SESSION".equals(user.role()))
            {
                return AccessDecision.deny("Stale session detected: authority role does not match database record");
            }
            return AccessDecision.deny("User account is disabled or unauthenticated: " + user.username());
        }

        String safeScope = (folderScope != null) ? folderScope.toUpperCase(Locale.ROOT) : "GLOBAL";

        if (action == FolderAction.CREATE || action == FolderAction.UPDATE || action == FolderAction.DELETE)
        {
            if (!user.hasPermission("document.file.admin"))
            {
                return AccessDecision.deny("Folder management requires 'document.file.admin'");
            }
        }


        if (action == FolderAction.PLACE_DOCUMENT && !user.hasPermission("document.file.upload"))
        {
            return AccessDecision.deny("Placing documents in a folder requires 'document.file.upload'");
        }

        // Commission folders strictly restricted to authorized commission users (no IT Admin or Management bypass)
        if ("COMMISSION".equalsIgnoreCase(safeScope))
        {
            if (!isCommissionAuthorized(user.username()))
            {
                return AccessDecision.deny("Folder access restricted to authorized Commission members");
            }
            return AccessDecision.allow();
        }

        // Global folders accessible by all authorized users
        if ("GLOBAL".equals(safeScope) || user.isManagement())
        {
            return AccessDecision.allow();
        }


        if ("FINANCE".equalsIgnoreCase(safeScope))
        {
            if ("FINANCE".equalsIgnoreCase(user.role()))
            {
                return AccessDecision.allow();
            }
            return AccessDecision.deny("Folder access restricted to Finance department");
        }

        if (user.isAdmin() || safeScope.equalsIgnoreCase(user.role()))
        {
            return AccessDecision.allow();
        }

        return AccessDecision.deny("Folder access restricted to " + safeScope + " department");
    }

    public boolean hasActiveShare(UUID docId, UserContext user, DocumentAction action)
    {
        String level = switch (action)
        {
            case READ, PREVIEW -> "VIEW";
            case DOWNLOAD -> "DOWNLOAD";
            case UPDATE -> "EDIT";
            default -> "ADMIN";
        };

        String sql = """
                SELECT count(*) FROM document_shares
                WHERE document_id = ? AND revoked = false
                  AND (expires_at IS NULL OR expires_at > now())
                  AND (
                    (grantee_type = 'USER' AND lower(grantee_id) = ?)
                    OR (grantee_type = 'DEPARTMENT' AND upper(grantee_id) = ?)
                    OR (grantee_type = 'ROLE' AND upper(grantee_id) = ?)
                  )
                  AND (
                    permission_level = 'ADMIN'
                    OR (permission_level = 'EDIT' AND ? IN ('VIEW', 'DOWNLOAD', 'EDIT'))
                    OR (permission_level = 'DOWNLOAD' AND ? IN ('VIEW', 'DOWNLOAD'))
                    OR (permission_level = 'VIEW' AND ? = 'VIEW')
                  )
                """;

        String uname = user.username().toLowerCase(Locale.ROOT);
        String role = user.role().toUpperCase(Locale.ROOT);
        Long count = db.queryForObject(sql, Long.class, docId, uname, role, role, level, level, level);
        return count != null && count > 0;
    }
}
