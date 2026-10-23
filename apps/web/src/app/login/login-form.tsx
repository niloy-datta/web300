"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { authenticatePasskey, passkeyError, readPasskeyOptions } from "@/lib/passkey";
import { deviceProof, forgetDeviceKey } from "@/lib/device-key";

type DeviceState = "PENDING_APPROVAL" | "REJECTED" | "SUSPENDED" | "REVOKED" | "EXPIRED" | "COMPROMISED"
  | "LIMIT_REACHED" | "MOBILE_BLOCKED" | "PROOF_REQUIRED";

/** Shown only after the password and this browser's device signature were both valid. */
const DEVICE_MESSAGES: Record<DeviceState,
{ title: string; body: string; renew?: boolean }> = {
  PENDING_APPROVAL: { title: "Waiting for IT approval",
    body: "This device is waiting for the IT team. Ask IT for a one-time device setup code and enter it below." },
  REJECTED: { title: "Device not approved",
    body: "IT did not approve this device. Ask the IT team for a device setup code and enter it below." },
  SUSPENDED: { title: "Device suspended", body: "IT has temporarily suspended sign-in from this device. Contact the IT team." },
  REVOKED: { title: "Device access removed",
    body: "IT has removed this device. Ask the IT team for a new device setup code and enter it below." },
  EXPIRED: { title: "Device approval expired",
    body: "The approval for this device has ended. Ask the IT team for a device setup code and enter it below." },
  COMPROMISED: { title: "Device blocked", body: "This device has been blocked for security reasons. Contact the IT team." },
  LIMIT_REACHED: { title: "Device limit reached",
    body: "You already have the maximum number of approved devices. Remove one under My security on an approved device, or ask IT." },
  MOBILE_BLOCKED: { title: "Mobile sign-in disabled", body: "Your account is not permitted to sign in from mobile devices." },
  PROOF_REQUIRED: { title: "Secure device check unavailable",
    body: "This browser cannot keep a secure device key (private windows and blocked site storage prevent it). Use a normal browser window." }
};

const SETUP_CODE_STATES = new Set<DeviceState>(["PENDING_APPROVAL", "REJECTED", "REVOKED", "EXPIRED"]);

export function LoginForm()
{
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<"email" | "authenticator" | "email-and-authenticator" | "setup-code" | null>(null);
  const [deviceState, setDeviceState] = useState<DeviceState | null>(null);
  const needsEmail = challenge === "email" || challenge === "email-and-authenticator";
  const needsAuthenticator = challenge === "authenticator" || challenge === "email-and-authenticator";
  const needsSetupCode = challenge === "setup-code";
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>)
  {
    event.preventDefault(); setBusy(true); setError(""); setDeviceState(null);
    const form = new FormData(event.currentTarget);
    const resend = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("name") === "resend";
    try
    {
      const input = { username: form.get("username"), password: form.get("password"),
        code: resend ? undefined : form.get("code") || undefined,
        emailCode: resend ? undefined : form.get("emailCode") || undefined };

      const login = async (data: object) => fetch("/api/auth/login", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...data, device: await deviceProof() })
      });
      let response = await login(input);
      if (response.status === 428)
      {
        const body = await response.json();
        if (body.challenge === "passkey")
        {
          setChallenge(null);
          setError("");
          const options = readPasskeyOptions(body);
          const passkeyResponse = await authenticatePasskey(options);
          response = await login({ username: input.username, password: input.password,
            passkeyId: options.id, passkeyResponse });
        } else
        {
          const requested = body.challenge;
          const next = requested === "email" || requested === "email-and-authenticator" || requested === "setup-code"
            ? requested : "authenticator";
          setChallenge(next);
          setError(next === "setup-code"
            ? "New device. Enter the one-time device setup code the IT team gave you. You only need it once on this device."
            : next !== "authenticator"
            ? "Check your email for a six-digit code. You can request a new code after one minute."
            : "Enter the six-digit authenticator code, a recovery code or an IT device setup code.");
          return;
        }
      }
      if (response.status === 403)
      {
        const body = await response.json() as
        { deviceState?: DeviceState; error?: string };
        if (body.deviceState && body.deviceState in DEVICE_MESSAGES)
        {

          setChallenge(SETUP_CODE_STATES.has(body.deviceState) ? "setup-code" : null);
          setDeviceState(body.deviceState); return;
        }
      }
      if (!response.ok)
      { setError((await response.json()).error || "Sign in failed"); return; }
      const session = await response.json() as
      { enrollmentRequired?: boolean };
      router.replace(session.enrollmentRequired ? "/workspace/account/enroll-mfa" : "/workspace");
      router.refresh();
    } catch (ex)
    { setError(passkeyError(ex)); } finally
    { setBusy(false); }
  }
  async function renew()
  {
    await forgetDeviceKey();
    setDeviceState(null);
    setError("This browser will register as a new device. Sign in again to send the request to IT.");
  }
  const notice = deviceState ? DEVICE_MESSAGES[deviceState] : null;
  return <form onSubmit={submit} className="stack">
    <label>Username<input name="username" autoComplete="username" maxLength={254}
      placeholder="Username or company email" required /></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
    {needsEmail && <label>Email verification code
      <input name="emailCode" type="text" inputMode="numeric" autoComplete="one-time-code"
        maxLength={6} pattern="[0-9]{6}" placeholder="123456" required />
    </label>}
    {needsAuthenticator && <label>Authenticator, recovery or IT setup code
      <input name="code" type="text" inputMode="text" autoComplete={needsEmail ? "off" : "one-time-code"}
        maxLength={40} placeholder="123456 or SHL-XXXX-XXXX" required />
    </label>}
    {needsSetupCode && <label>Device setup code from IT
      <input name="code" type="text" inputMode="text" autoComplete="off" autoCapitalize="characters"
        maxLength={20} placeholder="SHL-XXXX-XXXX" pattern="\s*[Ss][Hh][Ll]-?[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}\s*" required />
    </label>}
    {needsEmail && <button type="submit" name="resend" formNoValidate disabled={busy}>
      Send another code
    </button>}
    {notice && <div role="status" className="device-notice">
      <strong>{notice.title}</strong><p>{notice.body}</p>
      {notice.renew && <button type="button" onClick={() => void renew()} disabled={busy}>
        Request new device access
      </button>}
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
    <button className="primary" disabled={busy}>
      {busy ? "Signing in…" : deviceState === "PENDING_APPROVAL" ? "Check again →" : "Sign in →"}
    </button>
  </form>;
}
