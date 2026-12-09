import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, doc, or, orderBy, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  isStudentAssociatedWithUser
} from '../lib/firebase';
import { useAccess } from '../contexts/AccessContext';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import { onSyncCompleted, safeGetDoc, safeGetDocs } from '../lib/offlineSync';
import {
  AcademicTracking,
  AgreementLog,
  Student,
  TutoringSchedule
} from '../types';
import {
  evaluateStudentRisk,
  RiskLevel,
  StudentRiskAssessment
} from '../lib/ewsRisk';
import { PendingRescheduleAlerts } from './PendingRescheduleAlerts';
import { UnifiedAttendanceModal } from './UnifiedAttendanceModal';
import { WhatsAppMessageModal } from './WhatsAppMessageModal';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck2,
  GraduationCap,
  MessageCircle,
  Plus,
  RefreshCw,
  Search
} from 'lucide-react';
import { cn, safeFormatDate } from '../lib/utils';

interface TutorDashboardProps {
  onSelectStudent: (student: Student, tab?: 'perfil' | 'tutoria' | 'academico') => void;
  onAddStudent: () => void;
  onOpenAgenda: () => void;
  onOpenSettings?: (tab?: 'aparencia' | 'offline' | 'dados' | 'gestao') => void;
  refreshTrigger?: number;
}

