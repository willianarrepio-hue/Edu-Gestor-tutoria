export type OutboxCategory =
  | 'student'
  | 'agreement'
  | 'attendance'
  | 'evolution'
  | 'academic'
  | 'schedule'
  | 'collective'
  | 'access'
  | 'settings';

export type OutboxOperation = 'set' | 'update' | 'delete';
export type OutboxStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export interface OutboxConflictInfo {
  serverExists: boolean;
  serverUpdatedAt?: string | null;
  serverData?: Record<string, unknown>;
  detectedAt: number;
  changedFields: string[];
}

export interface OutboxItem {
  id: string;
  documentPath: string;
  operation: OutboxOperation;
  data?: Record<string, unknown>;
  merge?: boolean;
  category: OutboxCategory;
  label: string;
  status: OutboxStatus;
  retryCount: number;
  lastError?: string;
  baseUpdatedAt?: string;
  baseSnapshot?: Record<string, unknown>;
  requiresConflictCheck?: boolean;
  conflictInfo?: OutboxConflictInfo;
  createdAt: number;
  updatedAt: number;
}

export interface OutboxAuthMeta {
  key: 'firebaseAuth';
  token: string;
  expiresAt: number;
  uid: string;
  email: string | null;
  projectId: string;
  databaseId: string;
}

export const OUTBOX_DB_NAME = 'edumanage_outbox_db';
export const OUTBOX_DB_VERSION = 1;
export const OUTBOX_STORE_NAME = 'outbox';
export const OUTBOX_META_STORE = 'meta';
export const OUTBOX_SYNC_TAG = 'edumanage-firestore-outbox';

function openOutboxDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste navegador'));
      return;
    }

    const req = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OUTBOX_STORE_NAME)) {
        const store = db.createObjectStore(OUTBOX_STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_status', 'status', { unique: false });
        store.createIndex('by_createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(OUTBOX_META_STORE)) {
        db.createObjectStore(OUTBOX_META_STORE, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB Outbox'));
  });
}

export function inferOutboxCategory(documentPath: string, label = ''): OutboxCategory {
  const lowerLabel = label.toLowerCase();
  if (lowerLabel.includes('frequência') || lowerLabel.includes('frequencia') || lowerLabel.includes('chamada')) {
    return 'attendance';
  }
  if (documentPath.includes('/agreements/')) return 'agreement';
  if (documentPath.includes('/academic/')) return 'academic';
  if (documentPath.includes('/evolution/')) return 'evolution';
  if (documentPath.startsWith('schedules/')) return 'schedule';
  if (documentPath.startsWith('collective_tutoring/')) return 'collective';
  if (documentPath.startsWith('user_access/') || documentPath.startsWith('global_coordinators/')) return 'access';
  if (documentPath.startsWith('settings/')) return 'settings';
  return 'student';
}

export async function enqueueOutboxItem(item: OutboxItem): Promise<void> {
  const db = await openOutboxDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OUTBOX_STORE_NAME);
      store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function getOutboxItems(): Promise<OutboxItem[]> {
  try {
    const db = await openOutboxDB();
    try {
      return await new Promise<OutboxItem[]>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
        const store = tx.objectStore(OUTBOX_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const items = (req.result || []) as OutboxItem[];
          items.sort((a, b) => a.createdAt - b.createdAt);
          resolve(items);
        };
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function updateOutboxItem(
  id: string,
  patch: Partial<OutboxItem>
): Promise<void> {
  const db = await openOutboxDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OUTBOX_STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result as OutboxItem | undefined;
        if (existing) {
          store.put({
            ...existing,
            ...patch,
            updatedAt: Date.now()
          });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function removeOutboxItem(id: string): Promise<void> {
  try {
    const db = await openOutboxDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
        const store = tx.objectStore(OUTBOX_STORE_NAME);
        store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore cleanup error
  }
}

export async function saveAuthContextToOutboxMeta(meta: OutboxAuthMeta): Promise<void> {
  try {
    const db = await openOutboxDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_META_STORE, 'readwrite');
        tx.objectStore(OUTBOX_META_STORE).put(meta);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function clearAuthContextFromOutboxMeta(): Promise<void> {
  try {
    const db = await openOutboxDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_META_STORE, 'readwrite');
        tx.objectStore(OUTBOX_META_STORE).delete('firebaseAuth');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function registerServiceWorkerSync(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    const syncReg = registration as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    };
    if (syncReg.sync && typeof syncReg.sync.register === 'function') {
      await syncReg.sync.register(OUTBOX_SYNC_TAG);
      return true;
    }
  } catch {
    // SyncManager não suportado (ex: iOS Safari ou contexto restrito) - fallback via evento online
  }
  return false;
}
