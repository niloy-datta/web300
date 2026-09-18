package com.shl.operations.accesscontrol;

import java.io.Serializable;

public record PermissionDefinition(
    String id,
    String domain,
    String resource,
    String action,
    String description
) implements Serializable
{
}
