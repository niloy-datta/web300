package com.shl.operations.accesscontrol;

import java.io.Serializable;

public record AccessDecision(
    boolean allowed,
    String reason,
    String permission,
    String actor
) implements Serializable
{
    public static AccessDecision allow(String actor, String permission, String reason)
    {
        return new AccessDecision(true, reason, permission, actor);
    }

    public static AccessDecision deny(String actor, String permission, String reason)
    {
        return new AccessDecision(false, reason, permission, actor);
    }
}
