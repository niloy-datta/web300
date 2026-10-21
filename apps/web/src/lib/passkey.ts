export type PasskeyOptions =
{ id: string; optionsJson: string };

export function passkeysSupported()
{
  return typeof PublicKeyCredential !== "undefined" &&
    typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function" &&
    typeof PublicKeyCredential.parseRequestOptionsFromJSON === "function";
}

export function readPasskeyOptions(value: unknown): PasskeyOptions
{
  if (value === null || typeof value !== "object" || !("id" in value) || !("optionsJson" in value) ||
      typeof value.id !== "string" || typeof value.optionsJson !== "string")
    throw new Error("The server returned invalid passkey options.");
  return { id: value.id, optionsJson: value.optionsJson };
}

export async function authenticatePasskey(options: PasskeyOptions)
{
  if (!passkeysSupported()) throw new Error("Update your browser to sign in with your passkey.");
  const { publicKey } = JSON.parse(options.optionsJson);
  const credential = await navigator.credentials.get({
    publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(publicKey)
  });
  if (!(credential instanceof PublicKeyCredential)) throw new Error("Passkey sign-in was canceled.");
  return JSON.stringify(credential.toJSON());
}

export async function registerPasskey(options: PasskeyOptions)
{
  if (!passkeysSupported()) throw new Error("This browser does not support passkeys.");
  const { publicKey } = JSON.parse(options.optionsJson);
  const credential = await navigator.credentials.create({
    publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(publicKey)
  });
  if (!(credential instanceof PublicKeyCredential)) throw new Error("Passkey setup was canceled.");
  return JSON.stringify(credential.toJSON());
}

export function passkeyError(error: unknown)
{
  if (error instanceof DOMException && error.name === "NotAllowedError")
    return "The passkey request was canceled or timed out. Try again.";
  if (error instanceof Error) return error.message;
  return "The passkey request failed.";
}
