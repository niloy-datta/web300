package com.shl.operations.documents.vault;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * SQL translation of {@link DocumentAccessPolicy#checkDocumentAccess} for the two listing actions
 * (READ for the active list, RESTORE for the trash list), so PostgreSQL computes the authorized
 * page and the exact authorized total instead of the application loading every candidate row.
 *
 * <p>The Java policy remains authoritative: listing re-checks every returned row, and
 * {@code DocumentVaultListingTest} asserts that this predicate and the Java policy select exactly
 * the same documents for every role across a full fixture matrix. Change both together.
 *
 * <p>Only booleans derived from the database-resolved user are inlined; user-controlled values
 * (username, role) are bound as parameters. The table alias must be {@code d}.
 */
final class DocumentVisibilityQuery
{

    record Predicate(String sql, List<Object> params)
    {}

    private static final Predicate NOTHING = new Predicate("FALSE", List.of());

    private DocumentVisibilityQuery()
    {}

    static Predicate forListing(DocumentAccessPolicy.UserContext user, boolean trash, boolean commissionMember)
    {
        if (!user.enabled())
        {
            return NOTHING;
        }
        boolean management = user.isManagement();
        boolean admin = user.isAdmin();

        if (trash)
        {
            if (!user.hasPermission("document.file.restore") && !management && !admin)
            {
                return NOTHING;
            }
        } else if (!user.hasPermission("document.file.read"))
        {
            return NOTHING;
        }

        String role = user.role() == null ? "" : user.role().toUpperCase(Locale.ROOT);
        String username = user.username() == null ? "" : user.username().toLowerCase(Locale.ROOT);
        List<Object> params = new ArrayList<>();


        String levels = trash ? "'ADMIN'" : "'ADMIN', 'EDIT', 'DOWNLOAD', 'VIEW'";
        String share = """
            EXISTS (SELECT 1 FROM document_shares s
                    WHERE s.document_id = d.id AND s.revoked = false
                      AND (s.expires_at IS NULL OR s.expires_at > now())
                      AND ((s.grantee_type = 'USER' AND lower(s.grantee_id) = ?)
                           OR (s.grantee_type = 'DEPARTMENT' AND upper(s.grantee_id) = ?)
                           OR (s.grantee_type = 'ROLE' AND upper(s.grantee_id) = ?))
                      AND s.permission_level IN (%s))
            """.formatted(levels);
        params.add(username);
        params.add(role);
        params.add(role);

        String dept = "upper(coalesce(d.department, 'GLOBAL'))";
        String cls = "upper(coalesce(d.classification, 'INTERNAL'))";


        String confidential = management ? "TRUE" : "(" + dept + " <> 'GLOBAL' AND " + dept + " = ?)";
        if (!management)
        {
            params.add(role);
        }
        String restricted;
        if (management)
        {
            restricted = "TRUE";
        } else
        {
            restricted = "((" + dept + " = 'FINANCE' AND ? = 'FINANCE') OR (" + dept + " <> 'FINANCE' AND (" + dept + " = ? OR " + admin + ")))";
            params.add(role);
            params.add(role);
        }
        String internal = "(" + dept + " = 'GLOBAL' OR " + management + " OR " + admin + " OR " + dept + " = ?)";
        params.add(role);

        String classification = "((" + cls + " = 'CONFIDENTIAL' AND " + confidential + ")"
            + " OR (" + cls + " = 'RESTRICTED' AND " + restricted + ")"
            + " OR (" + cls + " = 'INTERNAL' AND " + internal + ")"
            + " OR " + cls + " = 'PUBLIC')";


        String sql = "(d.is_quarantined = false AND ("
            + "(upper(d.entity_type) = 'COMMISSION' AND " + commissionMember + ")"
            + " OR (upper(d.entity_type) <> 'COMMISSION' AND (" + share + " OR " + classification + "))))";


        return new Predicate(sql, params);
    }
}
