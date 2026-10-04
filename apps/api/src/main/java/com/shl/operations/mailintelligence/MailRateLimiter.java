package com.shl.operations.mailintelligence;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Fixed-window, per-staff, per-action limiter for Mail Intelligence endpoints.
 * In-memory: adequate for a single API instance. Multi-instance deployments need a shared store.
 */
@Component
public class MailRateLimiter
{
    private static final long WINDOW_MILLIS = 60_000L;

    private record Window(long startMillis, int count)
    {
    }

    private final Map<String, Window> windows = new ConcurrentHashMap<>();

    void acquire(String action, UUID staffId, int limitPerMinute)
    {
        String key = action + ':' + staffId;
        long now = System.currentTimeMillis();
        Window window = windows.compute(key, (k, current) ->
            current == null || now - current.startMillis() >= WINDOW_MILLIS
                ? new Window(now, 1)
                : new Window(current.startMillis(), current.count() + 1));
        if (window.count() > limitPerMinute)
        {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many requests. Try again shortly.");
        }
    }
}
