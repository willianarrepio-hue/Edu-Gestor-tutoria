import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, doc, or, orderBy, query, where } from 'firebase/firestore';
import { useCollection } from 'react-firebase-hooks/firestore';
import {
  Archive,
  Check,
  CloudDownload,
  Database,
  Download,
  FileSpreadsheet,
  Mail,
  Monitor,
  Moon,
  Palette,
  Printer,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Users,
  Wifi,
  WifiOff,
  X,
  Zap
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { auth, db, isStudentAssociatedWithUser } from '../lib/firebase';
import { useAccess } from '../contexts/AccessContext';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import { ThemeMode, useTheme } from '../contexts/ThemeContext';
import {
  applyOutboxToCollectionDocs,
  safeDeleteDoc,
  safeGetDoc,
  safeGetDocs,
  safeUpdateDoc,
  useOfflineReadyMeta,
  useOnlineStatus,
  useOutboxVersion
} from '../lib/offlineSync';
import { evaluateStudentRisk, exportRiskSummaryCsv, StudentRiskAssessment } from '../lib/ewsRisk';
import { isAutoDispatchConfigured } from '../lib/notificationService';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AcademicTracking, AgreementLog, Student, TutoringSchedule } from '../types';
import { cn } from '../lib/utils';
import { DeviceModeToggle } from './DeviceModeToggle';
import { OfflinePrepButton } from './OfflinePrepButton';
import { PWAInstallButton } from './PWAInstallButton';
import { BatchCsvImportModal } from './BatchCsvImportModal';
import { AnnualArchiveModal } from './AnnualArchiveModal';
import { CoordinationAccessModal } from './CoordinationAccessModal';
import { EmailConfigModal } from './EmailConfigModal';

export type SettingsTab = 'aparencia' | 'offline' | 'dados' | 'gestao';

interface SettingsHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsTab;
  onSelectStudent?: (student: Student, tab?: 'perfil' | 'tutoria' | 'academico') => void;
  onDataUpdated?: () => void;
}

