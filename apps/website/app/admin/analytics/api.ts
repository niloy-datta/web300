'use client';

import { useEffect, useState } from 'react';

/** Address of the reporting Worker. Empty until analytics has been set up. */
export const ANALYTICS_API = process.env.NEXT_PUBLIC_ANALYTICS_API ?? '';

export type Period =
{ page_views: number; visitors: number; sessions: number; new_visitors: number; returning_visitors: number; avg_engagement_ms: number; pages_per_session: number };
export type Overview =
{ current: Period; previous: Period; active_now: number };
export type SeriesPoint =
{ bucket: string; page_views: number; visitors: number; sessions: number };
export type TopRow =
{ label: string; views: number; visitors: number; extra: string | number | null };
export type SessionRow =
{ session: string; session_full: string; started: string; landing: string; channel: string | null; referrer: string | null; country: string | null; code: string | null; city: string | null; device: string | null; browser: string | null; os: string | null; pages: number; span_seconds: number };
export type JourneyStep =
{ timestamp: string; event: string; path: string | null; label: string | null; section: string | null; host: string | null; form: string | null };
export type EventRow =
{ timestamp: string; event: string; path: string | null; country: string | null; code: string | null; city: string | null; device: string | null; browser: string | null; os: string | null; session: string | null; label: string | null; section: string | null; host: string | null; form: string | null; duration_ms: number | null; max_scroll: number | null };

export type ReportRequest = Record<string, unknown> &
{ report: string; from: string; to: string };

/** Calls the reporting Worker. Errors are returned as plain sentences for the dashboard. */
export async function fetchReport<T>(token: string, request: ReportRequest, signal?: AbortSignal): Promise<T>
{
  if (!ANALYTICS_API) throw new Error('Analytics is not connected yet.');
  let response: Response;
  try
  {
    response = await fetch(ANALYTICS_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(request), signal });
  } catch (cause)
  {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new Error('Could not reach the analytics service. Check your internet connection.');
  }
  const body = (await response.json().catch(() => ({}))) as
  { error?: string };
  if (!response.ok) throw new Error(body.error ?? 'The analytics report could not be loaded.');
  return body as T;
}

type ReportState<T> =
{ key: string; data?: T; error?: string };

/**
 * Loads one report. `loading` is derived from the request key, so there is no synchronous state change in the effect.
 * Pass null to skip loading (for example when nothing is selected).
 */
export function useReport<T>(token: string, request: ReportRequest | null)
{
  const key = request ? JSON.stringify(request) : '';
  const [state, setState] = useState<ReportState<T> | null>(null);

  useEffect(() =>
  {
    if (!request) return;
    const controller = new AbortController();
    fetchReport<T>(token, request, controller.signal)
      .then((data) => setState({ key, data }))
      .catch((cause: unknown) =>
      {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        setState({ key, error: cause instanceof Error ? cause.message : 'The report could not be loaded.' });
      });
    return () => controller.abort();

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, key]);

  const current = state && state.key === key ? state : null;
  return { data: current?.data, error: current?.error, loading: !!request && !current };
}



const cell = (value: unknown) =>
{
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export function eventsToCsv(rows: EventRow[]): string
{
  const columns: (keyof EventRow)[] = ['timestamp', 'event', 'path', 'country', 'city', 'device', 'browser', 'os', 'session', 'label', 'section', 'host', 'form', 'duration_ms', 'max_scroll'];
  return [columns.join(','), ...rows.map((row) => columns.map((column) => cell(row[column])).join(','))].join('\n');
}
