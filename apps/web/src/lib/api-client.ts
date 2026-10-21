"use client";

import { useCallback, useEffect, useState } from "react";
import { expireWorkspaceSession } from "@/lib/session-client";

/** Friendly messages for the statuses a desk wants to explain in its own words. */
export type ApiMessages = Partial<Record<400 | 403 | 404 | 409 | 422, string>> &
{
  /** Message for a 401 before the workspace redirects to sign-in. */
  unauthorized?: string;
  /** Used when the status has no message and the body carries no error text. */
  fallback?: string;
};

export class ApiError extends Error
{
  constructor(message: string, readonly status: number)
  {
    super(message);
    this.name = "ApiError";
  }
}

export function isAbortError(error: unknown): boolean
{
  return error instanceof DOMException && error.name === "AbortError";
}

/** Readable message for any thrown value, for desks that show errors inline. */
export function errorMessage(error: unknown, fallback = "Something went wrong"): string
{
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Same-origin JSON request used by every workspace desk.
 * - never cached (staff data is per-user and changes constantly)
 * - 401 hands off to the workspace's single sign-in redirect
 * - non-2xx becomes an ApiError with the desk's message, else the API's error/detail text
 * - 204 resolves to undefined
 */
export async function apiFetch<T>(url: string, init?: RequestInit, messages: ApiMessages = {}): Promise<T>
{
  const response = await fetch(url, { ...init, cache: "no-store" });
  if (response.status === 401)
  {
    expireWorkspaceSession();
    throw new ApiError(messages.unauthorized ?? "Session expired", 401);
  }
  if (!response.ok)
  {
    const body = await response.json().catch(() => null) as
    { error?: unknown; detail?: unknown } | null;
    const fromBody = typeof body?.detail === "string" ? body.detail : typeof body?.error === "string" ? body.error : "";
    const own = messages[response.status as keyof ApiMessages] as string | undefined;

    // desk's own fallback wins over it; client errors keep the API's validation text.
    const detail = response.status >= 500 ? (messages.fallback || fromBody) : (fromBody || messages.fallback);
    throw new ApiError(own || detail || `Request failed (${response.status})`, response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/** JSON body helper for POST/PUT/PATCH/DELETE. */
export function jsonBody(method: "POST" | "PUT" | "PATCH" | "DELETE", body?: unknown, signal?: AbortSignal): RequestInit
{
  return {
    method, signal,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export type ApiState<T> =
{
  data: T | undefined;
  error: string;
  loading: boolean;
  /** Re-run the request; the previous in-flight one is aborted. */
  reload: () => void;
};

/**
 * Loads `url` on mount and whenever it changes. Pass null to skip.
 * An in-flight request is aborted when the url changes or the component unmounts,
 * so a slow response can never overwrite newer data.
 */
export function useApi<T>(url: string | null, messages?: ApiMessages): ApiState<T>
{
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  const [settled, setSettled] = useState<string | null>(null);

  const [stableMessages] = useState(messages);
  const key = url === null ? null : `${version}:${url}`;

  useEffect(() =>
  {
    if (url === null || key === null) return;
    const controller = new AbortController();
    apiFetch<T>(url, { signal: controller.signal }, stableMessages)
      .then(result =>
      { setData(result); setError(""); setSettled(key); })
      .catch(err =>
      {
        if (isAbortError(err)) return;
        setError(errorMessage(err, "Unable to load data"));
        setSettled(key);
      });
    return () => controller.abort();
  }, [url, key, stableMessages]);

  const reload = useCallback(() => setVersion(v => v + 1), []);
  return { data, error, loading: key !== null && settled !== key, reload };
}
