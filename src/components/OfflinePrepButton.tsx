import React, { useState } from 'react';
import {
  CloudDownload,
  CheckCircle2,
  RefreshCw,
  WifiOff,
  X,
  Users,
  Calendar,
  BookOpen
} from 'lucide-react';
import { useAccess } from '../contexts/AccessContext';
import {
  OfflinePrepProgress,
  prepareFullOfflineCache,
  useOfflineReadyMeta,
  useOnlineStatus
} from '../lib/offlineSync';
import { cn } from '../lib/utils';

interface OfflinePrepButtonProps {
  compact?: boolean;
  className?: string;
}

function formatPreparedTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    return `${day}/${month} às ${hours}:${mins}`;
  } catch {
    return 'Recente';
  }
}

export const OfflinePrepButton: React.FC<OfflinePrepButtonProps> = ({
  compact = false,
  className
}) => {
  const { currentUid, userEmail, hasGlobalReadAccess } = useAccess();
  const isOnline = useOnlineStatus();
  const readyMeta = useOfflineReadyMeta(currentUid);

  const [isOpen, setIsOpen] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [progress, setProgress] = useState<OfflinePrepProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!currentUid) return null;

  const handlePrepare = async () => {
    if (!isOnline || isPreparing) return;
    setIsPreparing(true);
    setErrorMsg(null);
    setProgress({
      phase: 'students',
      label: 'Iniciando download local...',
      done: 0,
      total: 1
    });

    try {
      const result = await prepareFullOfflineCache({
        currentUid,
        userEmail,
        hasGlobalReadAccess,
        onProgress: (p) => setProgress(p)
      });
      if (!result) {
        setErrorMsg('Conecte-se à internet para atualizar o pacote offline.');
      }
    } catch (err) {
      console.error('Erro ao preparar pacote offline:', err);
      setErrorMsg('Não foi possível baixar todos os dados agora. Tente novamente.');
    } finally {
      setIsPreparing(false);
    }
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={cn(
          'flex items-center justify-center gap-2 rounded-xl border font-bold transition-all active:scale-95 cursor-pointer',
          readyMeta
            ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700',
          compact
            ? 'w-full px-3 py-2 text-[11px]'
            : 'min-h-[44px] px-3.5 py-2 text-xs whitespace-nowrap',
          className
        )}
        title="Baixar alunos, agenda e tutoria coletiva para uso sem internet"
      >
        {isPreparing ? (
          <RefreshCw size={14} className="animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
        ) : readyMeta ? (
          <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
        ) : (
          <CloudDownload size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />
        )}
        <span className="truncate">
          {isPreparing
            ? 'Baixando Offline...'
            : readyMeta
            ? compact
              ? `Pronto Offline (${readyMeta.studentsCount})`
              : 'Offline Pronto'
            : 'Preparar Offline'}
        </span>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-black uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  Uso Local Sem Internet (PWA)
                </p>
                <h3 className="text-lg font-black text-slate-900 dark:text-slate-100 mt-0.5">
                  Pacote de Dados Offline
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Baixe seus tutorados, fichas completas (notas, frequência, evolução e combinados),
              agenda de atendimentos e sessões coletivas para trabalhar normalmente mesmo sem sinal.
            </p>

            {readyMeta ? (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400" />
                    Cache offline atualizado
                  </span>
                  <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatPreparedTimestamp(readyMeta.lastPreparedAt)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-white dark:bg-slate-800 p-2 border border-emerald-100 dark:border-emerald-900/60">
                    <Users size={14} className="mx-auto text-blue-600 dark:text-blue-400 mb-0.5" />
                    <p className="text-sm font-black text-slate-900 dark:text-slate-100 tabular-nums">
                      {readyMeta.studentsCount}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Alunos</p>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-slate-800 p-2 border border-emerald-100 dark:border-emerald-900/60">
                    <Calendar size={14} className="mx-auto text-amber-600 dark:text-amber-400 mb-0.5" />
                    <p className="text-sm font-black text-slate-900 dark:text-slate-100 tabular-nums">
                      {readyMeta.schedulesCount}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Agenda</p>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-slate-800 p-2 border border-emerald-100 dark:border-emerald-900/60">
                    <BookOpen size={14} className="mx-auto text-emerald-600 dark:text-emerald-400 mb-0.5" />
                    <p className="text-sm font-black text-slate-900 dark:text-slate-100 tabular-nums">
                      {readyMeta.collectiveCount}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Coletiva</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5 text-xs text-slate-600 dark:text-slate-300 font-medium">
                Nenhum pacote completo baixado manualmente ainda neste aparelho. Toque abaixo enquanto estiver conectado para garantir 100% dos registros offline.
              </div>
            )}

            {isPreparing && progress && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-blue-700 dark:text-blue-400">
                  <span>{progress.label}</span>
                  <span className="font-mono tabular-nums">{progressPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-200"
                    style={{ width: `${progress.phase === 'details' ? progressPct : 25}%` }}
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            {!isOnline && (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 px-3 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <WifiOff size={15} className="shrink-0" />
                <span>
                  Você está sem internet agora. Conecte-se para atualizar ou baixar novos dados.
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={handlePrepare}
                disabled={!isOnline || isPreparing}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-black uppercase tracking-wider text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isPreparing ? (
                  <>
                    <RefreshCw size={15} className="animate-spin" />
                    <span>Baixando Dados...</span>
                  </>
                ) : (
                  <>
                    <CloudDownload size={15} />
                    <span>{readyMeta ? 'Atualizar Dados Offline' : 'Baixar Tudo Agora'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
