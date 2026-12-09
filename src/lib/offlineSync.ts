import { useEffect, useState, useCallback } from 'react';
import {
  DocumentReference,
  DocumentData,
  DocumentSnapshot,
  Query,
  QuerySnapshot,
  QueryDocumentSnapshot,
  CollectionReference,
  SetOptions,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  getDocFromCache,
  getDocsFromCache,
  getDocFromServer,
  waitForPendingWrites,
  enableNetwork,
  doc,
  collection,
  query,
  where,
  or,
  orderBy,
  limit
} from 'firebase/firestore';
import { db, isStudentAssociatedWithUser, normalizeEmail } from './firebase';
import { Student } from '../types';
import {
  OutboxItem,
  OutboxCategory,
  OutboxOperation,
  OutboxConflictInfo,
  enqueueOutboxItem,
  getOutboxItems,
  updateOutboxItem,
  removeOutboxItem,
  inferOutboxCategory,
  registerServiceWorkerSync
} from './outbox';

const SYNC_EVENT_NAME = 'edumanage:synced';
const OFFLINE_READY_META_PREFIX = 'edumanage_offline_ready_meta_';

export interface PendingSyncOp {
  id: string;
  documentPath: string;
  operation: OutboxOperation;
  label: string;
  category: OutboxCategory;
  status: OutboxItem['status'];
  timestamp: number;
  lastError?: string;
  data?: Record<string, unknown>;
  baseUpdatedAt?: string;
  baseSnapshot?: Record<string, unknown>;
  conflictInfo?: OutboxConflictInfo;
}

export interface OfflineReadyMeta {
  lastPreparedAt: string;
  studentsCount: number;
  schedulesCount: number;
  collectiveCount: number;
  userEmail: string;
}

export interface OfflinePrepProgress {
  phase: 'students' | 'schedules' | 'collective' | 'details' | 'done';
  label: string;
  done: number;
  total: number;
}

interface SyncStateSnapshot {
  isOnline: boolean;
  pendingOps: PendingSyncOp[];
  isSyncing: boolean;
  justSyncedCount: number;
  lastSyncedAt: string | null;
  outboxVersion: number;
}

const syncState: SyncStateSnapshot = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pendingOps: [],
  isSyncing: false,
  justSyncedCount: 0,
  lastSyncedAt: null,
  outboxVersion: 0
};

let outboxItemsCache: OutboxItem[] = [];
const listeners = new Set<() => void>();
const offlineReadyListeners = new Set<() => void>();
let justSyncedTimer: ReturnType<typeof setTimeout> | null = null;
let initializedGlobalListeners = false;

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

function notifyOfflineReadyListeners() {
  offlineReadyListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

function mapOutboxToPendingOps(items: OutboxItem[]): PendingSyncOp[] {
  return items.map((item) => ({
    id: item.id,
    documentPath: item.documentPath,
    operation: item.operation,
    label: item.label,
    category: item.category,
    status: item.status,
    timestamp: item.createdAt,
    lastError: item.lastError,
    data: item.data,
    baseUpdatedAt: item.baseUpdatedAt,
    baseSnapshot: item.baseSnapshot,
    conflictInfo: item.conflictInfo
  }));
}

export async function refreshOutboxState(): Promise<OutboxItem[]> {
  const items = await getOutboxItems();
  outboxItemsCache = items;
  syncState.pendingOps = mapOutboxToPendingOps(items);
  syncState.outboxVersion += 1;
  notifyListeners();
  return items;
}

function markJustSynced(count: number) {
  if (count <= 0) return;
  syncState.justSyncedCount = count;
  syncState.lastSyncedAt = new Date().toISOString();
  notifyListeners();

  if (justSyncedTimer) clearTimeout(justSyncedTimer);
  justSyncedTimer = setTimeout(() => {
    syncState.justSyncedCount = 0;
    notifyListeners();
  }, 5000);

  try {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT_NAME, { detail: { count } }));
  } catch {
    // ignore
  }
}

function isOfflineOrNetworkError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to get document') ||
    msg.includes('unavailable')
  );
}

function isPermanentPermissionOrInvalidError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '').toLowerCase();
  return (
    code === 'permission-denied' ||
    code === 'invalid-argument' ||
    msg.includes('permission') ||
    msg.includes('missing or insufficient permissions')
  );
}

function sanitizeForOutbox(data: unknown): Record<string, unknown> | undefined {
  if (!data || typeof data !== 'object') return undefined;
  try {
    return JSON.parse(JSON.stringify(data));
  } catch {
    return data as Record<string, unknown>;
  }
}

const VOLATILE_TIMESTAMP_KEYS = new Set(['updatedAt', 'lastModified', 'requestedAt']);

