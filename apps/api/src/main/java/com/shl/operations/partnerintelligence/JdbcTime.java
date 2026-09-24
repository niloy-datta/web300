package com.shl.operations.partnerintelligence;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;

final class JdbcTime
{
    private JdbcTime()
    {
    }

    static OffsetDateTime nowUtc()
    {
        return OffsetDateTime.now(ZoneOffset.UTC);
    }

    static Instant instant(OffsetDateTime value)
    {
        return value == null ? null : value.toInstant();
    }
}
