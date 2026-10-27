"use client";

import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

/**
 * Catches render errors in any desk while keeping the workspace shell and
 * navigation usable. Error details stay out of the UI; the digest lets
 * support match the server log entry.
 */
export default function WorkspaceError({ error, retry }:
{ error: unknown; retry: () => void })
{
  const digest = typeof error === "object" && error !== null && "digest" in error
    ? String((error as
    { digest?: unknown }).digest ?? "") : "";
  return <div className="nx-segment-error" role="alert">
    <AlertTriangle size={28} aria-hidden="true" />
    <h1>This desk could not be displayed</h1>
    <p>Your work elsewhere in the workspace is unaffected. Try again, or return to My Day.</p>
    {digest && <p className="nx-muted">Reference: <code>{digest}</code></p>}
    <div className="nx-segment-actions">
      <button type="button" className="nx-button nx-button-primary" onClick={() => retry()}>
        <RotateCcw size={15} aria-hidden="true" /> Try again
      </button>
      <Link href="/workspace" className="nx-button">Back to My Day</Link>
    </div>
  </div>;
}