function canonicalizeValue(val: unknown, ignoreVolatile: boolean): unknown {
  if (val === null || val === undefined) return null;
  if (Array.isArray(val)) {
    return val.map((item) => canonicalizeValue(item, ignoreVolatile));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(val as Record<string, unknown>).sort();
    for (const key of keys) {
      if (ignoreVolatile && VOLATILE_TIMESTAMP_KEYS.has(key)) continue;
      const v = (val as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = canonicalizeValue(v, ignoreVolatile);
      }
    }
    return out;
  }
  return val;
}

function areDocsEquivalent(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
  ignoreVolatile = true
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    JSON.stringify(canonicalizeValue(a, ignoreVolatile)) ===
    JSON.stringify(canonicalizeValue(b, ignoreVolatile))
  );
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome',
  class: 'Turma',
  phone: 'Telefone',
  address: 'Endereço',
  birthDate: 'Data de Nascimento',
  tutorName: 'Nome do Tutor',
  tutorContact: 'Contato do Tutor',
  family: 'Dados Familiares',
  visionOfFuture: 'Sonhos e Projeto de Vida',
  grades: 'Notas / Rendimento',
  weeklyRecords: 'Frequência Semanal',
  attendance: 'Frequência Geral',
  list: 'Lista de Combinados',
  date: 'Data do Atendimento',
  startTime: 'Horário Inicial',
  endTime: 'Horário Final',
  status: 'Status',
  notes: 'Observações',
  observations: 'Observações',
  theme: 'Tema / Pauta',
  summary: 'Resumo',
  presentStudentIds: 'Lista de Presença',
  isArchived: 'Arquivamento',
  archivedReason: 'Motivo de Arquivamento',
  familyPassword: 'Senha da Família',
  familyAccessStatus: 'Status Acesso Familiar',
  approvedProfessors: 'Professores Autorizados'
};

function computeChangedFields(
  baseData: Record<string, unknown> | undefined,
  serverData: Record<string, unknown> | undefined,
  localData: Record<string, unknown> | undefined
): string[] {
  const keys = new Set<string>([
    ...Object.keys(baseData || {}),
    ...Object.keys(serverData || {}),
    ...Object.keys(localData || {})
  ]);

  const changed: string[] = [];
  keys.forEach((key) => {
    if (VOLATILE_TIMESTAMP_KEYS.has(key)) return;
    const sVal = serverData?.[key];
    const bVal = baseData?.[key];
    const lVal = localData?.[key];
    const serverMoved =
      baseData !== undefined
        ? JSON.stringify(canonicalizeValue(bVal, true)) !==
          JSON.stringify(canonicalizeValue(sVal, true))
        : JSON.stringify(canonicalizeValue(sVal, true)) !==
          JSON.stringify(canonicalizeValue(lVal, true));

    if (serverMoved) {
      changed.push(FIELD_LABELS[key] || key);
    }
  });

  return Array.from(new Set(changed)).slice(0, 8);
}

async function replayOutboxItemWithSdk(item: OutboxItem): Promise<void> {
  const ref = doc(db, item.documentPath);
  if (item.operation === 'delete') {
    await deleteDoc(ref);
  } else if (item.operation === 'update') {
    await updateDoc(ref, (item.data || {}) as any);
  } else {
    const cleanData = (item.data || {}) as DocumentData;
    if (item.merge) {
      await setDoc(ref, cleanData, { merge: true });
    } else {
      await setDoc(ref, cleanData);
    }
  }
}

