import type {ERPStateSnapshot, SyncOperation} from '../types/erp.ts';

const DB_NAME = 'stockledger_offline_db';
const DB_VERSION = 1;
const STORE_SNAPSHOT = 'snapshot';
const STORE_QUEUE = 'sync_queue';
const STORE_META = 'meta';

function snapshotKey(storeId: string): string {
  return `primary_${storeId}`;
}

function queuePrefix(storeId: string): string {
  return `${storeId}::`;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOT)) {
        db.createObjectStore(STORE_SNAPSHOT);
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function readSnapshotFromIDB(storeId: string): Promise<ERPStateSnapshot | null> {
  const key = snapshotKey(storeId);
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOT, 'readonly');
      const store = tx.objectStore(STORE_SNAPSHOT);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as ERPStateSnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(`stockledger_fallback_${key}`);
      return raw ? (JSON.parse(raw) as ERPStateSnapshot) : null;
    } catch {
      return null;
    }
  }
}

export async function writeSnapshotToIDB(
  storeId: string,
  snapshot: ERPStateSnapshot
): Promise<void> {
  const key = snapshotKey(storeId);
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOT, 'readwrite');
      tx.objectStore(STORE_SNAPSHOT).put(snapshot, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(`stockledger_fallback_${key}`, JSON.stringify(snapshot));
    } catch {
      // Ignore quota failures
    }
  }
}

export async function readSyncQueueFromIDB(storeId: string): Promise<SyncOperation[]> {
  const prefix = queuePrefix(storeId);
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => {
        const all = (req.result as (SyncOperation & {storeKey?: string})[] | undefined) ?? [];
        const filtered = all
          .filter((item) => item.id.startsWith(prefix))
          .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
        resolve(filtered);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem(`stockledger_fallback_queue_${storeId}`);
      return raw ? (JSON.parse(raw) as SyncOperation[]) : [];
    } catch {
      return [];
    }
  }
}

export async function enqueueSyncOperationIDB(
  storeId: string,
  op: SyncOperation
): Promise<void> {
  const scopedOp: SyncOperation = {
    ...op,
    id: op.id.startsWith(queuePrefix(storeId)) ? op.id : `${queuePrefix(storeId)}${op.id}`,
  };
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).put(scopedOp);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      const existing = await readSyncQueueFromIDB(storeId);
      existing.push(scopedOp);
      localStorage.setItem(`stockledger_fallback_queue_${storeId}`, JSON.stringify(existing));
    } catch {
      // Ignore
    }
  }
}

export async function replaceSyncQueueIDB(storeId: string, ops: SyncOperation[]): Promise<void> {
  const prefix = queuePrefix(storeId);
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      const store = tx.objectStore(STORE_QUEUE);
      const getReq = store.getAllKeys();
      getReq.onsuccess = () => {
        const keys = (getReq.result as string[]) ?? [];
        for (const key of keys) {
          if (typeof key === 'string' && key.startsWith(prefix)) {
            store.delete(key);
          }
        }
        for (const op of ops) {
          const scopedOp = op.id.startsWith(prefix) ? op : {...op, id: `${prefix}${op.id}`};
          store.put(scopedOp);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try {
      localStorage.setItem(`stockledger_fallback_queue_${storeId}`, JSON.stringify(ops));
    } catch {
      // Ignore
    }
  }
}

export async function readMetaValue<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? (req.result as T) : fallback);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return fallback;
  }
}

export async function writeMetaValue<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}
