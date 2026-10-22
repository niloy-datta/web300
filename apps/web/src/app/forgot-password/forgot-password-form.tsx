"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";

export function ForgotPasswordForm()
{
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    setError("");
    const username = String(new FormData(event.currentTarget).get("username") ?? "").trim();
    if (!username)
    { setError("Enter your username."); return; }
    setBusy(true);
    try
    {
      const res = await fetch("/api/auth/password-recovery", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username })
      });
      if (res.status === 202)
      { setSent(true); return; }
      const data = await res.json().catch(() => ({})) as
      { error?: string };
      setError(data.error ?? "Unable to send the reset email.");
    } catch
    {
      setError("Unable to reach the service.");
    } finally
    {
      setBusy(false);
    }
  }

  if (sent) return <div className="stack">
    <p role="status">If that account exists, a reset link has been emailed to the IT recovery inbox.
      It works once and expires in 30 minutes.</p>
    <Link href="/login">Back to sign in</Link>
  </div>;

  return <form onSubmit={submit} className="stack">
    <label>Username<input name="username" autoComplete="username" maxLength={254} required autoFocus /></label>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy}>{busy ? "Sending…" : "Email reset link"}</button>
    <Link href="/login">Back to sign in</Link>
  </form>;
}