async function detectServerConflict(
  item: OutboxItem
): Promise<{ hasConflict: boolean; alreadyResolvedOnServer?: boolean; conflictInfo?: OutboxConflictInfo }> {
  const ref = doc(db, item.documentPath);
  const serverSnap = await Promise.race([
    getDocFromServer(ref),
    new Promise<DocumentSnapshot<DocumentData>>((_, reject) =>
      setTimeout(() => reject(new Error('conflict-check-timeout')), 6000)
    )
  ]);

  if (item.operation === 'delete') {
    if (!serverSnap.exists()) {
      return { hasConflict: false, alreadyResolvedOnServer: true };
    }
    const serverData = sanitizeForOutbox(serverSnap.data()) || {};
    const serverUpdatedAt =
      typeof serverData.updatedAt === 'string' ? serverData.updatedAt : null;

    const serverChanged =
      item.baseUpdatedAt && serverUpdatedAt
        ? serverUpdatedAt !== item.baseUpdatedAt
        : item.baseSnapshot
        ? !areDocsEquivalent(item.baseSnapshot, serverData, true)
        : false;

    if (serverChanged) {
      return {
        hasConflict: true,
        conflictInfo: {
          serverExists: true,
          serverUpdatedAt,
          serverData,
          detectedAt: Date.now(),
          changedFields: computeChangedFields(item.baseSnapshot, serverData, undefined)
        }
      };
    }
    return { hasConflict: false };
  }

  if (!serverSnap.exists()) {
    if (item.operation === 'update') {
      return {
        hasConflict: true,
        conflictInfo: {
          serverExists: false,
          serverUpdatedAt: null,
          serverData: undefined,
          detectedAt: Date.now(),
          changedFields: ['Registro excluído no servidor enquanto estava offline']
        }
      };
    }
    return { hasConflict: false };
  }

  const serverData = sanitizeForOutbox(serverSnap.data()) || {};
  const serverUpdatedAt =
    typeof serverData.updatedAt === 'string' ? serverData.updatedAt : null;

  const serverChanged =
    item.baseUpdatedAt && serverUpdatedAt
      ? serverUpdatedAt !== item.baseUpdatedAt
      : item.baseSnapshot
      ? !areDocsEquivalent(item.baseSnapshot, serverData, true)
      : false;

  if (!serverChanged) {
    return { hasConflict: false };
  }

  // Verifica se a versão do servidor já equivale exatamente ao que o usuário salvou localmente
  if (item.data && item.operation === 'set' && !item.merge && areDocsEquivalent(item.data, serverData, true)) {
    return { hasConflict: false, alreadyResolvedOnServer: true };
  }

  if (item.data && (item.operation === 'update' || item.merge)) {
    const mergedProjection = { ...(item.baseSnapshot || {}), ...item.data };
    if (areDocsEquivalent(mergedProjection, serverData, true)) {
      return { hasConflict: false, alreadyResolvedOnServer: true };
    }
  }

  return {
    hasConflict: true,
    conflictInfo: {
      serverExists: true,
      serverUpdatedAt,
      serverData,
      detectedAt: Date.now(),
      changedFields: computeChangedFields(item.baseSnapshot, serverData, item.data)
    }
  };
}

export async function syncPendingWritesNow(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    syncState.isOnline = false;
    await refreshOutboxState();
    return false;
  }

  if (syncState.isSyncing) return false;

  const items = await getOutboxItems();
  const actionable = items.filter((item) => item.status === 'pending' || item.status === 'syncing');

  if (actionable.length === 0) {
    await refreshOutboxState();
    return true;
  }

  syncState.isSyncing = true;
  notifyListeners();

  let syncedCount = 0;

  try {
    try {
      await enableNetwork(db);
    } catch {
      // ignore if already enabled
    }

    // 1. Reenvia cada item pendente no Outbox IndexedDB em ordem cronológica (com guarda de conflito)
    for (const item of actionable) {
      try {
        await updateOutboxItem(item.id, { status: 'syncing' });

        if (item.requiresConflictCheck) {
          const check = await detectServerConflict(item);
          if (check.alreadyResolvedOnServer) {
            await removeOutboxItem(item.id);
            syncedCount++;
            continue;
          }
          if (check.hasConflict && check.conflictInfo) {
            await updateOutboxItem(item.id, {
              status: 'conflict',
              conflictInfo: check.conflictInfo,
              lastError: 'Alteração divergente no servidor detectada antes da sincronização.'
            });
            await refreshOutboxState();
            continue;
          }
        }

        await Promise.race([
          replayOutboxItemWithSdk(item),
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error('sync-item-timeout')), 8000)
          )
        ]);
        await removeOutboxItem(item.id);
        syncedCount++;
      } catch (err) {
        if (isPermanentPermissionOrInvalidError(err)) {
          await updateOutboxItem(item.id, {
            status: 'failed',
            retryCount: (item.retryCount || 0) + 1,
            lastError: err instanceof Error ? err.message : 'Erro de permissão no Firestore'
          });
        } else {
          await updateOutboxItem(item.id, {
            status: 'pending',
            retryCount: (item.retryCount || 0) + 1,
            lastError: err instanceof Error ? err.message : 'Aguardando conexão estável'
          });
          throw err;
        }
      }
    }

    // 2. Garante flush de quaisquer mutações pendentes internas do SDK Firestore
    await Promise.race([
      waitForPendingWrites(db),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error('sync-timeout')), 10000)
      )
    ]);

    await refreshOutboxState();
    syncState.isSyncing = false;

    if (syncedCount > 0) {
      markJustSynced(syncedCount);
    } else {
      syncState.lastSyncedAt = new Date().toISOString();
      try {
        window.dispatchEvent(new CustomEvent(SYNC_EVENT_NAME, { detail: { count: 0 } }));
      } catch {
        // ignore
      }
      notifyListeners();
    }
    return true;
  } catch (err) {
    console.warn('Sincronização Outbox adiada (conexão instável ou pendente):', err);
    await refreshOutboxState();
    syncState.isSyncing = false;
    notifyListeners();
    return false;
  }
}

