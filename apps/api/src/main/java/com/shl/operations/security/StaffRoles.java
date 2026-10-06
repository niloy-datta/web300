package com.shl.operations.security;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

/**
 * Staff roles and the access each one carries.
 *
 * CEO, MD and IT are designations with full access: they hold every
 * permission an ADMIN holds, so each existing ADMIN check admits them.
 * Every other role keeps its own scoped access.
 */
public final class StaffRoles
{
    public static final String ADMIN = "ADMIN";

    public static final Set<String> FULL_ACCESS = Set.of(ADMIN, "CEO", "MD", "IT");

    public static final Set<String> ALL =
        Set.of(ADMIN, "CEO", "MD", "IT", "MANAGEMENT", "BD", "SOURCING", "LOGISTICS", "FINANCE");

    /** Roles that open accounts, reset passwords and issue device setup codes: the IT team. */
    public static final Set<String> ACCOUNT_ADMINS = Set.of(ADMIN, "IT");

    /** Authority carried only by {@link #ACCOUNT_ADMINS}; CEO and MD hold ROLE_ADMIN but not this. */
    public static final String ACCOUNT_ADMIN_AUTHORITY = "ACCOUNT_ADMIN";

    /** SQL list of full-access roles, for use inside an {@code IN (...)} clause. */
    public static final String FULL_ACCESS_SQL = "'ADMIN','CEO','MD','IT'";

    private StaffRoles()
    {
    }

    public static boolean isFullAccess(String role)
    {
        return role != null && FULL_ACCESS.contains(role.toUpperCase(Locale.ROOT));
    }

    /** The role whose permissions apply: ADMIN for every full-access role, else the role itself. */
    public static String accessRole(String role)
    {
        return isFullAccess(role) ? ADMIN : role;
    }

    /** ROLE_ authorities for a staff role; full-access roles also carry ROLE_ADMIN. */
    public static List<GrantedAuthority> authorities(String role)
    {
        List<GrantedAuthority> granted = new ArrayList<>();
        granted.add(new SimpleGrantedAuthority("ROLE_" + role));
        if (isFullAccess(role) && !ADMIN.equalsIgnoreCase(role))
        {
            granted.add(new SimpleGrantedAuthority("ROLE_" + ADMIN));
        }
        if (role != null && ACCOUNT_ADMINS.contains(role.toUpperCase(Locale.ROOT)))
        {
            granted.add(new SimpleGrantedAuthority(ACCOUNT_ADMIN_AUTHORITY));
        }
        return granted;
    }

    public static String[] authorityNames(String role)
    {
        return authorities(role).stream().map(GrantedAuthority::getAuthority).toArray(String[]::new);
    }
}
