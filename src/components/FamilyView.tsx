import React from 'react';
import { doc, collection, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Student, TutoringEvolution, AcademicTracking, AgreementLog, SubjectGrade, TutoringSchedule } from '../types';
import {
  safeAddDoc,
  safeGetDoc,
  safeGetDocs,
  safeUpdateDoc,
  saveLocalCache,
  loadLocalCache,
  useOnlineStatus,
  onSyncCompleted
} from '../lib/offlineSync';
import { PWAInstallButton } from './PWAInstallButton';
import { DeviceModeToggle } from './DeviceModeToggle';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import { 
  GraduationCap, 
  Calendar, 
  User, 
  Target, 
  ChevronRight, 
  AlertTriangle, 
  AlertCircle, 
  History, 
  Phone, 
  Home, 
  Mail, 
  Users, 
  Printer, 
  Trophy, 
  Star, 
  Award, 
  Medal, 
  Zap, 
  TrendingDown, 
  LogOut, 
  Clock, 
  Lock, 
  BookOpen, 
  HeartHandshake, 
  Sparkles, 
  CheckCircle2, 
  FileText 
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ptBR } from 'date-fns/locale';
import { cn, safeFormatDate } from '../lib/utils';

interface FamilyViewProps {
  studentId: string;
}

export const FamilyView: React.FC<FamilyViewProps> = ({ studentId }) => {
  const [student, setStudent] = React.useState<Student | null>(null);
  const [evolution, setEvolution] = React.useState<TutoringEvolution | null>(null);
  const [academic, setAcademic] = React.useState<AcademicTracking | null>(null);
  const [agreements, setAgreements] = React.useState<AgreementLog[]>([]);
  const [schedules, setSchedules] = React.useState<TutoringSchedule[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [activeTab, setActiveTab] = React.useState<'perfil' | 'tutoria' | 'academico'>('perfil');
  const [cachedAt, setCachedAt] = React.useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const { isMobileLayout } = useDeviceMode();

  const fetchData = React.useCallback(async (showSpinnerIfEmpty = true) => {
    const snapshotKey = `edumanage_family_snapshot_${studentId}`;
    const existingCache = loadLocalCache<{
      student: Student;
      evolution: TutoringEvolution | null;
      academic: AcademicTracking | null;
      agreements: AgreementLog[];
      schedules: TutoringSchedule[];
    }>(snapshotKey);

    if (existingCache?.data?.student) {
      setStudent(existingCache.data.student);
      setEvolution(existingCache.data.evolution || null);
      setAcademic(existingCache.data.academic || null);
      setAgreements(existingCache.data.agreements || []);
      setSchedules(existingCache.data.schedules || []);
      setCachedAt(existingCache.cachedAt);
      setLoading(false);
    } else if (showSpinnerIfEmpty) {
      setLoading(true);
    }

    try {
      const studentRef = doc(db, 'students', studentId);
      const studentSnap = await safeGetDoc(studentRef);

      if (studentSnap.exists()) {
        const studentData = { id: studentSnap.id, ...studentSnap.data() } as Student;
        if (studentData.familyAccessStatus === 'rejected') {
          setError('Acesso bloqueado. Entre em contato com a secretaria da escola.');
        } else {
          setError(null);
        }
        setStudent(studentData);

        const evolutionRef = doc(db, 'students', studentId, 'evolution', 'current');
        const academicRef = doc(db, 'students', studentId, 'academic', 'current');
        const agreementsRef = doc(db, 'students', studentId, 'agreements', 'history');
        const schedulesRef = collection(db, 'schedules');
        const q = query(schedulesRef, where('studentId', '==', studentId));

        const [evRes, acRes, agRes, scRes] = await Promise.allSettled([
          safeGetDoc(evolutionRef),
          safeGetDoc(academicRef),
          safeGetDoc(agreementsRef),
          safeGetDocs(q)
        ]);

        const nextEvolution =
          evRes.status === 'fulfilled' && evRes.value.exists()
            ? (evRes.value.data() as TutoringEvolution)
            : existingCache?.data?.evolution || null;

        const nextAcademic =
          acRes.status === 'fulfilled' && acRes.value.exists()
            ? (acRes.value.data() as AcademicTracking)
            : existingCache?.data?.academic || null;

        let nextAgreements = existingCache?.data?.agreements || [];
        if (agRes.status === 'fulfilled' && agRes.value.exists()) {
          const list = agRes.value.data()?.list || [];
          nextAgreements = [...list].sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
          );
        }

        let nextSchedules = existingCache?.data?.schedules || [];
        if (scRes.status === 'fulfilled') {
          const list = scRes.value.docs.map((d) => d.data() as TutoringSchedule);
          nextSchedules = list.sort((a, b) => {
            const dComp = a.date.localeCompare(b.date);
            if (dComp !== 0) return dComp;
            return a.startTime.localeCompare(b.startTime);
          });
        }

        setEvolution(nextEvolution);
        setAcademic(nextAcademic);
        setAgreements(nextAgreements);
        setSchedules(nextSchedules);

        const nowIso = new Date().toISOString();
        setCachedAt(nowIso);
        saveLocalCache(snapshotKey, {
          student: studentData,
          evolution: nextEvolution,
          academic: nextAcademic,
          agreements: nextAgreements,
          schedules: nextSchedules
        });
      } else if (!existingCache?.data?.student) {
        setError('Estudante não encontrado.');
      }
    } catch (err) {
      console.error(err);
      if (!existingCache?.data?.student) {
        setError(
          navigator.onLine
            ? 'Ocorreu um erro ao carregar os dados. Verifique o link.'
            : 'Sem conexão e sem dados em cache local. Conecte-se à internet no primeiro acesso.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  React.useEffect(() => {
    fetchData(true);
  }, [fetchData]);

  // Atualiza automaticamente os dados assim que a conexão retornar ou o sync concluir
  React.useEffect(() => {
    if (isOnline) {
      fetchData(false);
    }
  }, [isOnline, fetchData]);

  React.useEffect(() => {
    return onSyncCompleted(() => {
      fetchData(false);
    });
  }, [fetchData]);

  const handlePrint = () => {
    const printUrl = `${window.location.origin}${window.location.pathname}?print=true&id=${student?.id}`;
    window.open(printUrl, '_blank');
  };

  if (loading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-4">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Carregando portal da família...</p>
        </div>
      </div>
    );
  }

  if (error || !student) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-50 dark:bg-amber-950/50 text-amber-500">
          <AlertCircle size={40} />
        </div>
        <h1 className="text-xl font-black text-slate-800 dark:text-slate-100">Acesso Restrito</h1>
        <p className="mt-2 text-sm font-medium text-slate-500 dark:text-slate-400">{error || 'O link de acesso parece ser inválido ou expirou.'}</p>
      </div>
    );
  }

  const lastUpdate = safeFormatDate(student.updatedAt, "dd 'de' MMMM", { locale: ptBR });

  return (
    <div className="min-h-full bg-slate-50 dark:bg-slate-950 print:bg-white print:h-auto print:overflow-visible scroll-smooth" id="family-view-root">
      {/* Header */}
      <header className={cn("bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shadow-sm print:hidden", isMobileLayout ? "p-4" : "p-6")}>
        <div className="max-w-4xl mx-auto flex flex-wrap items-center gap-3 sm:gap-4">
          <div className={cn("rounded-2xl bg-blue-600 flex items-center justify-center text-white font-black shadow-lg shadow-blue-100 dark:shadow-none shrink-0", isMobileLayout ? "w-11 h-11 text-base" : "w-14 h-14 text-xl")}>
            {student.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className={cn("font-black text-slate-800 dark:text-slate-100 leading-tight", isMobileLayout ? "text-base" : "text-xl")}>Portal da Família</h1>
              {!isMobileLayout && (
                <span className="hidden sm:inline-flex items-center gap-1 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider">
                  <Lock size={10} /> Consulta / Leitura
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5">
              <p className="text-slate-500 dark:text-slate-400 text-xs font-bold uppercase tracking-tight">{student.name} • {student.class}</p>
              <div className="h-3 w-[1px] bg-slate-200 dark:bg-slate-700 hidden sm:block" />
              <p className="text-blue-600 dark:text-blue-400 text-xs font-bold uppercase tracking-tight flex items-center gap-1">
                <Mail size={12} /> {student.tutorName} {student.tutorContact && !isMobileLayout && <span className="text-slate-400 dark:text-slate-500">({student.tutorContact})</span>}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <DeviceModeToggle compact />
            <PWAInstallButton compact />
            <button 
              onClick={() => {
                localStorage.removeItem(`family_auth_${studentId}`);
                window.location.href = window.location.pathname; // Reload to clear state
              }}
              className="flex items-center gap-1.5 px-3 min-h-[40px] py-2 text-slate-400 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors text-[10px] font-black uppercase tracking-widest cursor-pointer rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <LogOut size={16} /> <span className={isMobileLayout ? "hidden" : "inline"}>Sair</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero Stats */}
      <div className={cn("bg-blue-700 dark:bg-blue-900 text-white print:bg-white print:text-slate-800 print:border-b-2 print:border-slate-200", isMobileLayout ? "p-4" : "p-6")}>
        <div className="max-w-4xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] opacity-60">Status do Acompanhamento</p>
            <p className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
              {isOnline ? 'Acompanhamento Ativo' : 'Consulta Off-line (Dados Locais)'}
              <span className={cn(
                "inline-block w-2 h-2 rounded-full",
                isOnline ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              )} />
            </p>
            {!isOnline && cachedAt && (
              <p className="text-[10px] font-bold text-blue-100 mt-0.5">
                Última sincronização local: {safeFormatDate(cachedAt, "dd/MM 'às' HH:mm", { locale: ptBR })}
              </p>
            )}
          </div>
          <div className="flex items-center gap-3 sm:gap-4">
             <button 
                onClick={handlePrint}
                className="flex items-center gap-2 px-3 min-h-[40px] py-1.5 bg-blue-600/50 hover:bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase transition-all print:hidden shadow-sm cursor-pointer"
             >
                <Printer size={14} /> Imprimir
             </button>
             <div className="text-right">
                <p className="text-[9px] font-black uppercase tracking-[0.2em] opacity-60">Última Atualização</p>
                <p className="text-sm sm:text-lg font-black tracking-tight">{lastUpdate}</p>
             </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <nav className="sticky top-0 z-10 bg-white dark:bg-slate-900 px-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 shadow-sm overflow-x-auto no-scrollbar print:hidden">
        <div className={cn("max-w-4xl mx-auto flex", isMobileLayout ? "space-x-2" : "space-x-8")}>
          {[
            { id: 'perfil', label: 'Dados Pessoais', icon: User },
            { id: 'tutoria', label: 'Evolução da Tutoria', icon: Target },
            { id: 'academico', label: 'Acadêmico', icon: GraduationCap },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as 'perfil' | 'tutoria' | 'academico')}
                className={cn(
                  "min-h-[46px] px-3 border-b-2 text-[11px] font-black uppercase tracking-wider transition-all whitespace-nowrap flex items-center gap-2 cursor-pointer",
                  activeTab === tab.id 
                    ? "border-blue-600 text-blue-600 dark:text-blue-400" 
                    : "border-transparent text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
                )}
              >
                <Icon size={14} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Content */}
      <main className={cn("max-w-4xl mx-auto print:p-0", isMobileLayout ? "p-3.5" : "p-4 md:p-8")}>
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="space-y-6 pb-20 print:pb-0"
          >
            <div className="print:hidden space-y-6">
              {activeTab === 'perfil' && (
                <FamilyPerfilView 
                  student={student} 
                  schedules={schedules}
                />
              )}
              {activeTab === 'tutoria' && (
                <div className="space-y-6">
                  <FamilyAgreementsHistory agreements={agreements} />
                  <FamilyTutoriaView evolution={evolution} />
                </div>
              )}
              {activeTab === 'academico' && <FamilyAcademicoView academic={academic} />}
            </div>
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Footer Info */}
      <footer className="max-w-4xl mx-auto px-6 pb-12 text-center">
        <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-relaxed">
          Este é um canal exclusivo para responsáveis em modo de leitura e consulta.<br/>
          As informações são confidenciais e protegidas.
        </p>
      </footer>
    </div>
  );
};

const FamilyAttendanceMetricCard: React.FC<{ schedules: TutoringSchedule[] }> = ({ schedules }) => {
  const evaluatedSchedules = React.useMemo(() => {
    return schedules.filter(s => s.status === 'Realizado' || s.status === 'Falta Justificada' || s.status === 'Falta Injustificada');
  }, [schedules]);

  const pCount = React.useMemo(() => evaluatedSchedules.filter(s => s.status === 'Realizado').length, [evaluatedSchedules]);
  const aJustified = React.useMemo(() => evaluatedSchedules.filter(s => s.status === 'Falta Justificada').length, [evaluatedSchedules]);
  const aUnjustified = React.useMemo(() => evaluatedSchedules.filter(s => s.status === 'Falta Injustificada').length, [evaluatedSchedules]);
  const aCount = aJustified + aUnjustified;
  const tCount = pCount + aCount;

  const rate = tCount > 0 ? Math.round((pCount / tCount) * 100) : null;

  if (rate === null) return null;

  const statusLabel = rate >= 90 ? 'Excelente' : rate >= 75 ? 'Regular' : 'Atenção';
  const statusColor = rate >= 90 ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' : rate >= 75 ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800' : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';

  return (
    <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">
            Frequência e Assiduidade nas Tutorias
          </h3>
          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">Participação nas sessões individuais de acompanhamento</p>
        </div>
        <span className={`text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full border ${statusColor}`}>
          {statusLabel}
        </span>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-6 bg-slate-50/50 dark:bg-slate-800/50 p-6 rounded-2xl border border-slate-100 dark:border-slate-700">
        <div className="relative flex items-center justify-center shrink-0 self-center">
          <svg className="w-20 h-20 transform -rotate-90">
            <circle cx="40" cy="40" r="34" className="stroke-slate-100 dark:stroke-slate-700" strokeWidth="6" fill="transparent" />
            <circle 
              cx="40" 
              cy="40" 
              r="34" 
              className={rate >= 90 ? "stroke-emerald-500" : rate >= 75 ? "stroke-amber-500" : "stroke-rose-500"} 
              strokeWidth="6" 
              fill="transparent" 
              strokeDasharray={2 * Math.PI * 34}
              strokeDashoffset={2 * Math.PI * 34 * (1 - rate / 100)}
              strokeLinecap="round"
            />
          </svg>
          <span className="absolute text-sm font-black text-slate-800 dark:text-slate-100">{rate}%</span>
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-black text-slate-700 dark:text-slate-200">Taxa de Presença nas Tutorias: {rate}%</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
            Manter uma boa frequência nas tutorias individuais é fundamental para consolidar os combinados e acelerar o desenvolvimento do estudante.
          </p>
          <div className="flex flex-wrap gap-4 pt-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <div>Realizadas: <span className="font-extrabold text-slate-800 dark:text-slate-100">{pCount}</span></div>
            <div>Ausências Justificadas: <span className="font-extrabold text-amber-600 dark:text-amber-400">{aJustified}</span></div>
            <div>Ausências Injustificadas: <span className="font-extrabold text-rose-600 dark:text-rose-400">{aUnjustified}</span></div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface FamilyPerfilViewProps {
  student: Student;
  schedules: TutoringSchedule[];
}

const FamilyPerfilView: React.FC<FamilyPerfilViewProps> = ({ student, schedules }) => {
  const nextSchedule = React.useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const active = schedules.filter(s => 
      (s.status === 'Agendado' || s.status === 'Reagendado') && 
      s.date >= todayStr
    );
    return active[0] || null;
  }, [schedules]);

  const ackStorageKey = `edumanage_family_ack_${student.id}`;
  const [savedAck, setSavedAck] = React.useState<{
    timestamp: string;
    ackMessage?: string;
    scheduleId?: string;
    scheduleDate?: string;
  } | null>(() => loadLocalCache<{
    timestamp: string;
    ackMessage?: string;
    scheduleId?: string;
    scheduleDate?: string;
  }>(ackStorageKey)?.data || null);
  const [showAckForm, setShowAckForm] = React.useState(false);
  const [ackMessageInput, setAckMessageInput] = React.useState('');
  const [isSendingAck, setIsSendingAck] = React.useState(false);
  const [ackError, setAckError] = React.useState<string | null>(null);

  const handleConfirmCiencia = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSendingAck(true);
    setAckError(null);
    const nowIso = new Date().toISOString();
    const trimmedNote = ackMessageInput.trim();

    try {
      const logPayload: Record<string, string> = {
        timestamp: nowIso,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Portal da Família',
        type: 'ciencia_familia'
      };
      if (trimmedNote) logPayload.ackMessage = trimmedNote;
      if (nextSchedule?.id) logPayload.scheduleId = nextSchedule.id;
      if (nextSchedule?.date) logPayload.scheduleDate = nextSchedule.date;

      await safeAddDoc(
        collection(db, 'students', student.id, 'accessLogs'),
        logPayload,
        `Confirmação de ciência (${student.name})`
      );

      try {
        await safeUpdateDoc(
          doc(db, 'students', student.id),
          {
            lastFamilyAccess: nowIso,
            updatedAt: nowIso
          },
          `Registro de leitura da família (${student.name})`
        );
      } catch (updateErr) {
        console.warn('Aviso ao atualizar último acesso da família:', updateErr);
      }

      const localAck = {
        timestamp: nowIso,
        ackMessage: trimmedNote || undefined,
        scheduleId: nextSchedule?.id,
        scheduleDate: nextSchedule?.date
      };
      saveLocalCache(ackStorageKey, localAck);
      setSavedAck(localAck);
      setAckMessageInput('');
      setShowAckForm(false);
    } catch (err) {
      console.error('Erro ao confirmar ciência:', err);
      setAckError('Não foi possível registrar a confirmação agora. Tente novamente.');
    } finally {
      setIsSendingAck(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Alerta de Próxima Consulta em Destaque */}
      {nextSchedule && (
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-6 rounded-2xl text-white shadow-xl shadow-blue-100 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-blue-500">
          <div className="flex items-start gap-4">
            <div className="bg-white/10 p-3 rounded-xl border border-white/15 text-white shrink-0 mt-0.5">
              <Calendar size={24} className="text-amber-300" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-200">Próximo Atendimento de Tutoria</p>
              <h4 className="text-lg font-black tracking-tight mt-0.5">Compromisso Agendado</h4>
              <p className="text-xs text-blue-100/90 mt-1 font-semibold leading-relaxed">
                Há uma sessão de tutoria marcada com o professor tutor. Veja abaixo os detalhes do compromisso:
              </p>
              
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4 text-xs font-black uppercase">
                <span className="bg-white/10 px-3 py-1.5 rounded-xl border border-white/10 flex items-center gap-1.5 tabular-nums">
                  <Calendar size={12} className="text-amber-300" />
                  {safeFormatDate(nextSchedule.date, "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}
                </span>
                <span className="bg-white/10 px-3 py-1.5 rounded-xl border border-white/10 flex items-center gap-1.5 tabular-nums">
                  <Clock size={12} className="text-amber-300" />
                  {nextSchedule.startTime}h - {nextSchedule.endTime}h
                </span>
                <span className="bg-amber-400 text-slate-900 px-2 py-1 rounded-lg text-[9px]">
                  {nextSchedule.type}
                </span>
              </div>

              {nextSchedule.agenda && (
                <div className="mt-4 bg-white/5 border border-white/10 p-3.5 rounded-xl text-xs text-blue-100">
                  <p className="text-[9px] font-black uppercase tracking-wider text-blue-200 mb-1">Pauta / Objetivo do Atendimento</p>
                  <p className="font-medium italic leading-relaxed">"{nextSchedule.agenda}"</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmação de Ciência / Leitura pela Família */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className={cn(
              'p-2.5 rounded-xl shrink-0',
              savedAck ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
            )}>
              <CheckCircle2 size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Confirmação de Ciência e Leitura
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {nextSchedule
                  ? `Confirme ao professor tutor que a família visualizou o atendimento de ${safeFormatDate(nextSchedule.date, 'dd/MM')} e o acompanhamento atual.`
                  : 'Registre que a família visualizou as informações e o acompanhamento escolar mais recente.'}
              </p>
            </div>
          </div>

          {savedAck && !showAckForm && (
            <div className="flex flex-col items-start sm:items-end gap-1 shrink-0">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                <CheckCircle2 size={14} />
                Ciente em {safeFormatDate(savedAck.timestamp, "dd/MM 'às' HH:mm", { locale: ptBR })}
              </span>
              <button
                type="button"
                onClick={() => setShowAckForm(true)}
                className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Enviar nova confirmação ou recado
              </button>
            </div>
          )}
        </div>

        {savedAck?.ackMessage && !showAckForm && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-4 py-2.5 text-xs text-slate-700 dark:text-slate-200">
            <span className="font-semibold text-slate-500 dark:text-slate-400">Último recado registrado: </span>
            <span className="italic">"{savedAck.ackMessage}"</span>
          </div>
        )}

        {(!savedAck || showAckForm) && (
          <form onSubmit={handleConfirmCiencia} className="space-y-3 pt-1">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Recado breve para o professor tutor (opcional)
              </label>
              <input
                type="text"
                maxLength={240}
                value={ackMessageInput}
                onChange={(e) => setAckMessageInput(e.target.value)}
                placeholder="Ex: Ciente da data, combinados conversados em casa."
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"
              />
            </div>

            {ackError && (
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">{ackError}</p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              {showAckForm && (
                <button
                  type="button"
                  onClick={() => setShowAckForm(false)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={isSendingAck}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <CheckCircle2 size={15} />
                <span>{isSendingAck ? 'Registrando...' : 'Confirmar Ciência'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Banner de Leitura */}
      <div className="flex items-center justify-between bg-blue-50 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800 px-5 py-3 rounded-2xl">
        <div className="flex items-center gap-2.5">
          <User className="text-blue-600 dark:text-blue-400 shrink-0" size={18} />
          <div>
            <h3 className="text-xs font-black text-blue-900 dark:text-blue-200 uppercase tracking-widest">
              Dados Pessoais e Cadastrais
            </h3>
            <p className="text-[10px] font-semibold text-blue-700 dark:text-blue-300">Visualização de consulta para responsáveis legais</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0 shadow-sm">
          <Lock size={12} /> Somente Leitura
        </span>
      </div>

      {/* Dados do Estudante e Contato */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
        <h4 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] border-l-4 border-blue-600 pl-3">
          1. Identificação do Estudante
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
          <ReadOnlyInfoCard label="Nome Completo" value={student.name} icon={<User size={16} />} />
          <ReadOnlyInfoCard label="Turma / Série" value={student.class} icon={<GraduationCap size={16} />} />
          <ReadOnlyInfoCard label="Data de Nascimento" value={student.birthDate} icon={<Calendar size={16} />} />
          <ReadOnlyInfoCard label="Telefone do Aluno" value={student.phone} icon={<Phone size={16} />} />
          <div className="md:col-span-2">
            <ReadOnlyInfoCard label="Endereço Residencial" value={student.address} icon={<Home size={16} />} />
          </div>
        </div>
      </div>

      {/* Filiação e Dados Familiares */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
        <h4 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] border-l-4 border-indigo-600 pl-3">
          2. Filiação e Contatos dos Responsáveis
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          <ReadOnlyInfoCard label="Nome do Pai" value={student.family?.fatherName} icon={<Users size={16} />} />
          <ReadOnlyInfoCard label="Telefone do Pai" value={student.family?.fatherPhone} icon={<Phone size={16} />} />
          <ReadOnlyInfoCard label="Nome da Mãe" value={student.family?.motherName} icon={<Users size={16} />} />
          <ReadOnlyInfoCard label="Telefone da Mãe" value={student.family?.motherPhone} icon={<Phone size={16} />} />
          {student.family?.siblings && (
            <ReadOnlyInfoCard label="Irmãos" value={student.family.siblings} icon={<Users size={16} />} />
          )}
          {student.family?.otherRelatives && (
            <ReadOnlyInfoCard label="Outros Familiares" value={student.family.otherRelatives} icon={<Users size={16} />} />
          )}
        </div>
      </div>

      {/* Professor Tutor */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
        <h4 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] border-l-4 border-amber-500 pl-3">
          3. Professor(a) Tutor(a) Responsável
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          <ReadOnlyInfoCard label="Nome do Tutor" value={student.tutorName} icon={<HeartHandshake size={16} />} />
          <ReadOnlyInfoCard label="Contato / E-mail do Tutor" value={student.tutorContact} icon={<Mail size={16} />} />
        </div>
      </div>

      {/* Frequência nas tutorias */}
      <FamilyAttendanceMetricCard schedules={schedules} />

      {/* Projeto de Vida */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] border-l-4 border-purple-600 pl-3">
            4. Projeto de Vida (Visão de Futuro)
          </h3>
          <span className="text-[9px] font-black text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-2.5 py-0.5 rounded-full border border-purple-100 dark:border-purple-800 uppercase">
            Acompanhamento Contínuo
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-4">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
              <Sparkles size={14} className="text-amber-500" /> Sonhos e Metas do Estudante
            </p>
            {student.visionOfFuture?.dreams && student.visionOfFuture.dreams.length > 0 ? (
              <div className="space-y-2">
                {student.visionOfFuture.dreams.map((d, i) => (
                  <div key={i} className="flex items-center space-x-3 text-sm font-bold text-slate-700 dark:text-slate-200 bg-blue-50/50 dark:bg-blue-950/40 p-3.5 rounded-xl border border-blue-100/50 dark:border-blue-900/60">
                    <span className="text-blue-600 dark:text-blue-400 font-extrabold text-sm">★</span>
                    <span>{d}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-slate-500 italic bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-100 dark:border-slate-700">Nenhum sonho registrado ainda.</p>
            )}
          </div>

          <div className="space-y-4">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
              <Target size={14} className="text-purple-600 dark:text-purple-400" /> Foco e Projeto Atual
            </p>
            {student.visionOfFuture?.lifeProject && student.visionOfFuture.lifeProject.length > 0 ? (
              <div className="space-y-2">
                {student.visionOfFuture.lifeProject.map((p, i) => (
                  <div key={i} className="flex items-center space-x-3 text-sm font-bold text-slate-700 dark:text-slate-200 bg-purple-50/50 dark:bg-purple-950/40 p-3.5 rounded-xl border border-purple-100/50 dark:border-purple-900/60">
                    <div className="h-2 w-2 rounded-full bg-purple-500 shrink-0" />
                    <span>{p}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-slate-500 italic bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-100 dark:border-slate-700">Nenhum projeto registrado ainda.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const ReadOnlyInfoCard: React.FC<{
  label: string;
  value?: string;
  icon: React.ReactNode;
}> = ({ label, value, icon }) => (
  <div>
    <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest flex items-center gap-1.5 mb-1.5">
      {icon}
      {label}
    </p>
    <div className={cn(
      "text-sm font-bold px-4 py-3 rounded-xl border",
      value && value.trim() !== ''
        ? "bg-slate-50/70 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100"
        : "bg-slate-50/40 dark:bg-slate-800/40 border-dashed border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 italic font-medium"
    )}>
      {value && value.trim() !== '' ? value : 'Não informado'}
    </div>
  </div>
);

const FamilyTutoriaView: React.FC<{ evolution: TutoringEvolution | null }> = ({ evolution }) => {
  return (
    <div className="space-y-6">
      {/* Banner de Leitura */}
      <div className="flex items-center justify-between bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800 px-5 py-3 rounded-2xl">
        <div className="flex items-center gap-2.5">
          <Target className="text-emerald-700 dark:text-emerald-400 shrink-0" size={18} />
          <div>
            <h3 className="text-xs font-black text-emerald-900 dark:text-emerald-200 uppercase tracking-widest">
              Evolução da Tutoria
            </h3>
            <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Acompanhamento do desenvolvimento socioemocional e combinados</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0 shadow-sm">
          <Lock size={12} /> Somente Leitura
        </span>
      </div>

      {!evolution ? (
        <div className="bg-white dark:bg-slate-900 p-12 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-center">
          <BookOpen size={36} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Nenhum registro de evolução lançado pelo tutor até o momento.</p>
          <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Os dados serão exibidos aqui assim que forem atualizados na tutoria.</p>
        </div>
      ) : (
        <>
          {/* I. Perfil e Potencialidades */}
          <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <h3 className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-6 border-l-4 border-blue-600 pl-4">
              I. Perfil e Potencialidades
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <DisplayTriple title="7. Gostos e Preferências" values={evolution.preferences} />
              <DisplayTriple title="8. Virtudes" values={evolution.virtues} />
              <DisplayTriple title="9. Habilidades" values={evolution.skills} />
            </div>
          </div>

          {/* II. Pontos Positivos */}
          <div className="bg-blue-50/50 dark:bg-blue-950/30 p-8 rounded-2xl border border-blue-100 dark:border-blue-900/60">
            <h3 className="text-xs font-black text-blue-700 dark:text-blue-400 uppercase tracking-[0.2em] mb-6 border-l-4 border-blue-400 pl-4">
              II. Desenvolvimento e Fortalezas
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <DisplayTriple title="10. Pontos Positivos Atuais" values={evolution.positivePoints} />
              <DisplayTriple title="11. Sugestões de Ação" values={evolution.positiveActions} />
            </div>
          </div>

          {/* III. Fragilidades */}
          <div className="bg-orange-50/50 dark:bg-orange-950/30 p-8 rounded-2xl border border-orange-100 dark:border-orange-900/60">
            <h3 className="text-xs font-black text-orange-700 dark:text-orange-400 uppercase tracking-[0.2em] mb-6 border-l-4 border-orange-400 pl-4">
              III. Pontos de Atenção e Vulnerabilidades
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <DisplayTriple title="12. Fragilidades / Vulnerabilidades" values={evolution.fragilities} />
              <DisplayTriple title="13. Principais Pontos de Atenção" values={evolution.attentionPoints} />
              <DisplayTriple title="14. O que fazer" values={evolution.attentionActions} />
              <DisplayTriple title="15. O que NÃO fazer" values={evolution.attentionDontDo} />
            </div>
          </div>

          {/* IV. Combinados de Atitude (Campos 16 e 17) */}
          <div className="bg-emerald-50/50 dark:bg-emerald-950/30 p-8 rounded-2xl border border-emerald-100 dark:border-emerald-900/60">
            <div className="flex items-center justify-between mb-6 border-l-4 border-emerald-400 pl-4">
              <h3 className="text-xs font-black text-emerald-700 dark:text-emerald-400 uppercase tracking-[0.2em]">
                IV. Combinados de Atitude
              </h3>
              <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/60 px-2.5 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                <CheckCircle2 size={12} /> Interligado
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <DisplayTriple title="16. O que fazer e quando fazer" values={evolution.agreementsToDo} />
              <DisplayTriple title="17. O que NÃO fazer" values={evolution.agreementsNotToDo} />
            </div>
          </div>

          {/* V. Registros de Tutoria */}
          <div className="bg-slate-100/60 dark:bg-slate-900/70 p-8 rounded-2xl border border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-[0.2em] mb-6 border-l-4 border-slate-400 pl-4">
              V. Registros de Tutoria e Encaminhamentos
            </h3>
            <div className="grid grid-cols-1 gap-6">
              <DisplayTriple title="18. Registros e Fatos Relevantes" values={evolution.schoolOccurrences} />
            </div>
          </div>

          {/* VI. Acadêmico e Protagonismo (Campos 19-23) */}
          <div className="bg-slate-900 p-8 rounded-2xl text-white shadow-xl border border-slate-800">
            <h3 className="text-xs font-black text-blue-400 uppercase tracking-[0.2em] mb-8 border-l-4 border-blue-500 pl-4">
              VI. Planejamento Acadêmico e Protagonismo
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-6">
                <DisplayTriple title="19. Prioridades Acadêmicas" values={evolution.academicPriorities} dark />
                <DisplayTriple title="20. Combinados Acadêmicos" values={evolution.academicAgreements} dark />
              </div>
              <div className="space-y-6">
                <DisplayTriple title="21. Prioridades Protagonismo" values={evolution.protagonismPriorities} dark />
                <DisplayTriple title="22. Combinados Protagonismo" values={evolution.protagonismAgreements} dark />
              </div>
            </div>
            <div className="mt-8 pt-8 border-t border-slate-800">
              <DisplayTriple title="23. Combinados com Educadores" values={evolution.educatorsAgreements} dark />
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const FamilyAgreementsHistory: React.FC<{ agreements: AgreementLog[] }> = ({ agreements }) => {
  if (agreements.length === 0) return null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
      <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <History size={16} className="text-blue-600 dark:text-blue-400" />
          <h3 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Histórico de Combinados Registrados</h3>
        </div>
        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">{agreements.length} registro(s)</span>
      </div>
      <div className="p-6 space-y-4 max-h-96 overflow-y-auto">
        {agreements.map((item) => (
          <div key={item.id} className="flex gap-4 items-start pb-4 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0">
            <div className="w-16 shrink-0 pt-1">
              <span className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-tight block">{safeFormatDate(item.date, "dd/MM")}</span>
              <span className="text-[8px] font-medium text-slate-400 dark:text-slate-500">{safeFormatDate(item.date, "yyyy")}</span>
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className={cn(
                  "text-[8px] font-black px-2 py-0.5 rounded uppercase tracking-wider",
                  item.type === 'fazer' ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800" :
                  item.type === 'nao-fazer' ? "bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800" :
                  "bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                )}>
                  {item.type === 'fazer' ? 'O que Fazer' : item.type === 'nao-fazer' ? 'O que Não Fazer' : 'Registro'}
                </span>
                <span className="text-[8px] font-bold text-slate-400 dark:text-slate-500 uppercase">• {item.category}</span>
              </div>
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200 leading-snug">{item.content}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const DisplayTriple: React.FC<{ title: string; values?: string[] | string; dark?: boolean }> = ({ title, values, dark }) => {
  const safeValues = Array.isArray(values) ? values : (typeof values === 'string' ? [values] : []);
  const filtered = safeValues.filter(v => v && typeof v === 'string' && v.trim() !== '');

  return (
    <div>
      <p className={cn("text-[10px] font-black uppercase tracking-widest mb-3", dark ? "text-slate-400" : "text-slate-500 dark:text-slate-400")}>
        {title}
      </p>
      {filtered.length === 0 ? (
        <div className={cn(
          "p-3 rounded-xl border text-xs italic",
          dark ? "bg-slate-800/60 border-slate-800 text-slate-500" : "bg-slate-50/50 dark:bg-slate-800/50 border-slate-100 dark:border-slate-700 text-slate-400 dark:text-slate-500"
        )}>
          Nenhum item registrado.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((v, i) => (
            <div key={i} className={cn(
              "p-3 rounded-xl border text-sm font-bold flex gap-3",
              dark ? "bg-slate-800 border-slate-700 text-slate-200" : "bg-white dark:bg-slate-800 border-slate-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-sm"
            )}>
              <span className={dark ? "text-blue-400 font-black" : "text-blue-600 dark:text-blue-400 font-black"}>{i + 1}.</span>
              <span className="leading-snug">{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const FamilyAcademicoView: React.FC<{ academic: AcademicTracking | null }> = ({ academic }) => {
  const { isMobileLayout } = useDeviceMode();
  return (
    <div className="space-y-6">
      {/* Banner de Leitura */}
      <div className="flex items-center justify-between bg-purple-50 dark:bg-purple-950/40 border border-purple-200/80 dark:border-purple-800/70 px-5 py-3 rounded-2xl">
        <div className="flex items-center gap-2.5">
          <GraduationCap className="text-purple-700 dark:text-purple-400 shrink-0" size={18} />
          <div>
            <h3 className="text-xs font-black text-purple-900 dark:text-purple-200 uppercase tracking-widest">
              Acompanhamento Acadêmico
            </h3>
            <p className="text-[10px] font-semibold text-purple-700 dark:text-purple-300">Boletim de notas, frequência escolar e conquistas</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0 shadow-sm">
          <Lock size={12} /> Somente Leitura
        </span>
      </div>

      {!academic || !academic.grades || Object.keys(academic.grades).length === 0 ? (
        <div className="bg-white dark:bg-slate-900 p-12 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-center">
          <FileText size={36} className="mx-auto text-slate-300 dark:text-slate-600 mb-3" />
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Aguardando lançamento das notas escolares pelo colégio.</p>
          <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Assim que as notas forem inseridas, o boletim completo aparecerá nesta aba.</p>
        </div>
      ) : (
        <>
          {/* Frequência Escolar se disponível */}
          {academic.attendance !== undefined && (
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center justify-between">
              <div>
                <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Frequência Escolar Geral</h4>
                <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-0.5">Assiduidade nas aulas regulares</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={cn(
                  "text-lg font-black px-4 py-1.5 rounded-xl border",
                  academic.attendance >= 85 ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800" :
                  academic.attendance >= 75 ? "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800" :
                  "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                )}>
                  {academic.attendance}%
                </span>
              </div>
            </div>
          )}

          {/* Critical Alerts Banner for Family */}
          {(() => {
            const grades = academic.grades || {};
            const criticalAlerts = (Object.entries(grades) as [string, SubjectGrade][])
              .filter(([_, g]) => (g.final !== undefined && g.final < 5) || [g.q1, g.q2, g.q3, g.q4].some(val => val !== undefined && val! < 5))
              .map(([subject, g]) => {
                const lowQuarters = (['q1', 'q2', 'q3', 'q4'] as const)
                  .filter(q => g[q] !== undefined && g[q]! < 5);
                return { subject, lowQuarters };
              });

            if (criticalAlerts.length === 0) return null;

            return (
              <motion.div 
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-200/80 dark:border-rose-800/70 rounded-2xl p-6 shadow-sm"
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-900/60 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                    <AlertTriangle size={22} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-rose-900 dark:text-rose-200 uppercase tracking-widest">Alerta de Desempenho Escolar</h3>
                    <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-tight">Disciplinas com notas que demandam reforço ou atenção especial</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {criticalAlerts.map(alert => (
                    <div key={alert.subject} className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-rose-200 dark:border-rose-800/70 flex items-center justify-between shadow-sm">
                      <span className="text-xs font-black text-slate-800 dark:text-slate-100">{alert.subject}</span>
                      <div className="flex gap-1">
                        {alert.lowQuarters.map(q => (
                          <span key={q} className="text-[8px] font-black bg-rose-600 text-white px-2 py-0.5 rounded uppercase">
                            {q.toUpperCase()}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            );
          })()}

          {/* Boletim de Notas */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="px-4 sm:px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Boletim Escolar por Disciplina</h4>
              <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">Média para aprovação: 6.0</span>
            </div>

            {isMobileLayout ? (
              <div className="p-3.5 space-y-3 bg-slate-50/40 dark:bg-slate-950/40">
                {Object.keys(academic.grades).sort().map((sub) => {
                  const grade = academic.grades![sub];
                  const isUnderAverage = grade.final !== undefined && grade.final < 6;
                  const isCritical = grade.final !== undefined && grade.final < 5;
                  const hasCriticalQuarter = [grade.q1, grade.q2, grade.q3, grade.q4].some(v => v !== undefined && v! < 5);

                  return (
                    <div
                      key={sub}
                      className={cn(
                        "rounded-2xl border p-3.5 bg-white dark:bg-slate-900 shadow-2xs space-y-3",
                        isCritical
                          ? "border-rose-200 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/30"
                          : isUnderAverage
                          ? "border-amber-200 dark:border-amber-800 bg-amber-50/20 dark:bg-amber-950/25"
                          : "border-slate-200 dark:border-slate-800"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          {isUnderAverage && (
                            <span
                              className={cn(
                                "flex h-2.5 w-2.5 rounded-full shrink-0",
                                isCritical || hasCriticalQuarter ? "bg-rose-500 animate-pulse" : "bg-amber-400"
                              )}
                            />
                          )}
                          <h5 className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">{sub}</h5>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500">Média</span>
                          <span
                            className={cn(
                              "inline-flex min-w-[2.75rem] justify-center py-1 px-2 rounded-xl text-xs font-black ring-1 tabular-nums",
                              isCritical
                                ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 ring-rose-200 dark:ring-rose-800"
                                : isUnderAverage
                                ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 ring-amber-200 dark:ring-amber-800"
                                : "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 ring-blue-200 dark:ring-blue-800"
                            )}
                          >
                            {grade.final !== undefined ? grade.final.toFixed(1) : '-'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        {(['q1', 'q2', 'q3', 'q4'] as const).map((q, qIdx) => {
                          const val = grade[q];
                          return (
                            <div
                              key={q}
                              className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700 py-2 px-1 text-center"
                            >
                              <span className="block text-[9px] font-black uppercase text-slate-400 dark:text-slate-500">
                                {qIdx + 1}º Bim
                              </span>
                              <span
                                className={cn(
                                  "mt-0.5 block text-sm font-black tabular-nums",
                                  val !== undefined && val < 5
                                    ? "text-rose-600 dark:text-rose-400"
                                    : val !== undefined && val < 6
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-slate-800 dark:text-slate-100"
                                )}
                              >
                                {val !== undefined ? val : '-'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto no-scrollbar relative">
                <table className="w-full text-left min-w-[500px]">
                  <thead className="bg-slate-50/70 dark:bg-slate-800/80 border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-6 py-3.5 text-[10px] uppercase font-black">Disciplina</th>
                      <th className="px-4 py-3.5 text-[10px] uppercase font-black text-center">1º Bim</th>
                      <th className="px-4 py-3.5 text-[10px] uppercase font-black text-center">2º Bim</th>
                      <th className="px-4 py-3.5 text-[10px] uppercase font-black text-center">3º Bim</th>
                      <th className="px-4 py-3.5 text-[10px] uppercase font-black text-center">4º Bim</th>
                      <th className="px-6 py-3.5 text-[10px] uppercase font-black text-center">Média Final</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {Object.keys(academic.grades).sort().map(sub => {
                      const grade = academic.grades![sub];
                      const isUnderAverage = grade.final !== undefined && grade.final < 6;
                      const isCritical = grade.final !== undefined && grade.final < 5;
                      const hasCriticalQuarter = [grade.q1, grade.q2, grade.q3, grade.q4].some(v => v !== undefined && v! < 5);

                      return (
                        <tr key={sub} className={cn(
                          "hover:bg-slate-50/60 dark:hover:bg-slate-800/50 transition-colors",
                          isUnderAverage && "bg-amber-50/20 dark:bg-amber-950/20",
                          isCritical && "bg-rose-50/30 dark:bg-rose-950/25"
                        )}>
                          <td className="px-6 py-4 font-bold text-slate-800 dark:text-slate-100 text-sm flex items-center gap-2">
                            {sub}
                            {isUnderAverage && (
                              <span className={cn(
                                "flex h-2 w-2 rounded-full shrink-0",
                                isCritical || hasCriticalQuarter ? "bg-rose-500 animate-pulse" : "bg-amber-400"
                              )} />
                            )}
                          </td>
                          <td className={cn("px-4 py-4 text-center font-black text-sm", grade.q1 !== undefined && grade.q1 < 5 ? "text-rose-600 dark:text-rose-400 font-extrabold" : grade.q1 !== undefined && grade.q1 < 6 ? "text-amber-600 dark:text-amber-400" : "text-slate-700 dark:text-slate-200")}>{grade.q1 ?? '-'}</td>
                          <td className={cn("px-4 py-4 text-center font-black text-sm", grade.q2 !== undefined && grade.q2 < 5 ? "text-rose-600 dark:text-rose-400 font-extrabold" : grade.q2 !== undefined && grade.q2 < 6 ? "text-amber-600 dark:text-amber-400" : "text-slate-700 dark:text-slate-200")}>{grade.q2 ?? '-'}</td>
                          <td className={cn("px-4 py-4 text-center font-black text-sm", grade.q3 !== undefined && grade.q3 < 5 ? "text-rose-600 dark:text-rose-400 font-extrabold" : grade.q3 !== undefined && grade.q3 < 6 ? "text-amber-600 dark:text-amber-400" : "text-slate-700 dark:text-slate-200")}>{grade.q3 ?? '-'}</td>
                          <td className={cn("px-4 py-4 text-center font-black text-sm", grade.q4 !== undefined && grade.q4 < 5 ? "text-rose-600 dark:text-rose-400 font-extrabold" : grade.q4 !== undefined && grade.q4 < 6 ? "text-amber-600 dark:text-amber-400" : "text-slate-700 dark:text-slate-200")}>{grade.q4 ?? '-'}</td>
                          <td className="px-6 py-4 text-center">
                            <span className={cn(
                              "inline-block min-w-[2.75rem] py-1 rounded-lg text-xs font-black ring-1",
                              isCritical
                                ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 ring-rose-200 dark:ring-rose-800 shadow-sm" 
                                : isUnderAverage ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 ring-amber-200 dark:ring-amber-800" : "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 ring-blue-200 dark:ring-blue-800"
                            )}>
                              {grade.final !== undefined ? grade.final.toFixed(1) : '-'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Conquistas Acadêmicas */}
          {academic.achievements && academic.achievements.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
              <div className="p-6 border-b border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/30 flex items-center gap-3">
                <Trophy className="text-amber-500" size={20} />
                <div>
                  <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Conquistas e Destaques</h3>
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-0.5">Reconhecimento pelo empenho e protagonismo</p>
                </div>
              </div>
              <div className="p-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {academic.achievements.map((achievement) => (
                    <div key={achievement.id} className="flex gap-4 p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/60">
                      <div className="w-10 h-10 shrink-0 rounded-full bg-white dark:bg-slate-900 flex items-center justify-center shadow-sm border border-slate-100 dark:border-slate-700">
                        {achievement.type === 'destaque' && <Star className="text-amber-500" size={18} />}
                        {achievement.type === 'certificacao' && <Award className="text-blue-500" size={18} />}
                        {achievement.type === 'olimpiada' && <Medal className="text-emerald-500" size={18} />}
                        {achievement.type === 'evolucao' && <TrendingDown className="rotate-180 text-blue-600" size={18} />}
                        {achievement.type === 'socioemocional' && <Zap className="text-purple-500" size={18} />}
                        {achievement.type === 'outro' && <Trophy className="text-slate-400" size={18} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between items-start gap-2">
                          <p className="text-[8px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest mb-1">{achievement.type.toUpperCase()}</p>
                          <span className="text-[8px] font-bold text-slate-400 dark:text-slate-500">{safeFormatDate(achievement.date, "dd/MM/yyyy")}</span>
                        </div>
                        <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 leading-tight mb-1 truncate">{achievement.title}</h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed line-clamp-2">{achievement.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