export async function resolveConflictKeepLocal(id: string): Promise<boolean> {
  await updateOutboxItem(id, {
    status: 'pending',
    requiresConflictCheck: false,
    conflictInfo: undefined,
    lastError: undefined
  });
  await refreshOutboxState();
  return syncPendingWritesNow();
}

export async function resolveConflictUseServer(id: string): Promise<void> {
  const items = await getOutboxItems();
  const target = items.find((i) => i.id === id);
  await removeOutboxItem(id);

  if (target) {
    try {
      await Promise.race([
        getDocFromServer(doc(db, target.documentPath)),
        new Promise((resolve) => setTimeout(resolve, 4000))
      ]);
    } catch {
      // ignore if deleted on server or offline
    }
  }

  await refreshOutboxState();
  try {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT_NAME, { detail: { count: 1 } }));
  } catch {
    // ignore
  }
}

export async function discardFailedOutboxItem(id: string): Promise<void> {
  await removeOutboxItem(id);
  await refreshOutboxState();
}

export async function retryFailedOutboxItems(): Promise<boolean> {
  const items = await getOutboxItems();
  for (const item of items) {
    if (item.status === 'failed') {
      await updateOutboxItem(item.id, { status: 'pending', lastError: undefined });
    }
  }
  await refreshOutboxState();
  return syncPendingWritesNow();
}

function ensureGlobalSyncListeners() {
  if (initializedGlobalListeners || typeof window === 'undefined') return;
  initializedGlobalListeners = true;

  // Carrega pendências salvas no IndexedDB na inicialização
  refreshOutboxState().then((items) => {
    if (navigator.onLine && items.some((i) => i.status === 'pending' || i.status === 'syncing')) {
      setTimeout(() => {
        syncPendingWritesNow();
      }, 900);
    }
  });

  const handleOnline = () => {
    syncState.isOnline = true;
    notifyListeners();
    setTimeout(() => {
      syncPendingWritesNow();
    }, 500);
  };

  const handleOffline = () => {
    syncState.isOnline = false;
    syncState.isSyncing = false;
    notifyListeners();
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  // Escuta gatilhos enviados pelo Service Worker (Background Sync 'edumanage-firestore-outbox')
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'SW_SYNC_OUTBOX') {
        syncPendingWritesNow();
      }
    });
  }
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    ensureGlobalSyncListeners();
    const update = () => setIsOnline(syncState.isOnline);
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);

  return isOnline;
}

