/// <reference lib="es2022" />
import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches, matchPrecache } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import type { OutboxAuthMeta, OutboxItem } from './lib/outbox';

interface PrecacheEntry {
  url: string;
  revision?: string | null;
}

declare global {
  interface Window {
    __WB_MANIFEST: Array<PrecacheEntry | string>;
  }
}

interface SWClient {
  id: string;
  postMessage: (message: unknown) => void;
}

interface SWExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWSyncEvent extends SWExtendableEvent {
  tag: string;
}

interface SWMessageEvent extends SWExtendableEvent {
  data: any;
  ports?: readonly MessagePort[];
}

interface SWScope {
  skipWaiting: () => Promise<void>;
  clients: {
    matchAll: (options?: { type?: 'window' | 'worker' | 'sharedworker' | 'all'; includeUncontrolled?: boolean }) => Promise<SWClient[]>;
  };
  addEventListener: {
    (type: 'sync', listener: (event: SWSyncEvent) => void): void;
    (type: 'message', listener: (event: SWMessageEvent) => void): void;
    (type: string, listener: (event: any) => void): void;
  };
}

const sw = self as unknown as SWScope;

clientsClaim();
sw.skipWaiting();

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

const BASE_PATH = (import.meta as any).env?.BASE_URL || '/';

// Cache de navegação compatível com / e /?family=... e /?print=true&id=... (incluindo subpastas como GitHub Pages)
const navigationStrategy = new NetworkFirst({
  cacheName: 'edumanage-pages-cache',
  networkTimeoutSeconds: 3,
  plugins: [
    new CacheableResponsePlugin({
      statuses: [0, 200]
    }),
    {
      cacheKeyWillBeUsed: async ({ request }) => {
        const url = new URL(request.url);
        const normalizedBase = BASE_PATH.endsWith('/') ? BASE_PATH : `${BASE_PATH}/`;
        if (
          (url.pathname === normalizedBase || url.pathname === normalizedBase.replace(/\/$/, '')) &&
          (url.searchParams.has('family') || url.searchParams.has('print') || url.searchParams.has('id'))
        ) {
          return `${url.origin}${normalizedBase}`;
        }
        return request.url;
      }
    }
  ]
});

registerRoute(
  ({ request }) => request.mode === 'navigate',
  async (options) => {
    try {
      const response = await navigationStrategy.handle(options);
      if (response) return response;
    } catch {
      // Fallback para shell pré-cacheados em produção
    }
    const normalizedBase = BASE_PATH.endsWith('/') ? BASE_PATH : `${BASE_PATH}/`;
    const precached =
      (await matchPrecache(`${normalizedBase}index.html`)) ||
      (await matchPrecache('/index.html')) ||
      (await matchPrecache('index.html'));
    if (precached) return precached;
    return fetch(options.request);
  }
);

// Cache para Google Fonts
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200]
      })
    ]
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200]
      })
    ]
  })
);

// Cache para API de feriados (BrasilAPI)
registerRoute(
  ({ url }) => url.href.startsWith('https://brasilapi.com.br/api/'),
  new NetworkFirst({
    cacheName: 'brasilapi-holidays-cache',
    networkTimeoutSeconds: 4,
    plugins: [
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 30
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200]
      })
    ]
  })
);

// ---------- Outbox Pattern Background Sync no Service Worker ----------

const OUTBOX_DB_NAME = 'edumanage_outbox_db';
const OUTBOX_DB_VERSION = 1;
const OUTBOX_STORE_NAME = 'outbox';
const OUTBOX_META_STORE = 'meta';
const OUTBOX_SYNC_TAG = 'edumanage-firestore-outbox';

function openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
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
    req.onerror = () => reject(req.error);
  });
}

async function readAllOutboxItems(db: IDBDatabase): Promise<OutboxItem[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
    const req = tx.objectStore(OUTBOX_STORE_NAME).getAll();
    req.onsuccess = () => {
      const items = (req.result || []) as OutboxItem[];
      items.sort((a, b) => a.createdAt - b.createdAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

async function readAuthMeta(db: IDBDatabase): Promise<OutboxAuthMeta | null> {
  return new Promise((resolve) => {
    const tx = db.transaction(OUTBOX_META_STORE, 'readonly');
    const req = tx.objectStore(OUTBOX_META_STORE).get('firebaseAuth');
    req.onsuccess = () => resolve((req.result as OutboxAuthMeta) || null);
    req.onerror = () => resolve(null);
  });
}

async function deleteOutboxItemIDB(db: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
    tx.objectStore(OUTBOX_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((v) => v !== undefined).map((v) => toFirestoreValue(v))
      }
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function encodeDocumentFields(data: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

async function replayViaFirestoreRest(item: OutboxItem, authMeta: OutboxAuthMeta): Promise<boolean> {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${authMeta.projectId}/databases/${authMeta.databaseId}/documents/${item.documentPath}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${authMeta.token}`,
    'Content-Type': 'application/json'
  };

  if (item.operation === 'delete') {
    const res = await fetch(baseUrl, { method: 'DELETE', headers });
    return res.ok || res.status === 404;
  }

  const payloadData = item.data || {};
  const fieldNames = Object.keys(payloadData).filter((k) => payloadData[k] !== undefined);
  const url = new URL(baseUrl);

  if (item.operation === 'update' || item.merge) {
    fieldNames.forEach((field) => {
      url.searchParams.append('updateMask.fieldPaths', field);
    });
  }

  const res = await fetch(url.toString(), {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      fields: encodeDocumentFields(payloadData)
    })
  });

  if (res.status === 401 || res.status === 403) {
    // Token expirado ou sem permissão em segundo plano: mantém no Outbox para o próximo login/aba ativa
    return false;
  }

  if (!res.ok) {
    throw new Error(`Firestore REST HTTP ${res.status}`);
  }

  return true;
}

async function syncOutboxInBackground(): Promise<void> {
  const clients = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });

  // Se houver abas abertas do aplicativo, delega ao cliente (que possui SDK Firebase + Auth renovado)
  if (clients.length > 0) {
    clients.forEach((client) => {
      client.postMessage({ type: 'SW_SYNC_OUTBOX' });
    });
    return;
  }

  // Sem abas abertas: o Service Worker sincroniza diretamente o Outbox do IndexedDB via Firestore REST
  let db: IDBDatabase | null = null;
  try {
    db = await openIDB();
    const items = await readAllOutboxItems(db);
    // Itens existentes que exigem verificação de conflito aguardam a abertura do app para validação segura
    const pending = items.filter((item) => item.status === 'pending' && !item.requiresConflictCheck);
    if (pending.length === 0) return;

    const authMeta = await readAuthMeta(db);
    if (!authMeta || !authMeta.token || Date.now() >= authMeta.expiresAt) {
      // Sem token válido em segundo plano: permanece salvo no IndexedDB para sincronizar ao abrir o app
      return;
    }

    for (const item of pending) {
      const committed = await replayViaFirestoreRest(item, authMeta);
      if (committed) {
        await deleteOutboxItemIDB(db, item.id);
      }
    }
  } finally {
    db?.close();
  }
}

sw.addEventListener('sync', (event: SWSyncEvent) => {
  if (event.tag === OUTBOX_SYNC_TAG) {
    event.waitUntil(syncOutboxInBackground());
  }
});

sw.addEventListener('message', (event: SWMessageEvent) => {
  if (event.data?.type === 'SKIP_WAITING') {
    sw.skipWaiting();
  } else if (event.data?.type === 'SYNC_OUTBOX_NOW') {
    event.waitUntil(syncOutboxInBackground());
  }
});
