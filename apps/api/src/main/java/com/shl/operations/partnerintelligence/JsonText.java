package com.shl.operations.partnerintelligence;

import java.util.List;
import java.util.Map;

/**
 * RFC 8259 compliant JSON encoding for the small string-only documents that the
 * partner import stores in jsonb columns (validation errors, unmapped cells).
 * Workbook cells routinely contain backslashes, line breaks and tabs; every
 * control character must be escaped or PostgreSQL rejects the ::jsonb cast and
 * the whole import fails.
 */
final class JsonText
{
    private JsonText()
    {
    }

    static String array(List<String> values)
    {
        if (values == null || values.isEmpty()) return "[]";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < values.size(); i++)
        {
            if (i > 0) sb.append(',');
            appendString(sb, values.get(i));
        }
        return sb.append(']').toString();
    }

    static String object(Map<String, String> values)
    {
        if (values == null || values.isEmpty()) return "{}";
        StringBuilder sb = new StringBuilder("{");
        boolean first = true;
        for (Map.Entry<String, String> entry : values.entrySet())
        {
            if (!first) sb.append(',');
            first = false;
            appendString(sb, entry.getKey());
            sb.append(':');
            appendString(sb, entry.getValue());
        }
        return sb.append('}').toString();
    }

    static void appendString(StringBuilder sb, String value)
    {
        sb.append('"');
        if (value != null)
        {
            for (int i = 0; i < value.length(); i++)
            {
                char c = value.charAt(i);
                switch (c)
                {
                    case '"' -> sb.append("\\\"");
                    case '\\' -> sb.append("\\\\");
                    case '\n' -> sb.append("\\n");
                    case '\r' -> sb.append("\\r");
                    case '\t' -> sb.append("\\t");
                    case '\b' -> sb.append("\\b");
                    case '\f' -> sb.append("\\f");
                    default ->
                    {

                        if (c == 0) continue;
                        if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                        else sb.append(c);
                    }
                }
            }
        }
        sb.append('"');
    }
}