export function useOutboxVersion(): number {
  const [version, setVersion] = useState(syncState.outboxVersion);

  useEffect(() => {
    ensureGlobalSyncListeners();
    const update = () => setVersion(syncState.outboxVersion);
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);

  return version;
}

export function useOfflineSync() {
  const [snapshot, setSnapshot] = useState<SyncStateSnapshot>(() => ({ ...syncState }));

  useEffect(() => {
    ensureGlobalSyncListeners();
    const update = () => setSnapshot({ ...syncState });
    listeners.add(update);
    update();
    refreshOutboxState();
    return () => {
      listeners.delete(update);
    };
  }, []);

  const syncNow = useCallback(() => {
    return syncPendingWritesNow();
  }, []);

  const conflictOps = snapshot.pendingOps.filter((o) => o.status === 'conflict');

  return {
    isOnline: snapshot.isOnline,
    pendingCount: snapshot.pendingOps.length,
    pendingOps: snapshot.pendingOps,
    pendingLabels: snapshot.pendingOps.map((o) => o.label),
    conflictOps,
    conflictCount: conflictOps.length,
    failedCount: snapshot.pendingOps.filter((o) => o.status === 'failed').length,
    isSyncing: snapshot.isSyncing,
    justSyncedCount: snapshot.justSyncedCount,
    lastSyncedAt: snapshot.lastSyncedAt,
    syncNow,
    retryFailed: retryFailedOutboxItems,
    discardFailed: discardFailedOutboxItem,
    resolveConflictKeepLocal,
    resolveConflictUseServer
  };
}

export function onSyncCompleted(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener(SYNC_EVENT_NAME, handler);
  return () => window.removeEventListener(SYNC_EVENT_NAME, handler);
}

// ---------- Outbox Overlay Helpers (refletem edições offline instantaneamente na UI) ----------

export function applyOutboxToDocumentData<T extends object>(
  documentPath: string,
  baseData: T | undefined
): T | undefined {
  const matching = outboxItemsCache.filter(
    (item) => item.documentPath === documentPath && item.status !== 'failed'
  );
  if (matching.length === 0) return baseData;

  let current: Record<string, unknown> | undefined = baseData
    ? { ...(baseData as Record<string, unknown>) }
    : undefined;
  for (const item of matching) {
    if (item.operation === 'delete') {
      current = undefined;
    } else if (item.operation === 'set' && !item.merge) {
      current = { ...(item.data || {}) };
    } else {
      current = { ...(current || {}), ...(item.data || {}) };
    }
  }
  return current as T | undefined;
}

export function applyOutboxToCollectionDocs<T extends object & { id: string }>(
  collectionPath: string,
  items: T[]
): T[] {
  const prefix = `${collectionPath}/`;
  const relevant = outboxItemsCache.filter(
    (item) =>
      item.status !== 'failed' &&
      item.documentPath.startsWith(prefix) &&
      !item.documentPath.slice(prefix.length).includes('/')
  );
  if (relevant.length === 0) return items;

  const map = new Map<string, T>();
  items.forEach((entry) => map.set(entry.id, entry));

  for (const item of relevant) {
    const docId = item.documentPath.slice(prefix.length);
    const existing = map.get(docId);
    if (item.operation === 'delete') {
      map.delete(docId);
    } else if (item.operation === 'set' && !item.merge) {
      map.set(docId, { id: docId, ...(item.data || {}) } as unknown as T);
    } else if (existing) {
      map.set(docId, { ...(existing as Record<string, unknown>), ...(item.data || {}), id: docId } as unknown as T);
    }
  }

  return Array.from(map.values());
}

function wrapDocSnapshotWithOutbox<T extends DocumentData>(
  snap: DocumentSnapshot<T>,
  documentPath: string
): DocumentSnapshot<T> {
  const hasOverlay = outboxItemsCache.some(
    (item) => item.documentPath === documentPath && item.status !== 'failed'
  );
  if (!hasOverlay) return snap;

  return new Proxy(snap, {
    get(target, prop, receiver) {
      if (prop === 'exists') {
        return () => {
          const base = target.exists() ? (target.data() as Record<string, unknown>) : undefined;
          return applyOutboxToDocumentData(documentPath, base) !== undefined;
        };
      }
      if (prop === 'data') {
        return () => {
          const base = target.exists() ? (target.data() as Record<string, unknown>) : undefined;
          return applyOutboxToDocumentData(documentPath, base) as T | undefined;
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}

function wrapQuerySnapshotWithOutbox<T extends DocumentData>(
  snap: QuerySnapshot<T>
): QuerySnapshot<T> {
  if (outboxItemsCache.length === 0) return snap;

  const activePathSet = new Set(
    outboxItemsCache.filter((i) => i.status !== 'failed').map((i) => i.documentPath)
  );
  if (activePathSet.size === 0) return snap;

  const hasAnyMatch = snap.docs.some((d) => activePathSet.has(d.ref.path));
  if (!hasAnyMatch) return snap;

  const overlaidDocs = snap.docs
    .map((d) => wrapDocSnapshotWithOutbox(d, d.ref.path) as unknown as QueryDocumentSnapshot<T>)
    .filter((d) => d.exists());

  return new Proxy(snap, {
    get(target, prop, receiver) {
      if (prop === 'docs') return overlaidDocs;
      if (prop === 'size') return overlaidDocs.length;
      if (prop === 'empty') return overlaidDocs.length === 0;
      if (prop === 'forEach') {
        return (callback: (result: QueryDocumentSnapshot<T>) => void, thisArg?: unknown) => {
          overlaidDocs.forEach((docSnap) => callback.call(thisArg, docSnap));
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}

// ---------- Outbox-Backed Firestore Write Wrappers ----------

function generateOpId() {
  return `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function captureBaselineForPath(
  documentPath: string,
  operation: OutboxOperation,
  isNewDocument?: boolean
): Promise<{
  baseUpdatedAt?: string;
  baseSnapshot?: Record<string, unknown>;
  requiresConflictCheck: boolean;
}> {
  if (isNewDocument) {
    return { requiresConflictCheck: false };
  }

  // Preserva a versão original do servidor caso já exista alteração na fila para o mesmo documento
  const existingQueueItems = outboxItemsCache.length > 0 ? outboxItemsCache : await getOutboxItems();
  const priorForPath = existingQueueItems.find(
    (item) => item.documentPath === documentPath && item.status !== 'failed'
  );
  if (priorForPath) {
    return {
      baseUpdatedAt: priorForPath.baseUpdatedAt,
      baseSnapshot: priorForPath.baseSnapshot,
      requiresConflictCheck: Boolean(priorForPath.requiresConflictCheck)
    };
  }

  try {
    const cachedSnap = await getDocFromCache(doc(db, documentPath));
    if (cachedSnap.exists()) {
      const cachedData = sanitizeForOutbox(cachedSnap.data()) || {};
      const baseUpdatedAt =
        typeof cachedData.updatedAt === 'string'
          ? cachedData.updatedAt
          : typeof cachedData.requestedAt === 'string'
          ? cachedData.requestedAt
          : undefined;
      return {
        baseUpdatedAt,
        baseSnapshot: cachedData,
        requiresConflictCheck: true
      };
    }
  } catch {
    // documento ainda não estava no cache local
  }

  return {
    requiresConflictCheck: operation === 'update' || operation === 'delete'
  };
}

async function executeWithOutbox<T>(params: {
  documentPath: string;
  operation: OutboxOperation;
  data?: unknown;
  merge?: boolean;
  label: string;
  isNewDocument?: boolean;
  writeFn: () => Promise<T>;
}): Promise<{ queuedOffline: boolean; result?: T }> {
  ensureGlobalSyncListeners();

  const baseline = await captureBaselineForPath(
    params.documentPath,
    params.operation,
    params.isNewDocument
  );

  const opId = generateOpId();
  const outboxItem: OutboxItem = {
    id: opId,
    documentPath: params.documentPath,
    operation: params.operation,
    data: sanitizeForOutbox(params.data),
    merge: params.merge,
    category: inferOutboxCategory(params.documentPath, params.label),
    label: params.label,
    status: 'pending',
    retryCount: 0,
    baseUpdatedAt: baseline.baseUpdatedAt,
    baseSnapshot: baseline.baseSnapshot,
    requiresConflictCheck: baseline.requiresConflictCheck,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  // 1. Persiste imediatamente no IndexedDB Outbox antes de tentar a rede
  try {
    await enqueueOutboxItem(outboxItem);
    await refreshOutboxState();
  } catch (e) {
    console.warn('Falha ao gravar no IndexedDB Outbox:', e);
  }

  const currentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  if (currentlyOffline) {
    await registerServiceWorkerSync();
    // Para documentos existentes, retém no Outbox para garantir checagem de conflito ao voltar a rede
    if (baseline.requiresConflictCheck) {
      return { queuedOffline: true };
    }
  }

  let settled = false;
  const writePromise = params
    .writeFn()
    .then(async (res) => {
      settled = true;
      await removeOutboxItem(opId);
      await refreshOutboxState();
      return { queuedOffline: false, result: res };
    })
    .catch(async (err) => {
      settled = true;
      if (isOfflineOrNetworkError(err)) {
        await registerServiceWorkerSync();
        return { queuedOffline: true };
      }
      await removeOutboxItem(opId);
      await refreshOutboxState();
      throw err;
    });

  if (currentlyOffline) {
    await new Promise((r) => setTimeout(r, 120));
    if (settled) {
      return writePromise;
    }
    return { queuedOffline: true };
  }

  // Online: aguarda até 3.5s pela confirmação do servidor; se rede oscilar, libera a UI mantendo no Outbox + SW Sync
  const timeoutPromise = new Promise<{ queuedOffline: boolean }>((resolve) => {
    setTimeout(async () => {
      if (!settled) {
        await registerServiceWorkerSync();
        resolve({ queuedOffline: true });
      }
    }, 3500);
  });

  return Promise.race([writePromise, timeoutPromise]);
}

export async function safeSetDoc<T extends DocumentData>(
  reference: DocumentReference<T>,
  data: T | Partial<T>,
  options?: SetOptions,
  label = 'Alteração de registro'
) {
  const isMerge = Boolean(options && 'merge' in options && options.merge);
  return executeWithOutbox({
    documentPath: reference.path,
    operation: 'set',
    data,
    merge: isMerge,
    label,
    writeFn: () => (options ? setDoc(reference, data as T, options) : setDoc(reference, data as T))
  });
}

export async function safeUpdateDoc<T extends DocumentData>(
  reference: DocumentReference<T>,
  data: Record<string, unknown>,
  label = 'Atualização de registro'
) {
  return executeWithOutbox({
    documentPath: reference.path,
    operation: 'update',
    data,
    merge: true,
    label,
    writeFn: () => updateDoc(reference, data as any)
  });
}

export async function safeAddDoc<T extends DocumentData>(
  reference: CollectionReference<T>,
  data: T,
  label = 'Novo registro'
) {
  // Pré-gera o ID do documento para que o replay do Outbox pelo Service Worker/Cliente seja 100% idempotente
  const newDocRef = doc(reference);
  return executeWithOutbox({
    documentPath: newDocRef.path,
    operation: 'set',
    data,
    merge: false,
    label,
    isNewDocument: true,
    writeFn: () => setDoc(newDocRef, data)
  });
}

export async function safeDeleteDoc<T extends DocumentData>(
  reference: DocumentReference<T>,
  label = 'Exclusão de registro'
) {
  return executeWithOutbox({
    documentPath: reference.path,
    operation: 'delete',
    label,
    writeFn: () => deleteDoc(reference)
  });
}

// ---------- Offline-Safe Firestore Read Wrappers ----------

export async function safeGetDoc<T = DocumentData>(
  reference: DocumentReference<T>
): Promise<DocumentSnapshot<T>> {
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  let snap: DocumentSnapshot<T>;

  if (isOffline) {
    try {
      snap = await getDocFromCache(reference);
    } catch {
      snap = await getDoc(reference);
    }
    return wrapDocSnapshotWithOutbox(snap as DocumentSnapshot<DocumentData>, reference.path) as DocumentSnapshot<T>;
  }

  try {
    snap = await Promise.race([
      getDoc(reference),
      new Promise<DocumentSnapshot<T>>((_, reject) =>
        setTimeout(() => reject(new Error('offline-read-timeout')), 4500)
      )
    ]);
  } catch (err) {
    try {
      snap = await getDocFromCache(reference);
    } catch {
      throw err;
    }
  }

  return wrapDocSnapshotWithOutbox(snap as DocumentSnapshot<DocumentData>, reference.path) as DocumentSnapshot<T>;
}

export async function safeGetDocs<T = DocumentData>(
  q: Query<T>
): Promise<QuerySnapshot<T>> {
  const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  let snap: QuerySnapshot<T>;

  if (isOffline) {
    try {
      snap = await getDocsFromCache(q);
    } catch {
      snap = await getDocs(q);
    }
    return wrapQuerySnapshotWithOutbox(snap as QuerySnapshot<DocumentData>) as QuerySnapshot<T>;
  }

  try {
    snap = await Promise.race([
      getDocs(q),
      new Promise<QuerySnapshot<T>>((_, reject) =>
        setTimeout(() => reject(new Error('offline-read-timeout')), 5500)
      )
    ]);
  } catch (err) {
    try {
      snap = await getDocsFromCache(q);
    } catch {
      throw err;
    }
  }

  return wrapQuerySnapshotWithOutbox(snap as QuerySnapshot<DocumentData>) as QuerySnapshot<T>;
}

// ---------- LocalStorage Snapshot Helpers (para link da família & autenticação offline) ----------

export interface CachedSnapshot<T> {
  data: T;
  cachedAt: string;
}

export function saveLocalCache<T>(key: string, data: T): void {
  try {
    const payload: CachedSnapshot<T> = {
      data,
      cachedAt: new Date().toISOString()
    };
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalCache<T>(key: string): CachedSnapshot<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'data' in parsed) {
      return parsed as CachedSnapshot<T>;
    }
    return null;
  } catch {
    return null;
  }
}

export function getOfflineReadyMeta(uid: string | undefined | null): OfflineReadyMeta | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${OFFLINE_READY_META_PREFIX}${uid}`);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineReadyMeta;
  } catch {
    return null;
  }
}

export function useOfflineReadyMeta(uid: string | undefined | null): OfflineReadyMeta | null {
  const [meta, setMeta] = useState<OfflineReadyMeta | null>(() => getOfflineReadyMeta(uid));

  useEffect(() => {
    const syncMeta = () => setMeta(getOfflineReadyMeta(uid));
    syncMeta();
    offlineReadyListeners.add(syncMeta);
    return () => {
      offlineReadyListeners.delete(syncMeta);
    };
  }, [uid]);

  return meta;
}

// Pré-carrega TUDO autorizado para o perfil: alunos + fichas/subcoleções + agenda + tutoria coletiva
export async function prepareFullOfflineCache(params: {
  currentUid: string;
  userEmail: string;
  hasGlobalReadAccess: boolean;
  preloadedStudents?: Student[];
  onProgress?: (progress: OfflinePrepProgress) => void;
}): Promise<OfflineReadyMeta | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  if (!params.currentUid) return null;

  const normalizedEmail = normalizeEmail(params.userEmail);
  let targetStudents: Student[] = params.preloadedStudents ? [...params.preloadedStudents] : [];

  params.onProgress?.({
    phase: 'students',
    label: 'Baixando lista de alunos...',
    done: 0,
    total: 1
  });

  // 1. Atualiza lista de alunos respeitando estritamente o isolamento de acesso
  try {
    const studentsQuery = params.hasGlobalReadAccess
      ? query(collection(db, 'students'), orderBy('name', 'asc'))
      : normalizedEmail
      ? query(
          collection(db, 'students'),
          or(
            where('tutorId', '==', params.currentUid),
            where('createdBy', '==', normalizedEmail),
            where('tutorContact', '==', normalizedEmail),
            where('approvedProfessors', 'array-contains', normalizedEmail)
          )
        )
      : query(collection(db, 'students'), where('tutorId', '==', params.currentUid));

    const studentsSnap = await getDocs(studentsQuery);
    const fetched = studentsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Student));
    targetStudents = params.hasGlobalReadAccess
      ? fetched
      : fetched.filter((s) => isStudentAssociatedWithUser(s, normalizedEmail, params.currentUid));
  } catch (err) {
    console.warn('Aviso ao atualizar lista de alunos para cache offline:', err);
  }

  // 2. Baixa agenda completa do tutor (ou global para Coordenação)
  let schedulesCount = 0;
  params.onProgress?.({
    phase: 'schedules',
    label: 'Baixando agenda de atendimentos...',
    done: 0,
    total: 1
  });
  try {
    const schedulesQuery = params.hasGlobalReadAccess
      ? collection(db, 'schedules')
      : query(collection(db, 'schedules'), where('tutorId', '==', params.currentUid));
    const schedSnap = await getDocs(schedulesQuery);
    schedulesCount = schedSnap.size;
  } catch (err) {
    console.warn('Aviso ao pré-carregar agenda offline:', err);
  }

  // 3. Baixa sessões de tutoria coletiva
  let collectiveCount = 0;
  params.onProgress?.({
    phase: 'collective',
    label: 'Baixando tutorias coletivas...',
    done: 0,
    total: 1
  });
  try {
    if (params.hasGlobalReadAccess || normalizedEmail) {
      const collectiveQuery = params.hasGlobalReadAccess
        ? collection(db, 'collective_tutoring')
        : query(collection(db, 'collective_tutoring'), where('tutorEmail', '==', normalizedEmail));
      const collSnap = await getDocs(collectiveQuery);
      collectiveCount = collSnap.size;
    }
  } catch (err) {
    console.warn('Aviso ao pré-carregar tutoria coletiva offline:', err);
  }

  // 4. Baixa fichas individuais completas (perfil, evolução, acadêmico, combinados e logs)
  const totalDetails = targetStudents.length;
  let doneDetails = 0;
  const chunkSize = 4;

  for (let i = 0; i < targetStudents.length; i += chunkSize) {
    const chunk = targetStudents.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (student) => {
        try {
          await Promise.all([
            getDoc(doc(db, 'students', student.id)),
            getDoc(doc(db, 'students', student.id, 'evolution', 'current')),
            getDoc(doc(db, 'students', student.id, 'academic', 'current')),
            getDoc(doc(db, 'students', student.id, 'agreements', 'history')),
            getDocs(
              query(
                collection(db, 'students', student.id, 'accessLogs'),
                orderBy('timestamp', 'desc'),
                limit(15)
              )
            )
          ]);
        } catch {
          // ignore individual doc errors
        } finally {
          doneDetails++;
          params.onProgress?.({
            phase: 'details',
            label: `Baixando fichas (${doneDetails}/${totalDetails})...`,
            done: doneDetails,
            total: Math.max(totalDetails, 1)
          });
        }
      })
    );
  }

  const meta: OfflineReadyMeta = {
    lastPreparedAt: new Date().toISOString(),
    studentsCount: targetStudents.length,
    schedulesCount,
    collectiveCount,
    userEmail: normalizedEmail
  };

  try {
    localStorage.setItem(`${OFFLINE_READY_META_PREFIX}${params.currentUid}`, JSON.stringify(meta));
    notifyOfflineReadyListeners();
  } catch {
    // ignore storage quota errors
  }

  params.onProgress?.({
    phase: 'done',
    label: 'Tudo pronto para uso offline!',
    done: Math.max(totalDetails, 1),
    total: Math.max(totalDetails, 1)
  });

  return meta;
}

// Compatibilidade preservada para pré-carga silenciosa de fichas respeitando as regras de segurança
export async function prepareOfflineCache(
  students: Student[],
  onProgress?: (done: number, total: number) => void,
  context?: { currentUid?: string; userEmail?: string; hasGlobalReadAccess?: boolean }
): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;

  if (context?.currentUid) {
    const meta = await prepareFullOfflineCache({
      currentUid: context.currentUid,
      userEmail: context.userEmail || '',
      hasGlobalReadAccess: Boolean(context.hasGlobalReadAccess),
      preloadedStudents: students,
      onProgress: (p) => {
        if (p.phase === 'details') {
          onProgress?.(p.done, p.total);
        }
      }
    });
    return meta?.studentsCount || 0;
  }

  const total = students.length;
  let done = 0;

  const chunkSize = 4;
  for (let i = 0; i < students.length; i += chunkSize) {
    const chunk = students.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (student) => {
        try {
          await Promise.all([
            getDoc(doc(db, 'students', student.id)),
            getDoc(doc(db, 'students', student.id, 'evolution', 'current')),
            getDoc(doc(db, 'students', student.id, 'academic', 'current')),
            getDoc(doc(db, 'students', student.id, 'agreements', 'history'))
          ]);
        } catch {
          // ignore individual failure
        } finally {
          done++;
          onProgress?.(done, total);
        }
      })
    );
  }

  return done;
}
