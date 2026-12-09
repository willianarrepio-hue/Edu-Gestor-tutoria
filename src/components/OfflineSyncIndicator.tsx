import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  WifiOff,
  RefreshCw,
  CheckCircle2,
  CloudUpload,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Trash2,
  ShieldAlert,
  X,
  ArrowRightLeft
} from 'lucide-react';
import { PendingSyncOp, useOfflineSync } from '../lib/offlineSync';
import { OutboxCategory } from '../lib/outbox';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import { cn } from '../lib/utils';

const CATEGORY_LABELS: Record<OutboxCategory, string> = {
  student: 'Aluno',
  agreement: 'Combinado',
  attendance: 'Frequência',
  evolution: 'Evolução',
  academic: 'Acadêmico',
  schedule: 'Agenda',
  collective: 'Coletivo',
  access: 'Acesso',
  settings: 'Sistema'
};

function formatDateTime(ts?: string | number | null): string {
  if (!ts) return 'Não informado';
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return String(ts);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month} às ${hours}:${mins}`;
  } catch {
    return String(ts);
  }
}

function summarizeRecord(data?: Record<string, unknown>, operation?: string): string {
  if (operation === 'delete') return 'Exclusão deste registro.';
  if (!data) return 'Sem prévia detalhada.';
  const keys = Object.keys(data).filter((k) => k !== 'updatedAt' && data[k] !== undefined);
  if (keys.length === 0) return 'Sem campos alterados.';

  const previewParts: string[] = [];
  for (const key of keys.slice(0, 4)) {
    const val = data[key];
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      const text = String(val).trim();
      if (text) previewParts.push(`${key}: ${text.slice(0, 45)}`);
    } else if (Array.isArray(val)) {
      previewParts.push(`${key}: ${val.length} item(ns)`);
    } else if (typeof val === 'object' && val !== null) {
      previewParts.push(`${key}: atualizado`);
    }
  }
  return previewParts.length > 0 ? previewParts.join(' · ') : `${keys.length} campo(s) atualizado(s)`;
}

export const OfflineSyncIndicator: React.FC = () => {
  const { isMobileLayout } = useDeviceMode();
  const {
    isOnline,
    pendingCount,
    pendingOps,
    conflictOps,
    conflictCount,
    failedCount,
    isSyncing,
    justSyncedCount,
    syncNow,
    retryFailed,
    discardFailed,
    resolveConflictKeepLocal,
    resolveConflictUseServer
  } = useOfflineSync();

  const [expanded, setExpanded] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const promptedConflictIdsRef = useRef<string>('');

  const conflictKey = useMemo(
    () => conflictOps.map((c) => c.id).sort().join(','),
    [conflictOps]
  );

  // Abre automaticamente o modal quando novos conflitos são detectados antes da sincronização
  useEffect(() => {
    if (conflictCount > 0 && conflictKey !== promptedConflictIdsRef.current) {
      promptedConflictIdsRef.current = conflictKey;
      setShowConflictModal(true);
    }
    if (conflictCount === 0) {
      promptedConflictIdsRef.current = '';
      setShowConflictModal(false);
    }
  }, [conflictCount, conflictKey]);

  const handleKeepLocal = async (op: PendingSyncOp) => {
    setResolvingId(op.id);
    try {
      await resolveConflictKeepLocal(op.id);
    } finally {
      setResolvingId(null);
    }
  };

  const handleUseServer = async (op: PendingSyncOp) => {
    setResolvingId(op.id);
    try {
      await resolveConflictUseServer(op.id);
    } finally {
      setResolvingId(null);
    }
  };

  // Clean UI: oculta completamente quando online e sem pendências, conflitos ou aviso recente
  if (isOnline && pendingCount === 0 && !isSyncing && justSyncedCount === 0) {
    return null;
  }

  return (
    <>
      <div
        className={cn(
          'fixed z-[150] max-w-xs sm:max-w-sm print:hidden transition-all',
          isMobileLayout ? 'bottom-[4.5rem] left-3 right-3 sm:right-auto' : 'bottom-4 left-4'
        )}
      >
        <div
          className={cn(
            'rounded-2xl shadow-xl border backdrop-blur-md transition-all overflow-hidden',
            !isOnline
              ? 'bg-amber-600/95 border-amber-500 text-white'
              : conflictCount > 0
              ? 'bg-orange-700/95 border-orange-400 text-white'
              : isSyncing
              ? 'bg-blue-700/95 border-blue-500 text-white'
              : failedCount > 0
              ? 'bg-rose-900/95 border-rose-700 text-white'
              : pendingCount > 0
              ? 'bg-slate-900/95 border-slate-700 text-white'
              : 'bg-emerald-600/95 border-emerald-500 text-white'
          )}
        >
          <div className="px-3.5 py-2.5 flex items-center gap-2.5">
            {!isOnline ? (
              <WifiOff size={16} className="shrink-0 animate-pulse" />
            ) : conflictCount > 0 ? (
              <ShieldAlert size={17} className="shrink-0 text-amber-200 animate-pulse" />
            ) : isSyncing ? (
              <RefreshCw size={16} className="shrink-0 animate-spin" />
            ) : failedCount > 0 ? (
              <AlertTriangle size={16} className="shrink-0 text-rose-300" />
            ) : pendingCount > 0 ? (
              <CloudUpload size={16} className="shrink-0 text-amber-300" />
            ) : (
              <CheckCircle2 size={16} className="shrink-0" />
            )}

            <div className="min-w-0 flex-1">
              {!isOnline ? (
                <>
                  <p className="text-[11px] font-black uppercase tracking-wider leading-tight">
                    Modo Off-line
                  </p>
                  <p className="text-[10px] font-semibold text-amber-100 leading-tight mt-0.5">
                    {pendingCount > 0
                      ? `${pendingCount} alteração(ões) salva(s) localmente`
                      : 'Usando dados cacheados no aparelho'}
                  </p>
                </>
              ) : conflictCount > 0 ? (
                <>
                  <p className="text-[11px] font-black uppercase tracking-wider leading-tight">
                    Conflito Antes de Sincronizar
                  </p>
                  <p className="text-[10px] font-semibold text-orange-100 leading-tight mt-0.5">
                    {conflictCount} alteração(ões) pausada(s) aguardando sua decisão
                  </p>
                </>
              ) : isSyncing ? (
                <>
                  <p className="text-[11px] font-black uppercase tracking-wider leading-tight">
                    Sincronizando Outbox...
                  </p>
                  <p className="text-[10px] font-semibold text-blue-100 leading-tight mt-0.5">
                    Verificando e enviando {pendingCount || ''} registro(s)
                  </p>
                </>
              ) : pendingCount > 0 ? (
                <>
                  <p className="text-[11px] font-black uppercase tracking-wider leading-tight">
                    {pendingCount} pendência(s) na fila
                  </p>
                  <p className="text-[10px] font-semibold text-slate-300 leading-tight mt-0.5">
                    {failedCount > 0
                      ? `${failedCount} item(ns) com falha — verifique detalhes`
                      : 'Sincronização automática em andamento'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[11px] font-black uppercase tracking-wider leading-tight">
                    Sincronizado!
                  </p>
                  <p className="text-[10px] font-semibold text-emerald-100 leading-tight mt-0.5">
                    {justSyncedCount} alteração(ões) enviada(s) com sucesso
                  </p>
                </>
              )}
            </div>

            {isOnline && conflictCount > 0 ? (
              <button
                type="button"
                onClick={() => setShowConflictModal(true)}
                className="px-2.5 py-1.5 rounded-lg bg-white text-orange-800 hover:bg-orange-50 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer shrink-0"
              >
                Revisar
              </button>
            ) : (
              isOnline &&
              pendingCount > 0 &&
              !isSyncing && (
                <button
                  type="button"
                  onClick={() =>
                    failedCount > 0 && failedCount === pendingCount ? retryFailed() : syncNow()
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer shrink-0"
                >
                  {failedCount > 0 ? 'Reenviar' : 'Sincronizar'}
                </button>
              )
            )}

            {pendingCount > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                title="Ver fila de pendências"
              >
                {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
              </button>
            )}
          </div>

          {expanded && pendingCount > 0 && (
            <div className="px-3.5 pb-2.5 pt-2 border-t border-white/15 max-h-48 overflow-y-auto space-y-1.5">
              {pendingOps.slice(0, 10).map((op) => (
                <div key={op.id} className="flex items-center justify-between gap-2 text-[10px]">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className="px-1.5 py-0.5 rounded bg-white/15 text-[8px] font-black uppercase tracking-wider shrink-0">
                      {CATEGORY_LABELS[op.category] || 'Registro'}
                    </span>
                    <span className="font-medium opacity-95 truncate">{op.label}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className={cn(
                        'text-[8px] font-black uppercase px-1.5 py-0.5 rounded',
                        op.status === 'conflict'
                          ? 'bg-amber-300 text-slate-900'
                          : op.status === 'syncing'
                          ? 'bg-blue-500/40 text-blue-100'
                          : op.status === 'failed'
                          ? 'bg-rose-500/50 text-rose-100'
                          : 'bg-white/10 text-white/80'
                      )}
                    >
                      {op.status === 'conflict'
                        ? 'Conflito'
                        : op.status === 'syncing'
                        ? 'Enviando'
                        : op.status === 'failed'
                        ? 'Falha'
                        : 'Na fila'}
                    </span>
                    {op.status === 'conflict' && (
                      <button
                        type="button"
                        onClick={() => setShowConflictModal(true)}
                        className="px-1.5 py-0.5 rounded bg-white/20 hover:bg-white/30 text-[9px] font-bold cursor-pointer"
                      >
                        Abrir
                      </button>
                    )}
                    {op.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => discardFailed(op.id)}
                        className="p-0.5 rounded hover:bg-white/20 text-rose-200 cursor-pointer"
                        title="Descartar item com falha"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {pendingOps.length > 10 && (
                <p className="text-[9px] font-bold opacity-75">
                  + {pendingOps.length - 10} outros itens na fila...
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal de Aviso e Resolução de Conflitos Pré-Sincronização */}
      {showConflictModal && conflictCount > 0 && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center bg-slate-900/65 dark:bg-slate-950/80 p-4 backdrop-blur-sm print:hidden">
          <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-amber-50 dark:bg-amber-950/40 flex items-start justify-between gap-3 shrink-0">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <ArrowRightLeft size={20} />
                </div>
                <div>
                  <p className="text-[11px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    Proteção Antes da Sincronização
                  </p>
                  <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100">
                    Conflito de Dados Detectado ({conflictCount})
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                    Um ou mais registros foram alterados no servidor enquanto você trabalhava offline. Nada foi sobrescrito — escolha qual versão manter:
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowConflictModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 dark:text-slate-500 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                title="Decidir depois"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
              {conflictOps.map((op) => {
                const isBusy = resolvingId === op.id;
                const changedFields = op.conflictInfo?.changedFields || [];
                const serverExists = op.conflictInfo?.serverExists !== false;

                return (
                  <div
                    key={op.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 text-[10px] font-black uppercase tracking-wider shrink-0">
                          {CATEGORY_LABELS[op.category] || 'Registro'}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{op.label}</h4>
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        Editado offline em {formatDateTime(op.timestamp)}
                      </span>
                    </div>

                    {changedFields.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Campos divergentes:</span>
                        {changedFields.map((field) => (
                          <span
                            key={field}
                            className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 text-[11px] font-semibold"
                          >
                            {field}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-slate-900 p-3 space-y-1">
                        <p className="text-[11px] font-black uppercase tracking-wider text-blue-700 dark:text-blue-400">
                          Sua Edição Offline
                        </p>
                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed break-words">
                          {summarizeRecord(op.data, op.operation)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            Versão no Servidor
                          </p>
                          {op.conflictInfo?.serverUpdatedAt && (
                            <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 tabular-nums">
                              {formatDateTime(op.conflictInfo.serverUpdatedAt)}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                          {serverExists
                            ? summarizeRecord(op.conflictInfo?.serverData)
                            : 'Este registro foi excluído no servidor.'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleKeepLocal(op)}
                        className="flex-1 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-3.5 py-2 text-xs font-black uppercase tracking-wider text-white transition-colors cursor-pointer"
                      >
                        {isBusy ? 'Aplicando...' : 'Manter Minha Edição Offline'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUseServer(op)}
                        className="flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        Usar Versão do Servidor
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowConflictModal(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Decidir Depois
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
