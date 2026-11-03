/**
 * Keeps the owner's access key on this device, encrypted with a password they choose.
 * The password is never stored; without it the saved key cannot be read.
 */
const STORAGE_KEY = 'shl-admin-vault';
const ITERATIONS = 250_000;

type Vault =
{ v: 1; salt: string; iv: string; data: string };

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array)
{
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function hasVault(): boolean
{
  try
  { return !!localStorage.getItem(STORAGE_KEY); } catch
  { return false; }
}

export function clearVault()
{
  try
  { localStorage.removeItem(STORAGE_KEY); } catch
  {                           }
}

export async function saveVault(accessKey: string, password: string): Promise<void>
{
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(accessKey));
  const vault: Vault = { v: 1, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(encrypted)) };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(vault));
}

/** Returns the saved access key, or null when the password is wrong or nothing is saved. */
export async function openVault(password: string): Promise<string | null>
{
  try
  {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const vault = JSON.parse(raw) as Vault;
    const key = await deriveKey(password, fromB64(vault.salt));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(vault.iv) as BufferSource }, key, fromB64(vault.data) as BufferSource);
    return new TextDecoder().decode(plain);
  } catch
  {
    return null;
  }
}
