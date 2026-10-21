"use client";

/**
 * SENTINEL device key. Each browser profile holds one ECDSA P-256 key pair created with
 * extractable=false and kept in IndexedDB, where it is scoped to this origin. Script on this origin can
 * ask the browser to sign with it, but cannot read or export the private key. The server only ever sees
 * the public key and signatures over single-use challenges.
 *
 * Limits (also in docs/security/sentinel-device-auth.md): the key is software-backed browser storage,
 * not a hardware attestation. Clearing site data, reinstalling the browser, or a private window removes
 * it, and the device then has to be enrolled and approved again. Malware running as the user can use
 * the key while the browser profile is unlocked, although it cannot copy it to another machine.
 */

const DB_NAME = "shl-sentinel";
const STORE = "device";
const KEY_ID = "primary";
const PREFIX = "shl-device-proof/v1";

export type DeviceProof =
{
  publicKey: string; challengeId: string; signature: string;
  name: string; browser: string; os: string; mobile: boolean;
};

function b64url(bytes: ArrayBuffer): string
{
  let text = "";
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function hex(bytes: ArrayBuffer): string
{
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function open(): Promise<IDBDatabase>
{
  return new Promise((resolve, reject) =>
  {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T>
{
  const db = await open();
  try
  {
    return await new Promise<T>((resolve, reject) =>
    {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally
  { db.close(); }
}

async function loadOrCreate(): Promise<CryptoKeyPair>
{
  const existing = await withStore<CryptoKeyPair | undefined>("readonly", s => s.get(KEY_ID));
  if (existing?.privateKey && existing.publicKey) return existing;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  await withStore("readwrite", s => s.put(pair, KEY_ID));
  return pair;
}

/** Forget this browser's key, e.g. after IT rejected or revoked it, so the next sign-in enrolls afresh. */
export async function forgetDeviceKey(): Promise<void>
{
  try
  { await withStore("readwrite", s => s.delete(KEY_ID)); } catch
  {                           }
}

function describe():
{ name: string; browser: string; os: string; mobile: boolean }
{
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS"
    : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown OS";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome"
    : /Safari\//.test(ua) ? "Safari" : "Browser";
  const mobile = /Mobi|Android|iPhone|iPad/.test(ua);
  return { name: `${os} · ${browser}`, browser, os, mobile };
}

/**
 * Fetches a fresh single-use challenge and signs it with this browser's key. Returns undefined when the
 * server has device binding switched off or this browser cannot hold a non-extractable key; the server
 * then falls back to full authentication and never to weaker checks.
 */
export async function deviceProof(): Promise<DeviceProof | undefined>
{
  if (typeof indexedDB === "undefined" || !crypto?.subtle) return undefined;
  try
  {
    const response = await fetch("/api/auth/device-challenge", { method: "POST" });
    if (!response.ok) return undefined;
    const challenge = await response.json() as
    { id: string; nonce: string; mode: string };
    if (challenge.mode === "OFF") return undefined;
    const pair = await loadOrCreate();
    const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
    const keyHash = hex(await crypto.subtle.digest("SHA-256", spki));
    const message = new TextEncoder().encode(`${PREFIX}\n${challenge.id}\n${challenge.nonce}\n${keyHash}`);
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, message);
    return { publicKey: b64url(spki), challengeId: challenge.id, signature: b64url(signature), ...describe() };
  } catch
  {
    return undefined;
  }
}
