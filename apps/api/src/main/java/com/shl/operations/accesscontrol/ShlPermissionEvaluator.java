package com.shl.operations.accesscontrol;

import java.io.Serializable;
import org.springframework.security.access.PermissionEvaluator;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

@Component
public class ShlPermissionEvaluator implements PermissionEvaluator
{
    private final PermissionService permissionService;

    public ShlPermissionEvaluator(PermissionService permissionService)
    {
        this.permissionService = permissionService;
    }

    @Override
    public boolean hasPermission(Authentication authentication, Object targetDomainObject, Object permission)
    {
        if (authentication == null || !authentication.isAuthenticated() || permission == null)
        {
            return false;
        }

        String username = authentication.getName();
        String permissionString = permission.toString();
        String resourceType = targetDomainObject != null ? targetDomainObject.getClass().getSimpleName() : "GENERAL";

        AccessDecision decision = permissionService.checkPermission(username, permissionString, resourceType, null);
        return decision.allowed();
    }

    @Override
    public boolean hasPermission(Authentication authentication, Serializable targetId, String targetType, Object permission)
    {
        if (authentication == null || !authentication.isAuthenticated() || permission == null)
        {
            return false;
        }

        String username = authentication.getName();
        String permissionString = permission.toString();
        String idString = targetId != null ? targetId.toString() : null;

        AccessDecision decision = permissionService.checkPermission(username, permissionString, targetType, idString);
        return decision.allowed();
    }
}
