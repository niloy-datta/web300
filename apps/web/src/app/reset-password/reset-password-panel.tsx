"use client";
import { useState } from "react";
import Link from "next/link";

type Result =
{ username: string; password: string };

/** Generating happens on an explicit click, so mail scanners that pre-open links cannot use them up. */
export function ResetPasswordPanel({ token }:
{ token: string })
{
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(token ? "" : "This reset link is invalid, expired or already used.");
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);

  async function generate()
  {
    setBusy(true);
    setError("");
    try
    {
      const res = await fetch("/api/auth/password-recovery/redeem", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token })
      });
      const data = await res.json().catch(() => ({})) as Partial<Result> &
      { error?: string };
      if (!res.ok || !data.username || !data.password)
      {
        setError(data.error ?? "Unable to reset the password.");
        return;
      }
      setResult({ username: data.username, password: data.password });
      window.history.replaceState(null, "", "/reset-password");
    } catch
    {
      setError("Unable to reach the service.");
    } finally
    {
      setBusy(false);
    }
  }

  async function copy()
  {
    if (!result) return;
    try
    { await navigator.clipboard.writeText(result.password); setCopied(true); } catch
    { setCopied(false); }
  }

  if (result) return <div className="stack">
    <p className="muted">New password for <strong>{result.username}</strong>. It is shown only once: copy it now.
      All earlier sessions were signed out.</p>
    <label>New password
      <input readOnly value={result.password} onFocus={e => e.currentTarget.select()}
        style={{ fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace" }} />
    </label>
    <button type="button" className="primary" onClick={copy}>{copied ? "Copied" : "Copy password"}</button>
    <Link href="/login">Sign in with the new password</Link>
  </div>;

  return <div className="stack">
    <p className="muted">Generate a strong new password for this account. The link works once.</p>
    {error && <p role="alert" className="error">{error}</p>}
    {token && !error && <button type="button" className="primary" disabled={busy} onClick={generate}>
      {busy ? "Generating…" : "Generate new password"}</button>}
    {error && <Link href="/forgot-password">Request a new reset link</Link>}
    <Link href="/login">Back to sign in</Link>
  </div>;
}
