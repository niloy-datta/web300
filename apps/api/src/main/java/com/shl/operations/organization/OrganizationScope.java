package com.shl.operations.organization;

import java.io.Serializable;
import java.util.UUID;

public record OrganizationScope(
    UUID organizationId,
    String organizationCode,
    String department,
    boolean globalScope
) implements Serializable
{
    public static OrganizationScope global()
    {
        return new OrganizationScope(null, "SHL-GLOBAL", "ALL", true);
    }
}
