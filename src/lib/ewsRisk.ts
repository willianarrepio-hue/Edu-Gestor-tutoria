import {
  Student,
  AcademicTracking,
  AgreementLog,
  TutoringSchedule,
  SubjectGrade
} from '../types';
import { calculateAttendanceMetrics } from './spSchoolCalendar';

export type RiskLevel = 'critico' | 'atencao' | 'regular';

export type RiskReasonCode =
  | 'attendance_overall'
  | 'attendance_weekly'
  | 'grades_critical'
  | 'grades_low'
  | 'agreements_overdue'
  | 'no_recent_session';

export interface RiskReason {
  code: RiskReasonCode;
  label: string;
  severity: 'critico' | 'atencao';
  targetTab: 'perfil' | 'tutoria' | 'academico';
}

export interface StudentRiskAssessment {
  student: Student;
  level: RiskLevel;
  score: number; // Used purely for internal priority sorting
  reasons: RiskReason[];
  attendancePct: number;
  weeklyAttendedDays: number;
  weeklySchoolDays: number;
  hasCurrentWeekRecord: boolean;
  criticalGradesCount: number;
  lowGradesCount: number;
  criticalSubjects: string[];
  overdueAgreementsCount: number;
  pendingAgreementsCount: number;
  nextSchedule: TutoringSchedule | null;
  lastRealizedDate: string | null;
  daysSinceLastRealized: number | null;
  activeAgreements: AgreementLog[];
}