export const SettingsHubModal: React.FC<SettingsHubModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'aparencia',
  onSelectStudent,
  onDataUpdated
}) => {
  const { themeMode, resolvedTheme, setThemeMode } = useTheme();
  const { isMobileLayout, detectedDevice } = useDeviceMode();
  const {
    isMaster,
    isGlobalCoordinator,
    hasGlobalReadAccess,
    userEmail,
    currentUid,
    canEditStudent
  } = useAccess();
  const isOnline = useOnlineStatus();
  const readyMeta = useOfflineReadyMeta(currentUid);
  const { isInstalled } = usePWAInstall();

  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [importModalMode, setImportModalMode] = useState<'students' | 'grades' | null>(null);
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [showCoordinationModal, setShowCoordinationModal] = useState(false);
  const [showEmailConfigModal, setShowEmailConfigModal] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setFeedback(null);
    }
  }, [isOpen, initialTab]);

  const studentsQuery =
    isOpen && auth.currentUser
      ? hasGlobalReadAccess
        ? query(collection(db, 'students'), orderBy('name', 'asc'))
        : userEmail
        ? query(
            collection(db, 'students'),
            or(
              where('tutorId', '==', currentUid),
              where('createdBy', '==', userEmail),
              where('tutorContact', '==', userEmail),
              where('approvedProfessors', 'array-contains', userEmail)
            )
          )
        : query(collection(db, 'students'), where('tutorId', '==', currentUid))
      : null;

  const accessQuery =
    isOpen && isMaster && auth.currentUser
      ? query(collection(db, 'user_access'), orderBy('requestedAt', 'desc'))
      : null;

  const [studentsSnap] = useCollection(studentsQuery);
  const [accessSnap] = useCollection(accessQuery);
  const outboxVersion = useOutboxVersion();

  const visibleStudents = useMemo(() => {
    const raw = studentsSnap?.docs.map((d) => ({ id: d.id, ...d.data() } as Student)) || [];
    const merged = applyOutboxToCollectionDocs('students', raw);
    return merged
      .filter((s) => (hasGlobalReadAccess ? true : isStudentAssociatedWithUser(s, userEmail, currentUid)))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));
  }, [studentsSnap, outboxVersion, hasGlobalReadAccess, userEmail, currentUid]);

  const editableActiveStudents = useMemo(
    () =>
      visibleStudents.filter(
        (s) => s.isArchived !== true && s.isActive !== false && canEditStudent(s)
      ),
    [visibleStudents, canEditStudent]
  );

  const accessRequests = useMemo(
    () => accessSnap?.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) })) || [],
    [accessSnap]
  );

  const pendingAccessCount = useMemo(
    () => accessRequests.filter((r) => r.status === 'pending').length,
    [accessRequests]
  );

  const handleExportRiskCsv = useCallback(async () => {
    const activeList = visibleStudents.filter(
      (s) => s.isArchived !== true && s.isActive !== false
    );
    if (activeList.length === 0) {
      setFeedback({ type: 'error', text: 'Nenhum estudante ativo disponível para exportação.' });
      return;
    }

    setExportingCsv(true);
    setFeedback(null);
    try {
      const schedulesQuery = hasGlobalReadAccess
        ? collection(db, 'schedules')
        : query(collection(db, 'schedules'), where('tutorId', '==', currentUid));
      const schedulesSnap = await safeGetDocs(schedulesQuery);
      const allSchedules = schedulesSnap.docs.map((d) => d.data() as TutoringSchedule);
      const todayStr = new Date().toISOString().split('T')[0];

      const schedulesByStudent = new Map<string, TutoringSchedule[]>();
      allSchedules.forEach((s) => {
        const list = schedulesByStudent.get(s.studentId) || [];
        list.push(s);
        schedulesByStudent.set(s.studentId, list);
      });

      const computed: StudentRiskAssessment[] = [];
      for (let i = 0; i < activeList.length; i += 6) {
        const chunk = activeList.slice(i, i + 6);
        const chunkResults = await Promise.all(
          chunk.map(async (student) => {
            const [acRes, agRes] = await Promise.allSettled([
              safeGetDoc(doc(db, 'students', student.id, 'academic', 'current')),
              safeGetDoc(doc(db, 'students', student.id, 'agreements', 'history'))
            ]);

            const academic =
              acRes.status === 'fulfilled' && acRes.value.exists()
                ? (acRes.value.data() as AcademicTracking)
                : null;
            const agreements =
              agRes.status === 'fulfilled' && agRes.value.exists()
                ? ((agRes.value.data()?.list || []) as AgreementLog[])
                : [];

            return evaluateStudentRisk({
              student,
              academic,
              agreements,
              schedules: schedulesByStudent.get(student.id) || [],
              todayStr
            });
          })
        );
        computed.push(...chunkResults);
      }

      computed.sort((a, b) =>
        b.score !== a.score ? b.score - a.score : a.student.name.localeCompare(b.student.name)
      );

      exportRiskSummaryCsv(computed);
      setFeedback({
        type: 'success',
        text: `Panorama exportado em CSV (${computed.length} estudante${computed.length === 1 ? '' : 's'}).`
      });
    } catch (err) {
      console.error('Erro ao exportar panorama CSV:', err);
      setFeedback({ type: 'error', text: 'Não foi possível gerar o arquivo CSV agora.' });
    } finally {
      setExportingCsv(false);
    }
  }, [visibleStudents, hasGlobalReadAccess, currentUid]);

  const handlePrintCards = () => {
    const printElement = document.getElementById('settings-print-all-container');
    if (!printElement) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setFeedback({
        type: 'error',
        text: 'Pop-up bloqueado pelo navegador. Autorize pop-ups para imprimir os cartões.'
      });
      return;
    }

    const content = printElement.innerHTML;
    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map((s) => s.outerHTML)
      .join('\n');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="pt-BR">
        <head>
          <title>Cartões de Acesso - EduManage</title>
          <meta charset="UTF-8">
          ${styles}
          <style>
            @media print {
              @page { margin: 10mm; size: auto; }
              body { background: white !important; margin: 0; padding: 0; }
              .no-print { display: none !important; }
              .break-inside-avoid { break-inside: avoid; page-break-inside: avoid; }
              * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            }
            body {
              background: #f8fafc;
              margin: 0;
              display: flex;
              flex-direction: column;
              align-items: center;
              padding: 40px 0;
              font-family: system-ui, -apple-system, sans-serif;
            }
            #print-wrapper {
              background: white;
              width: 210mm;
              padding: 15mm;
              box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1);
              border-radius: 12px;
            }
            .print-btn {
              position: fixed;
              top: 20px;
              right: 20px;
              background: #2563eb;
              color: white;
              border: none;
              padding: 12px 24px;
              border-radius: 9999px;
              font-weight: 800;
              cursor: pointer;
              box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
              z-index: 100;
              display: flex;
              align-items: center;
              gap: 8px;
            }
          </style>
        </head>
        <body>
          <button class="print-btn no-print" onclick="window.print()">
            IMPRIMIR TODOS (CTRL+P)
          </button>
          <div id="print-wrapper">
            ${content}
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleApproveAccess = async (userId: string) => {
    try {
      await safeUpdateDoc(doc(db, 'user_access', userId), { status: 'approved' }, 'Aprovação de usuário');
      setFeedback({ type: 'success', text: 'Solicitação aprovada com sucesso.' });
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao aprovar solicitação.' });
    }
  };

  const handleRejectAccess = async (userId: string) => {
    try {
      await safeUpdateDoc(doc(db, 'user_access', userId), { status: 'rejected' }, 'Recusa de usuário');
      setFeedback({ type: 'success', text: 'Solicitação recusada.' });
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao recusar solicitação.' });
    }
  };

  const handleDeleteAccess = async (userId: string) => {
    try {
      await safeDeleteDoc(doc(db, 'user_access', userId), 'Exclusão de solicitação');
      setFeedback({ type: 'success', text: 'Registro de solicitação removido.' });
    } catch {
      setFeedback({ type: 'error', text: 'Erro ao remover registro.' });
    }
  };

  if (!isOpen) return null;

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'aparencia', label: 'Aparência', icon: <Palette size={15} /> },
    { id: 'offline', label: 'Offline', icon: <CloudDownload size={15} /> },
    { id: 'dados', label: 'Dados', icon: <Database size={15} /> },
    {
      id: 'gestao',
      label: 'Gestão',
      icon: <ShieldCheck size={15} />,
      badge: isMaster && pendingAccessCount > 0 ? pendingAccessCount : undefined
    }
  ];

  const themeOptions: {
    id: ThemeMode;
    label: string;
    description: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'system',
      label: 'Sistema',
      description: `Segue o aparelho (${resolvedTheme === 'dark' ? 'Escuro' : 'Claro'})`,
      icon: <Monitor size={16} />
    },
    {
      id: 'light',
      label: 'Claro',
      description: 'Fundo claro e alto brilho',
      icon: <Sun size={16} />
    },
    {
      id: 'dark',
      label: 'Escuro',
      description: 'Conforto visual noturno',
      icon: <Moon size={16} />
    }
  ];

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-[180] flex justify-center bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-sm print:hidden',
          isMobileLayout ? 'items-end p-0' : 'items-center p-4'
        )}
      >
        <div
          className={cn(
            'w-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl flex flex-col overflow-hidden',
            isMobileLayout
              ? 'max-h-[92dvh] rounded-t-3xl pb-safe'
              : 'max-w-2xl max-h-[88vh] rounded-3xl'
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 px-5 py-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Settings size={19} />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-black text-slate-900 dark:text-slate-100 tracking-tight truncate">
                  Configurações do Sistema
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Aparência, uso offline, planilhas e administração
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Fechar configurações"
            >
              <X size={19} />
            </button>
          </div>

          {/* 4-Tab Bar */}
          <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 px-3 sm:px-5 py-2 shrink-0 overflow-x-auto no-scrollbar">
            <div className="grid grid-cols-4 gap-1.5 min-w-[300px]">
              {tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'relative min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold transition-all cursor-pointer whitespace-nowrap',
                      isActive
                        ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs ring-1 ring-slate-200 dark:ring-slate-700'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-800/50'
                    )}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                    {tab.badge && (
                      <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto touch-scroll p-4 sm:p-6 space-y-5">
            {feedback && (
              <div
                className={cn(
                  'rounded-xl border px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2',
                  feedback.type === 'success'
                    ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                    : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
                )}
              >
                <span>{feedback.text}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* TAB 1: APARÊNCIA */}
            {activeTab === 'aparencia' && (
              <div className="space-y-5">
                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 sm:p-5 space-y-3.5">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">
                      Tema de Cores (Claro / Escuro)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Escolha a aparência padrão deste dispositivo. A mudança é aplicada na hora.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {themeOptions.map((opt) => {
                      const active = themeMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setThemeMode(opt.id)}
                          className={cn(
                            'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer min-h-[60px]',
                            active
                              ? 'border-blue-500 bg-blue-50/80 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100 ring-1 ring-blue-500/40'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                          )}
                        >
                          <div
                            className={cn(
                              'mt-0.5 h-8 w-8 rounded-lg flex items-center justify-center shrink-0',
                              active
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            )}
                          >
                            {opt.icon}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-black">{opt.label}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {opt.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Smartphone size={15} className="text-blue-600 dark:text-blue-400" />
                        <span>Layout e Visão da Tela</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Aparelho detectado:{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {detectedDevice === 'mobile'
                            ? 'Celular'
                            : detectedDevice === 'tablet'
                            ? 'Tablet'
                            : 'Computador'}
                        </strong>
                        . Alterne manualmente se preferir.
                      </p>
                    </div>
                    <DeviceModeToggle />
                  </div>
                </section>
              </div>
            )}

            {/* TAB 2: OFFLINE & APP */}
            {activeTab === 'offline' && (
              <div className="space-y-4">
                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 sm:p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">
                        Dados Locais Sem Internet
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Baixe seus tutorados, fichas completas, agenda e tutoria coletiva para trabalhar offline.
                      </p>
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 border',
                        isOnline
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      )}
                    >
                      {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
                      {isOnline ? 'Online' : 'Offline'}
                    </span>
                  </div>

                  {readyMeta && (
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-white dark:bg-slate-800 p-3 border border-slate-200 dark:border-slate-700">
                        <p className="text-base font-black text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                          {readyMeta.studentsCount}
                        </p>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Alunos salvos
                        </p>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-slate-800 p-3 border border-slate-200 dark:border-slate-700">
                        <p className="text-base font-black text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                          {readyMeta.schedulesCount}
                        </p>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Agenda salva
                        </p>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-slate-800 p-3 border border-slate-200 dark:border-slate-700">
                        <p className="text-base font-black text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                          {readyMeta.collectiveCount}
                        </p>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Coletivas salvas
                        </p>
                      </div>
                    </div>
                  )}

                  <OfflinePrepButton className="w-full" />
                </section>

                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 sm:p-5 space-y-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">
                      Aplicativo Instalado no Aparelho (PWA)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Instale na tela inicial do celular ou computador para abrir com um toque mesmo sem internet.
                    </p>
                  </div>
                  {isInstalled ? (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                      <Check size={16} />
                      <span>Aplicativo já instalado neste aparelho!</span>
                    </div>
                  ) : (
                    <PWAInstallButton />
                  )}
                </section>
              </div>
            )}

            {/* TAB 3: DADOS & RELATÓRIOS */}
            {activeTab === 'dados' && (
              <div className="space-y-3.5">
                {!isGlobalCoordinator && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <FileSpreadsheet size={16} className="text-blue-600 dark:text-blue-400" />
                        <span>Importar Planilha (.csv)</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Cadastre vários estudantes de uma vez ou atualize notas bimestrais via CSV.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setImportModalMode('students')}
                        className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-300 dark:hover:border-blue-700 transition-colors cursor-pointer"
                      >
                        Importar Alunos (.csv)
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportModalMode('grades')}
                        className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-300 dark:hover:border-blue-700 transition-colors cursor-pointer"
                      >
                        Importar Notas (.csv)
                      </button>
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Download size={16} className="text-emerald-600 dark:text-emerald-400" />
                      <span>Exportar Panorama de Risco (.csv)</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Baixe a planilha consolidada de frequência, notas críticas e combinados em atraso.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportRiskCsv}
                    disabled={exportingCsv}
                    className="min-h-[44px] shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2 text-xs font-black text-white transition-colors cursor-pointer"
                  >
                    {exportingCsv ? 'Gerando...' : 'Exportar CSV'}
                  </button>
                </div>

                {isMaster && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Printer size={16} className="text-blue-600 dark:text-blue-400" />
                        <span>Cartões de Acesso Familiar em Lote</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Imprima em folha branca os cartões com QR Code de acesso para todos os tutorados visíveis.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handlePrintCards}
                      className="min-h-[44px] shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      Imprimir Cartões ({visibleStudents.length})
                    </button>
                  </div>
                )}

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <Mail size={16} className="text-indigo-600 dark:text-indigo-400" />
                      <span>Envio Automático de E-mails</span>
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isAutoDispatchConfigured()
                        ? 'Webhook ativo para envio automático aos responsáveis.'
                        : 'Usando modo 1-clique via Gmail Web (webhook opcional).'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowEmailConfigModal(true)}
                    className="min-h-[44px] shrink-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    Configurar E-mail
                  </button>
                </div>
              </div>
            )}

            {/* TAB 4: GESTÃO & ANO LETIVO */}
            {activeTab === 'gestao' && (
              <div className="space-y-4">
                {!isGlobalCoordinator && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <Archive size={16} className="text-blue-600 dark:text-blue-400" />
                        <span>Histórico Escolar e Virada de Ano Letivo</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Arquive turmas encerradas, restaure fichas antigas ou migre alunos para o próximo ano letivo.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowArchiveModal(true)}
                      className="min-h-[44px] shrink-0 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-black text-white transition-colors cursor-pointer"
                    >
                      Abrir Histórico
                    </button>
                  </div>
                )}

                {isMaster && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <ShieldCheck size={16} className="text-blue-600 dark:text-blue-400" />
                        <span>Equipe Gestora (Visão Global)</span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Cadastre os e-mails de vice-diretores e coordenadores autorizados a consultar todos os tutorados.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCoordinationModal(true)}
                      className="min-h-[44px] shrink-0 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 px-4 py-2 text-xs font-black text-blue-800 dark:text-blue-300 transition-colors cursor-pointer"
                    >
                      Gerenciar Equipe
                    </button>
                  </div>
                )}

                {isMaster ? (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
                          <Shield size={16} className="text-amber-600 dark:text-amber-400" />
                          <span>Solicitações de Acesso ({accessRequests.length})</span>
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Aprove ou recuse contas externas que solicitaram entrada no aplicativo.
                        </p>
                      </div>
                      {pendingAccessCount > 0 && (
                        <span className="rounded-full bg-rose-100 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-2.5 py-0.5 text-[11px] font-black text-rose-700 dark:text-rose-300">
                          {pendingAccessCount} pendente{pendingAccessCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>

                    {accessRequests.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 py-8 text-center text-slate-400 dark:text-slate-500">
                        <Users size={28} className="mx-auto mb-2 opacity-50" />
                        <p className="text-xs font-bold">Nenhuma solicitação de acesso registrada.</p>
                      </div>
                    ) : (
                      <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                        {accessRequests.map((req) => (
                          <div
                            key={req.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-3.5 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {req.name || 'Usuário'}
                                  </span>
                                  {req.status === 'pending' && (
                                    <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {req.email}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  'px-2 py-0.5 rounded-md text-[10px] font-black uppercase shrink-0',
                                  req.status === 'approved'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                    : req.status === 'rejected'
                                    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                )}
                              >
                                {req.status === 'approved'
                                  ? 'Aprovado'
                                  : req.status === 'rejected'
                                  ? 'Recusado'
                                  : 'Pendente'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              {req.status !== 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => handleApproveAccess(req.id)}
                                  className="flex-1 min-h-[38px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Check size={13} />
                                  <span>Aprovar</span>
                                </button>
                              )}
                              {req.status !== 'rejected' && (
                                <button
                                  type="button"
                                  onClick={() => handleRejectAccess(req.id)}
                                  className="flex-1 min-h-[38px] rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                                >
                                  <X size={13} />
                                  <span>Recusar</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteAccess(req.id)}
                                className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center cursor-pointer"
                                title="Excluir registro"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  isGlobalCoordinator && (
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 text-xs text-slate-600 dark:text-slate-300">
                      Sua conta possui acesso de leitura global da Equipe Gestora. Alterações de ano letivo e permissões são gerenciadas pelos tutores e pela conta Master.
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Preferências de tema e tela ficam salvas neste aparelho.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 px-5 py-2 text-xs font-black text-white transition-colors cursor-pointer"
            >
              Concluir
            </button>
          </div>
        </div>
      </div>

      {/* Hidden Print All Cards Container (Always Crisp White) */}
      {isMaster && (
        <div className="hidden print:block p-10 bg-white text-slate-900" id="settings-print-all-container">
          <div className="border-b-4 border-blue-600 pb-6 mb-10 flex justify-between items-end">
            <div>
              <h1 className="text-4xl font-black text-slate-900 uppercase tracking-tighter leading-none">
                Cartões de Acesso Familiar
              </h1>
              <p className="text-sm font-bold text-slate-500 mt-2 uppercase tracking-widest">
                EduManage • Programa de Tutoria
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-black text-blue-600 uppercase tracking-widest bg-blue-50 px-3 py-1 rounded-full">
                {visibleStudents.length} Estudantes
              </p>
            </div>
          </div>

          <div className="space-y-8">
            {visibleStudents.map((student) => {
              let origin = window.location.origin;
              if (origin.includes('-dev-')) origin = origin.replace('-dev-', '-pre-');
              const path = window.location.pathname.replace(/\/+$/, '');
              const shareUrl = `${origin}${path}/?family=${student.id}`;
              return (
                <div
                  key={student.id}
                  className="border-[3px] border-slate-100 rounded-[2.5rem] p-10 break-inside-avoid bg-white shadow-sm ring-1 ring-slate-200/50"
                >
                  <div className="flex gap-12 items-center">
                    <div className="flex-1 space-y-8">
                      <div className="bg-slate-50/50 border border-slate-100 rounded-[1.5rem] p-8">
                        <h4 className="text-xs font-black text-blue-700 uppercase tracking-[0.2em] mb-4 flex items-center gap-2">
                          <Zap size={16} fill="currentColor" /> O Programa de Tutoria
                        </h4>
                        <p className="text-sm font-bold text-slate-600 leading-relaxed text-justify opacity-80">
                          O programa de tutoria é uma metodologia de acompanhamento personalizado, onde o professor{' '}
                          <span className="text-blue-700 font-black underline decoration-2 underline-offset-4 uppercase">
                            {student.tutorName || 'seu tutor'}
                          </span>{' '}
                          orienta o aluno em sua trajetória acadêmica e pessoal, focando em seu{' '}
                          <span className="text-slate-900 font-black">Projeto de Vida</span>.
                        </p>
                      </div>
                      <div className="border-l-[6px] border-blue-600 pl-8">
                        <h2 className="text-4xl font-black text-slate-900 uppercase tracking-tight leading-tight">
                          {student.name}
                        </h2>
                        <p className="text-xl font-bold text-slate-400 uppercase tracking-[0.3em] mt-2">
                          Turma {student.class}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-center gap-6 shrink-0 bg-blue-600 p-10 rounded-[2rem] text-white shadow-xl shadow-blue-200">
                      <div className="p-4 bg-white rounded-2xl shadow-inner">
                        <QRCodeSVG value={shareUrl} size={150} />
                      </div>
                      <div className="text-center space-y-1">
                        <p className="text-[10px] font-black uppercase tracking-[0.25em]">Portal da Família</p>
                        <p className="text-[8px] font-bold opacity-70 uppercase tracking-widest whitespace-nowrap">
                          Aponte para o QR Code
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Nested Operational Modals */}
      {importModalMode && !isGlobalCoordinator && (
        <BatchCsvImportModal
          isOpen={Boolean(importModalMode)}
          initialMode={importModalMode}
          existingStudents={editableActiveStudents}
          onClose={() => setImportModalMode(null)}
          onImportComplete={() => {
            onDataUpdated?.();
          }}
        />
      )}

      {showArchiveModal && !isGlobalCoordinator && (
        <AnnualArchiveModal
          isOpen={showArchiveModal}
          onClose={() => {
            setShowArchiveModal(false);
            onDataUpdated?.();
          }}
          students={visibleStudents}
          onSelectStudent={(s) => {
            onSelectStudent?.(s, 'perfil');
            onClose();
          }}
        />
      )}

      {isMaster && showCoordinationModal && (
        <CoordinationAccessModal
          isOpen={showCoordinationModal}
          onClose={() => setShowCoordinationModal(false)}
          onUpdated={() => {
            onDataUpdated?.();
          }}
        />
      )}

      {showEmailConfigModal && (
        <EmailConfigModal
          isOpen={showEmailConfigModal}
          onClose={() => setShowEmailConfigModal(false)}
        />
      )}
    </>
  );
};
