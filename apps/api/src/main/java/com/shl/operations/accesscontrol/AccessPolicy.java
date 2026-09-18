package com.shl.operations.accesscontrol;

import java.util.UUID;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component("accessPolicy")
public class AccessPolicy
{
    private final PermissionService permissionService;

    public AccessPolicy(PermissionService permissionService)
    {
        this.permissionService = permissionService;
    }

    private Authentication currentAuth()
    {
        return SecurityContextHolder.getContext().getAuthentication();
    }

    public boolean hasPermission(String permission)
    {
        Authentication auth = currentAuth();
        if (auth == null || !auth.isAuthenticated())
        {
            return false;
        }
        return permissionService.checkPermission(auth.getName(), permission, "GENERAL", null).allowed();
    }

    public boolean hasRole(String... roles)
    {
        Authentication auth = currentAuth();
        if (auth == null || !auth.isAuthenticated())
        {
            return false;
        }
        for (String role : roles)
        {
            String roleUpper = role.toUpperCase();
            boolean match = auth.getAuthorities().stream().anyMatch(a ->
            {
                String name = a.getAuthority().toUpperCase();
                return name.equals(roleUpper) || name.equals("ROLE_" + roleUpper);
            });
            if (match)
            {
                return true;
            }
        }
        return false;
    }

    public boolean hasPermission(UUID targetId, String targetType, String permission)
    {
        Authentication auth = currentAuth();
        if (auth == null || !auth.isAuthenticated())
        {
            return false;
        }
        String idStr = targetId != null ? targetId.toString() : null;
        return permissionService.checkPermission(auth.getName(), permission, targetType, idStr).allowed();
    }

    public void check(String permission)
    {
        if (!hasPermission(permission))
        {
            throw new AccessDeniedException("Access denied: required permission '" + permission + "' not granted");
        }
    }

    public void check(UUID targetId, String targetType, String permission)
    {
        if (!hasPermission(targetId, targetType, permission))
        {
            throw new AccessDeniedException("Access denied: required permission '" + permission + "' on " + targetType + " not granted");
        }
    }

    public boolean canReadCustomer()
    {
        return hasPermission("crm.customer.read");
    }

    public boolean canCreateCustomer()
    {
        return hasPermission("crm.customer.create");
    }

    public boolean canUpdateCustomer(UUID customerId)
    {
        return hasPermission(customerId, "customer", "crm.customer.update");
    }

    public boolean canApproveQuote()
    {
        return hasPermission("trading.quote.approve");
    }
}
