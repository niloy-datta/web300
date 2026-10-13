package com.shl.operations.partnerintelligence;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;

/**
 * pgjdbc cannot bind or read java.time.Instant directly; it supports OffsetDateTime
 * for timestamptz. Convert at the JDBC boundary and keep Instant in the API records.
 */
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
