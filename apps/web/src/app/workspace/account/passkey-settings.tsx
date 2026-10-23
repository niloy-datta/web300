"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { passkeyError, passkeysSupported, readPasskeyOptions, registerPasskey } from "@/lib/passkey";

type Key =
{ id: string; label: string; addedAt: string; lastUsedAt: string | null };
type Status =
{ enabled: boolean; keys: Key[] };

const endpoint = "/api/auth/mfa/passkeys";

async function post(resource: string, body: object)
{
  const response = await fetch(endpoint + resource, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  if (!response.ok)
  {
    if (response.status === 401) throw new Error("Your password or authenticator code is incorrect, or your session expired.");
    if (response.status === 403) throw new Error("Set up your authenticator before adding a passkey.");
    if (response.status === 429) throw new Error("Wait 30 seconds before trying again.");
    if (response.status === 409) throw new Error("You can keep up to ten keys and must keep at least one.");
    throw new Error("The passkey could not be updated. Start again.");
  }
  return response;
}

export function PasskeySettings()
{
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() =>
  {
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) =>
      {
        if (!response.ok) throw new Error("Passkey settings could not be loaded.");
        setStatus(await response.json());
      })
      .catch(() =>
      {
        if (!controller.signal.aborted) setError("Passkey settings could not be loaded.");
      });
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>)
  {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    const password = data.get("password");
    const code = data.get("code");
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name");
    try
    {
      if (action === "remove")
      {
        const id = data.get("key");
        if (!id) throw new Error("Select a key to remove.");
        await post("/remove", { id, password, code });
      } else
      {
        const label = String(data.get("label") ?? "").trim();
        if (!label) throw new Error("Enter a name for your passkey.");
        const options = readPasskeyOptions(await (await post("/begin", { password, code })).json());
        await post("/finish", { id: options.id, response: await registerPasskey(options), label });
      }
      router.replace("/login");
      router.refresh();
    } catch (ex)
    {
      setError(passkeyError(ex));
    } finally
    {
      setBusy(false);
    }
  }

  if (!status && !error) return null;
  if (status && !status.enabled && status.keys.length === 0) return null;
  return <section className="en-panel">
    <h2>Passkeys</h2>
    {status?.enabled && <>
      <p>Set up a passkey after enrolling your authenticator. Future sign-ins will require your password and one registered passkey.</p>
      <p>Add a spare key on another device so you can still sign in if your main device is lost. Adding or removing a key signs you out on all devices.</p>
      {status.keys.length > 0 && <ul>{status.keys.map((key) =>
        <li key={key.id}>{key.label} · Added {new Date(key.addedAt).toLocaleDateString()}</li>
      )}</ul>}
      <form className="stack" onSubmit={submit}>
        <label>Current password<input name="password" required type="password" autoComplete="current-password" maxLength={256} /></label>
        <label>Authenticator or recovery code<input name="code" required maxLength={40} autoComplete="one-time-code" /></label>
        <label>New passkey name<input name="label" maxLength={80} placeholder="My laptop" /></label>
        <button className="en-primary" type="submit" disabled={busy} onClick={(event) =>
        {
          if (!passkeysSupported())
          {
            event.preventDefault();
            setError("Update your browser to register a passkey.");
          }
        }}>Add passkey and sign out</button>
        {status.keys.length > 1 && <>
          <label>Passkey to remove<select name="key" defaultValue="">
            <option value="">Select a passkey</option>
            {status.keys.map((key) => <option value={key.id} key={key.id}>{key.label}</option>)}
          </select></label>
          <button className="en-primary" type="submit" name="remove" disabled={busy}>Remove selected passkey and sign out</button>
        </>}
      </form>
    </>}
    {!status?.enabled && status?.keys.length ? <p>Passkeys are temporarily unavailable. Contact your administrator.</p> : null}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
}
