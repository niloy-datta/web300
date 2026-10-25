/**
 * Keeps copies of files uploaded from this browser (IndexedDB), so they open instantly in the viewer
 * and files too large to send through the server can still be viewed and downloaded here.
 */
const DB = "shl-vault-files", STORE = "files";

function open(): Promise<IDBDatabase>
{
  return new Promise((resolve, reject) =>
  {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T>
{
  const db = await open();
  try
  {
    return await new Promise<T>((resolve, reject) =>
    {
      const request = action(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally
  {
    db.close();
  }
}

export async function cacheFile(id: string, file: Blob)
{
  try
  { await run("readwrite", store => store.put(file, id)); } catch
  {                                                    }
}

export async function cachedFile(id: string): Promise<Blob | null>
{
  try
  { return (await run<Blob | undefined>("readonly", store => store.get(id))) ?? null; } catch
  { return null; }
}

export async function forgetFile(id: string)
{
  try
  { await run("readwrite", store => store.delete(id)); } catch
  {                         }
}

export async function sha256Hex(file: Blob)
{
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