export const TutorDashboard: React.FC<TutorDashboardProps> = ({
  onSelectStudent,
  onAddStudent,
  onOpenAgenda,
  onOpenSettings,
  refreshTrigger = 0
}) => {
  const {
    userEmail,
    currentUid,
    isGlobalCoordinator,
    hasGlobalReadAccess,
    coordinatorProfile,
    canEditStudent
  } = useAccess();
  const { isMobileLayout } = useDeviceMode();

  const isPureReadOnlyCoord = isGlobalCoordinator;

  const [scopeMode, setScopeMode] = useState<'my' | 'all'>(() =>
    isPureReadOnlyCoord ? 'all' : 'my'
  );

  useEffect(() => {
    if (isPureReadOnlyCoord) {
      setScopeMode('all');
    }
  }, [isPureReadOnlyCoord]);

  const [riskFilter, setRiskFilter] = useState<'all' | RiskLevel>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [loading, setLoading] = useState(true);
  const [students, setStudents] = useState<Student[]>([]);
  const [assessments, setAssessments] = useState<StudentRiskAssessment[]>([]);
  const [todaySchedules, setTodaySchedules] = useState<TutoringSchedule[]>([]);

  // Modais rápidos
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [whatsAppTarget, setWhatsAppTarget] = useState<StudentRiskAssessment | null>(null);

  const loadDashboardData = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    try {
      const studentsQuery = hasGlobalReadAccess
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
          : query(
              collection(db, 'students'),
              where('tutorId', '==', currentUid)
            );

      const schedulesQuery = hasGlobalReadAccess
        ? collection(db, 'schedules')
        : query(collection(db, 'schedules'), where('tutorId', '==', currentUid));

      const [studentsSnap, schedulesSnap] = await Promise.all([
        safeGetDocs(studentsQuery),
        safeGetDocs(schedulesQuery)
      ]);

      const fetchedStudents = studentsSnap.docs.map(
        (d) => ({ id: d.id, ...d.data() } as Student)
      );

      const activeStudents = fetchedStudents
        .filter((s) => {
          if (s.isArchived === true || s.isActive === false) return false;
          if (hasGlobalReadAccess && scopeMode === 'all') return true;
          return isStudentAssociatedWithUser(s, userEmail, currentUid);
        })
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));

      setStudents(activeStudents);

      const allSchedules = schedulesSnap.docs.map((d) => d.data() as TutoringSchedule);
      const activeIds = new Set(activeStudents.map((s) => s.id));
      const todayStr = new Date().toISOString().split('T')[0];

      const todayList = allSchedules
        .filter(
          (s) =>
            activeIds.has(s.studentId) &&
            s.date === todayStr &&
            s.status !== 'Cancelado'
        )
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      setTodaySchedules(todayList);

      // Agrupa agendas por aluno para evitar varredura repetida
      const schedulesByStudent = new Map<string, TutoringSchedule[]>();
      allSchedules.forEach((s) => {
        if (!activeIds.has(s.studentId)) return;
        const list = schedulesByStudent.get(s.studentId) || [];
        list.push(s);
        schedulesByStudent.set(s.studentId, list);
      });

      const computed: StudentRiskAssessment[] = [];
      const chunkSize = 6;

      for (let i = 0; i < activeStudents.length; i += chunkSize) {
        const chunk = activeStudents.slice(i, i + chunkSize);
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

      computed.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.student.name.localeCompare(b.student.name);
      });

      setAssessments(computed);
    } catch (err) {
      console.error('Erro ao carregar painel de tutoria:', err);
    } finally {
      setLoading(false);
    }
  }, [currentUid, hasGlobalReadAccess, scopeMode, userEmail]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData, refreshTrigger]);

  useEffect(() => {
    return onSyncCompleted(() => {
      loadDashboardData();
    });
  }, [loadDashboardData]);

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    assessments.forEach((a) => {
      if (a.student.class) set.add(a.student.class);
    });
    return Array.from(set).sort();
  }, [assessments]);

  const filteredAssessments = useMemo(() => {
    return assessments.filter((item) => {
      if (riskFilter !== 'all' && item.level !== riskFilter) return false;
      if (classFilter !== 'all' && item.student.class !== classFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const matchName = item.student.name.toLowerCase().includes(q);
        const matchClass = item.student.class.toLowerCase().includes(q);
        const matchReason = item.reasons.some((r) => r.label.toLowerCase().includes(q));
        if (!matchName && !matchClass && !matchReason) return false;
      }
      return true;
    });
  }, [assessments, riskFilter, classFilter, searchTerm]);

  const metrics = useMemo(() => {
    const criticalCount = assessments.filter((a) => a.level === 'critico').length;
    const attentionCount = assessments.filter((a) => a.level === 'atencao').length;
    const overdueAgreementsTotal = assessments.reduce(
      (sum, a) => sum + a.overdueAgreementsCount,
      0
    );
    return {
      totalStudents: assessments.length,
      todaySessions: todaySchedules.length,
      atRiskCount: criticalCount + attentionCount,
      criticalCount,
      attentionCount,
      overdueAgreementsTotal
    };
  }, [assessments, todaySchedules.length]);

  const editableStudents = useMemo(
    () => students.filter((s) => canEditStudent(s)),
    [students, canEditStudent]
  );

  return (
    <div
      className={cn(
        'w-full max-w-6xl mx-auto space-y-5',
        isMobileLayout ? 'p-3.5 pb-8' : 'p-4 sm:p-6 md:p-8 space-y-6 pb-24'
      )}
    >
      {/* Cabeçalho Enxuto do Painel */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
            {isPureReadOnlyCoord ? (
              <>
                <Eye size={13} />
                <span>
                  {coordinatorProfile?.role === 'vice_diretor'
                    ? 'Vice-Direção · Acesso Global (Somente Leitura)'
                    : 'Coordenação · Acesso Global (Somente Leitura)'}
                </span>
              </>
            ) : (
              <span>Visão Geral de Tutoria</span>
            )}
          </p>
          <h2
            className={cn(
              'font-bold text-slate-900 dark:text-slate-100 tracking-tight mt-0.5',
              isMobileLayout ? 'text-xl' : 'text-2xl'
            )}
          >
            Painel de Acompanhamento e Alertas
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isPureReadOnlyCoord
              ? 'Consulte indicadores de risco, frequência, notas e combinados de todos os tutorados da escola.'
              : 'Priorize atendimentos por risco de frequência, notas abaixo da média e combinados em atraso.'}
          </p>
        </div>

        <div className={cn('gap-2', isMobileLayout ? 'grid grid-cols-1 sm:grid-cols-2' : 'flex flex-wrap items-center')}>
          {hasGlobalReadAccess && (
            <div
              className={cn(
                'flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-1',
                isMobileLayout && 'sm:col-span-2'
              )}
            >
              <button
                type="button"
                onClick={() => setScopeMode('my')}
                className={cn(
                  'flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap min-h-[38px]',
                  scopeMode === 'my'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                Meus Tutorados
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('all')}
                className={cn(
                  'flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap min-h-[38px]',
                  scopeMode === 'all'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                )}
              >
                Todos da Escola
              </button>
            </div>
          )}

          {(!isPureReadOnlyCoord || editableStudents.length > 0) && (
            <button
              type="button"
              onClick={() => setShowAttendanceModal(true)}
              disabled={editableStudents.length === 0}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileCheck2 size={14} />
              <span>Frequência Semanal</span>
            </button>
          )}

          {!isPureReadOnlyCoord && (
            <button
              type="button"
              onClick={onAddStudent}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus size={14} />
              <span>Novo Estudante</span>
            </button>
          )}
        </div>
      </header>

      {/* Alertas de Reagendamento Pendente */}
      <PendingRescheduleAlerts onRescheduled={loadDashboardData} />

      {/* 4 Indicadores Principais (Tabular) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Tutorados Ativos</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {loading ? '—' : metrics.totalStudents}
          </p>
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
            {availableClasses.length} {availableClasses.length === 1 ? 'turma' : 'turmas'} vinculadas
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Atendimentos Hoje</p>
          <p className="mt-2 text-2xl font-bold text-blue-700 dark:text-blue-400 font-mono tabular-nums">
            {loading ? '—' : metrics.todaySessions}
          </p>
          <button
            type="button"
            onClick={onOpenAgenda}
            className="mt-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Abrir Agenda Completa
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Estudantes em Alerta</p>
          <p
            className={cn(
              'mt-2 text-2xl font-bold font-mono tabular-nums',
              metrics.criticalCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : metrics.attentionCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            )}
          >
            {loading ? '—' : metrics.atRiskCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.criticalCount} crítico(s) · {metrics.attentionCount} atenção
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Combinados em Atraso</p>
          <p
            className={cn(
              'mt-2 text-2xl font-bold font-mono tabular-nums',
              metrics.overdueAgreementsTotal > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-slate-100'
            )}
          >
            {loading ? '—' : metrics.overdueAgreementsTotal}
          </p>
          {!isPureReadOnlyCoord && onOpenSettings && (
            <button
              type="button"
              onClick={() => onOpenSettings('dados')}
              className="mt-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Importar Notas (.csv)
            </button>
          )}
        </div>
      </section>

      {/* Atendimentos de Hoje (se houver) */}
      {todaySchedules.length > 0 && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Clock size={16} className="text-blue-600 dark:text-blue-400" />
              <span>Atendimentos Agendados para Hoje</span>
            </h3>
            <button
              type="button"
              onClick={onOpenAgenda}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Gerenciar na Agenda
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {todaySchedules.map((sched) => {
              const matchedStudent = students.find((s) => s.id === sched.studentId);
              return (
                <div
                  key={sched.id}
                  onClick={() => matchedStudent && onSelectStudent(matchedStudent, 'tutoria')}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/50 p-3 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                      {sched.studentName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {sched.startTime}–{sched.endTime} · {sched.studentClass} · {sched.status}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                    Abrir
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Matriz de Alerta Precoce (EWS) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Matriz de Alerta Precoce e Acompanhamento
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Clique em um estudante para abrir diretamente a aba do indicador prioritário.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filtro de Risco */}
            <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'critico', label: 'Críticos' },
                  { id: 'atencao', label: 'Atenção' },
                  { id: 'regular', label: 'Regulares' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRiskFilter(tab.id)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    riskFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {availableClasses.length > 1 && (
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500"
              >
                <option value="all">Todas as Turmas</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filtrar aluno ou alerta..."
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-1.5 pl-8 pr-3 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-blue-500"
              />
            </div>

            <button
              type="button"
              onClick={loadDashboardData}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
              title="Atualizar indicadores"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center justify-between px-5 py-4 animate-pulse">
                <div className="space-y-2 w-1/2">
                  <div className="h-3.5 w-48 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-2.5 w-72 rounded bg-slate-100 dark:bg-slate-800" />
                </div>
                <div className="h-7 w-24 rounded-lg bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : assessments.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
              <GraduationCap size={24} />
            </div>
            <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {isPureReadOnlyCoord && scopeMode === 'my'
                ? 'Você não possui tutorados vinculados diretamente'
                : 'Nenhum estudante ativo encontrado'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isPureReadOnlyCoord
                ? 'Use a aba "Todos da Escola" no topo para acompanhar os tutorados cadastrados pelos professores.'
                : 'Cadastre um estudante manualmente ou importe sua lista de tutorados nas Configurações.'}
            </p>
            {!isPureReadOnlyCoord && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={onAddStudent}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                >
                  Cadastrar Primeiro Aluno
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => onOpenSettings('dados')}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Importar Planilha (.csv)
                  </button>
                )}
              </div>
            )}
          </div>
        ) : filteredAssessments.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhum estudante corresponde aos filtros selecionados.
          </div>
        ) : isMobileLayout ? (
          /* Mobile 1-Column Risk Cards */
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredAssessments.map((item) => {
              const primaryTab = item.reasons[0]?.targetTab || 'perfil';
              return (
                <div key={item.student.id} className="p-4 space-y-3 bg-white dark:bg-slate-900">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectStudent(item.student, primaryTab)}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        {item.student.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.student.class}
                        {item.student.tutorName ? ` · Tutor: ${item.student.tutorName}` : ''}
                      </p>
                    </button>

                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-xs font-bold shrink-0',
                        item.level === 'critico'
                          ? 'text-rose-700 dark:text-rose-400'
                          : item.level === 'atencao'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      )}
                    >
                      {item.level === 'critico' ? (
                        <>
                          <AlertTriangle size={14} />
                          Crítico
                        </>
                      ) : item.level === 'atencao' ? (
                        <>
                          <Clock size={14} />
                          Atenção
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={14} />
                          Regular
                        </>
                      )}
                    </span>
                  </div>

                  {item.reasons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {item.reasons.map((r) => (
                        <button
                          key={r.code}
                          type="button"
                          onClick={() => onSelectStudent(item.student, r.targetTab)}
                          className={cn(
                            'rounded-lg border px-2.5 py-1.5 text-xs font-semibold tabular-nums cursor-pointer min-h-[34px]',
                            r.severity === 'critico'
                              ? 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
                              : 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                          )}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 pt-1">
                    <span className="tabular-nums">
                      Freq. Geral:{' '}
                      <strong
                        className={
                          item.attendancePct < 80
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }
                      >
                        {item.attendancePct}%
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      {item.nextSchedule
                        ? `Próx.: ${safeFormatDate(item.nextSchedule.date, 'dd/MM')} · ${item.nextSchedule.startTime}`
                        : 'Sem sessão agendada'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {canEditStudent(item.student) && (
                      <button
                        type="button"
                        onClick={() => setWhatsAppTarget(item)}
                        className="min-h-[44px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer"
                      >
                        <MessageCircle size={15} />
                        <span>Enviar WhatsApp</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectStudent(item.student, primaryTab)}
                      className="min-h-[44px] w-full inline-flex items-center justify-center rounded-xl bg-slate-900 dark:bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors cursor-pointer"
                    >
                      {canEditStudent(item.student) ? 'Abrir Ficha' : 'Visualizar Ficha'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-5 py-3 font-bold">Estudante</th>
                  <th className="px-4 py-3 font-bold">Situação</th>
                  <th className="px-4 py-3 font-bold">Indicadores Prioritários</th>
                  <th className="px-4 py-3 font-bold text-right tabular-nums">Freq. Geral</th>
                  <th className="px-4 py-3 font-bold tabular-nums">Próxima Sessão</th>
                  <th className="px-5 py-3 font-bold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAssessments.map((item) => {
                  const primaryTab = item.reasons[0]?.targetTab || 'perfil';
                  return (
                    <tr key={item.student.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => onSelectStudent(item.student, primaryTab)}
                          className="text-left group cursor-pointer"
                        >
                          <p className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 transition-colors">
                            {item.student.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.student.class}
                            {item.student.tutorName ? ` · Tutor: ${item.student.tutorName}` : ''}
                          </p>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {item.level === 'critico' ? (
                          <span className="inline-flex items-center gap-1 font-bold text-rose-700 dark:text-rose-400">
                            <AlertTriangle size={13} />
                            Crítico
                          </span>
                        ) : item.level === 'atencao' ? (
                          <span className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-400">
                            <Clock size={13} />
                            Atenção
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 size={13} />
                            Regular
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {item.reasons.length === 0 ? (
                          <span className="text-slate-400 dark:text-slate-500">Sem pendências no momento</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700 dark:text-slate-300">
                            {item.reasons.map((r, idx) => (
                              <React.Fragment key={r.code}>
                                {idx > 0 && <span className="text-slate-300 dark:text-slate-600">·</span>}
                                <button
                                  type="button"
                                  onClick={() => onSelectStudent(item.student, r.targetTab)}
                                  className={cn(
                                    'font-semibold hover:underline cursor-pointer tabular-nums',
                                    r.severity === 'critico'
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                  )}
                                >
                                  {r.label}
                                </button>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </td>
                      <td
                        className={cn(
                          'px-4 py-3.5 text-right font-mono font-bold tabular-nums',
                          item.attendancePct < 80
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-800 dark:text-slate-200'
                        )}
                      >
                        {item.attendancePct}%
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {item.nextSchedule ? (
                          <span className="inline-flex items-center gap-1">
                            <Calendar size={12} className="text-blue-600 dark:text-blue-400" />
                            {safeFormatDate(item.nextSchedule.date, 'dd/MM')} · {item.nextSchedule.startTime}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">Não agendada</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canEditStudent(item.student) && (
                            <button
                              type="button"
                              onClick={() => setWhatsAppTarget(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer"
                              title="Enviar resumo ou alerta por WhatsApp"
                            >
                              <MessageCircle size={12} />
                              <span>WhatsApp</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectStudent(item.student, primaryTab)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            {canEditStudent(item.student) ? 'Ficha' : 'Visualizar'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modais operacionais do Painel */}
      {showAttendanceModal && editableStudents.length > 0 && (
        <UnifiedAttendanceModal
          isOpen={showAttendanceModal}
          onClose={() => {
            setShowAttendanceModal(false);
            loadDashboardData();
          }}
          students={editableStudents}
        />
      )}

      {whatsAppTarget && (
        <WhatsAppMessageModal
          isOpen={Boolean(whatsAppTarget)}
          onClose={() => setWhatsAppTarget(null)}
          student={whatsAppTarget.student}
          nextSchedule={whatsAppTarget.nextSchedule}
          attendancePct={whatsAppTarget.attendancePct}
          criticalSubjects={whatsAppTarget.criticalSubjects}
          agreements={whatsAppTarget.activeAgreements}
          defaultTemplate={whatsAppTarget.level === 'critico' ? 'alerta' : 'resumo'}
        />
      )}
    </div>
  );
};