export function evaluateStudentRisk(params: {
  student: Student;
  academic?: AcademicTracking | null;
  agreements?: AgreementLog[];
  schedules?: TutoringSchedule[];
  todayStr?: string;
}): StudentRiskAssessment {
  const { student, academic, agreements = [], schedules = [] } = params;
  const todayStr = params.todayStr || new Date().toISOString().split('T')[0];

  const attendanceMetrics = calculateAttendanceMetrics(
    academic?.weeklyRecords || {},
    academic?.attendance
  );

  // Notas
  const gradesMap = academic?.grades || {};
  const criticalSubjects: string[] = [];
  let criticalGradesCount = 0;
  let lowGradesCount = 0;

  (Object.entries(gradesMap) as [string, SubjectGrade][]).forEach(([subject, g]) => {
    const quarters = [g.q1, g.q2, g.q3, g.q4].filter((v): v is number => typeof v === 'number' && !isNaN(v));
    const hasUnderFive =
      (typeof g.final === 'number' && g.final < 5) || quarters.some((q) => q < 5);
    const hasUnderSix =
      (typeof g.final === 'number' && g.final < 6) || quarters.some((q) => q < 6);

    if (hasUnderFive) {
      criticalGradesCount++;
      criticalSubjects.push(subject);
    } else if (hasUnderSix) {
      lowGradesCount++;
    }
  });

  // Combinados em atraso / pendentes
  let overdueAgreementsCount = 0;
  let pendingAgreementsCount = 0;
  agreements.forEach((ag) => {
    const isOverdueByStatus = ag.status === 'Em Atraso';
    const isOverdueByDeadline =
      Boolean(ag.deadline) &&
      ag.deadline! < todayStr &&
      ag.status !== 'Concluído';

    if (isOverdueByStatus || isOverdueByDeadline) {
      overdueAgreementsCount++;
    } else if (ag.status === 'Pendente' || ag.status === 'Ativo' || ag.status === 'Em andamento') {
      pendingAgreementsCount++;
    }
  });

  // Agenda
  const studentSchedules = [...schedules].sort((a, b) => {
    const dComp = a.date.localeCompare(b.date);
    return dComp !== 0 ? dComp : a.startTime.localeCompare(b.startTime);
  });

  const nextSchedule =
    studentSchedules.find(
      (s) => (s.status === 'Agendado' || s.status === 'Reagendado') && s.date >= todayStr
    ) || null;

  const realizedList = studentSchedules
    .filter((s) => s.status === 'Realizado')
    .sort((a, b) => b.date.localeCompare(a.date));

  const lastRealizedDate = realizedList[0]?.date || null;
  let daysSinceLastRealized: number | null = null;
  if (lastRealizedDate) {
    const lastMs = new Date(`${lastRealizedDate}T12:00:00`).getTime();
    const todayMs = new Date(`${todayStr}T12:00:00`).getTime();
    daysSinceLastRealized = Math.max(0, Math.round((todayMs - lastMs) / (1000 * 60 * 60 * 24)));
  }

  // Regras de Risco
  const reasons: RiskReason[] = [];
  let score = 0;

  if (attendanceMetrics.isOverallCritical) {
    reasons.push({
      code: 'attendance_overall',
      label: `Freq. ${attendanceMetrics.cumulativePercentage}%`,
      severity: 'critico',
      targetTab: 'academico'
    });
    score += 40;
  }

  if (attendanceMetrics.isWeeklyCritical) {
    reasons.push({
      code: 'attendance_weekly',
      label: `${attendanceMetrics.currentWeekAttendedDays}d na semana`,
      severity: 'atencao',
      targetTab: 'academico'
    });
    score += 20;
  }

  if (criticalGradesCount > 0) {
    reasons.push({
      code: 'grades_critical',
      label: `${criticalGradesCount} ${criticalGradesCount === 1 ? 'nota' : 'notas'} < 5,0`,
      severity: 'critico',
      targetTab: 'academico'
    });
    score += 35 + criticalGradesCount * 5;
  } else if (lowGradesCount > 0) {
    reasons.push({
      code: 'grades_low',
      label: `${lowGradesCount} ${lowGradesCount === 1 ? 'disciplina' : 'disciplinas'} < 6,0`,
      severity: 'atencao',
      targetTab: 'academico'
    });
    score += 15 + lowGradesCount * 3;
  }

  if (overdueAgreementsCount > 0) {
    reasons.push({
      code: 'agreements_overdue',
      label: `${overdueAgreementsCount} ${overdueAgreementsCount === 1 ? 'combinado em atraso' : 'combinados em atraso'}`,
      severity: 'critico',
      targetTab: 'tutoria'
    });
    score += 30 + overdueAgreementsCount * 4;
  }

  if (!nextSchedule && (daysSinceLastRealized === null || daysSinceLastRealized > 30)) {
    reasons.push({
      code: 'no_recent_session',
      label:
        daysSinceLastRealized === null
          ? 'Sem sessão registrada'
          : `${daysSinceLastRealized}d sem atendimento`,
      severity: 'atencao',
      targetTab: 'perfil'
    });
    score += 12;
  }

  const hasCriticalReason = reasons.some((r) => r.severity === 'critico');
  const level: RiskLevel = hasCriticalReason
    ? 'critico'
    : reasons.length > 0
    ? 'atencao'
    : 'regular';

  return {
    student,
    level,
    score,
    reasons,
    attendancePct: attendanceMetrics.cumulativePercentage,
    weeklyAttendedDays: attendanceMetrics.currentWeekAttendedDays,
    weeklySchoolDays: attendanceMetrics.currentWeekSchoolDays,
    hasCurrentWeekRecord: attendanceMetrics.hasCurrentWeekRecord,
    criticalGradesCount,
    lowGradesCount,
    criticalSubjects,
    overdueAgreementsCount,
    pendingAgreementsCount,
    nextSchedule,
    lastRealizedDate,
    daysSinceLastRealized,
    activeAgreements: agreements
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRiskSummaryCsv(assessments: StudentRiskAssessment[], filenamePrefix = 'panorama_tutoria') {
  const headers = [
    'Estudante',
    'Turma',
    'Tutor Responsável',
    'Nível de Risco',
    'Frequência Geral (%)',
    'Presença Semana Atual',
    'Notas Críticas (<5,0)',
    'Disciplinas Críticas',
    'Combinados em Atraso',
    'Próximo Atendimento',
    'Motivos de Alerta'
  ];

  const rows = assessments.map((item) => [
    item.student.name,
    item.student.class,
    item.student.tutorName || '',
    item.level === 'critico' ? 'Crítico' : item.level === 'atencao' ? 'Atenção' : 'Regular',
    `${item.attendancePct}%`,
    item.hasCurrentWeekRecord
      ? `${item.weeklyAttendedDays}/${item.weeklySchoolDays} dias`
      : 'Não lançado',
    item.criticalGradesCount,
    item.criticalSubjects.join(', '),
    item.overdueAgreementsCount,
    item.nextSchedule ? `${item.nextSchedule.date} ${item.nextSchedule.startTime}` : 'Sem agendamento',
    item.reasons.map((r) => r.label).join(' | ') || 'Sem pendências'
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(';'))
      .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const dateTag = new Date().toISOString().split('T')[0];
  link.href = url;
  link.download = `${filenamePrefix}_${dateTag}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
