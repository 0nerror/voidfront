const NAME = 'voidfront';
const VERSION = 1;
export const STORES = ['saves', 'profile'] as const;
export type StoreName = (typeof STORES)[number];

/** The little of a database that saving needs. Two implementations: the browser's, and memory. */
export interface Vault {
  /** False when nothing will outlive this page. */
  readonly durable: boolean;
  get(store: StoreName, key: string): Promise<unknown>;
  all(store: StoreName): Promise<unknown[]>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  remove(store: StoreName, key: string): Promise<void>;
}

export function memoryVault(): Vault {
  const data = new Map<StoreName, Map<string, unknown>>(STORES.map((s) => [s, new Map()]));
  return {
    durable: false,
    get: async (s, k) => structuredClone(data.get(s)!.get(k)),
    all: async (s) => [...data.get(s)!.values()].map((v) => structuredClone(v)),
    put: async (s, k, v) => void data.get(s)!.set(k, structuredClone(v)),
    remove: async (s, k) => void data.get(s)!.delete(k),
  };
}

/** Open the browser's database, or fall back to memory where storage is blocked. */
export async function openVault(): Promise<Vault> {
  let db: IDBDatabase;
  try {
    db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = () => {
        for (const s of STORES) if (!request.result.objectStoreNames.contains(s)) request.result.createObjectStore(s);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Storage refused'));
      request.onblocked = () => reject(new Error('Storage is busy in another tab'));
    });
  } catch {
    return memoryVault();
  }
  db.onversionchange = () => db.close();
  const run = <T>(store: StoreName, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = work(tx.objectStore(store));
      // A write only counts once its transaction has landed
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? request.error ?? new Error('Storage failed'));
    });
  return {
    durable: true,
    get: (s, k) => run(s, 'readonly', (o) => o.get(k)),
    all: (s) => run(s, 'readonly', (o) => o.getAll()),
    put: async (s, k, v) => void (await run(s, 'readwrite', (o) => o.put(v, k))),
    remove: async (s, k) => void (await run(s, 'readwrite', (o) => o.delete(k))),
  };
}
