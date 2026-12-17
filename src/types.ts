export interface Student {
  id: string;
  name: string;
  class: string;
  studentEmail?: string;
  email?: string;
  tutorId: string;
  tutorName: string;
  tutorContact?: string;
  birthDate?: string;
  address?: string;
  phone?: string;
  isActive?: boolean;
  academicYear?: number;
  isArchived?: boolean;
  archivedAt?: string;
  archivedReason?: string;
  updatedAt: string;
  family?: {
    fatherName?: string;
    fatherPhone?: string;
    motherName?: string;
    motherPhone?: string;
    siblings?: string;
    otherRelatives?: string;
    history?: string;
    profile?: string;
  };
  visionOfFuture?: {
    dreams?: string[];
    lifeProject?: string[];
  };
  familyPassword?: string;
  familyAccessStatus?: 'pending' | 'approved' | 'rejected';
  parentEmails?: string[]; // List of parent emails for lookup/access
  approvedProfessors?: string[]; // List of professor emails approved to see this student
  passwordRecoveryRequested?: boolean;
  lastFamilyAccess?: string;
  createdBy?: string;
  photoUrl?: string; // URL da foto do aluno (opcional)
  attentionBorderColor?: 'none' | 'red' | 'yellow' | 'blue' | 'purple' | 'emerald'; // Borda colorida de ponto de atenção
}

export interface AccessLog {
  id?: string;
  timestamp: string;
  userAgent: string;
  type?: 'visit' | 'ciencia_familia';
  ackMessage?: string;
  scheduleId?: string;
  scheduleDate?: string;
}

export interface TutoringEvolution {
  preferences?: string[];
  virtues?: string[];
  skills?: string[];
  positivePoints?: string[];
  positiveActions?: string[];
  fragilities?: string[];
  attentionPoints?: string[];
  attentionActions?: string[];
  attentionDontDo?: string[];
  agreementsToDo?: string[]; // Changed to array to match "1- 2- 3-" pattern
  agreementsNotToDo?: string[]; // Changed to array
  schoolOccurrences?: string[];
  academicPriorities?: string[];
  academicAgreements?: string[];
  protagonismPriorities?: string[];
  protagonismAgreements?: string[];
  educatorsAgreements?: string[];
  updatedAt: string;
}

export interface AgreementLog {
  id: string;
  studentId?: string;
  date: string;
  category: 'Geral' | 'Acadêmico' | 'Protagonismo' | 'Educadores' | 'Atividade';
  content: string;
  type: 'registro' | 'ocorrencia' | 'fazer' | 'nao-fazer';
  linkedToDo?: string;
  linkedNotToDo?: string;
  deadline?: string;
  status?: 'Pendente' | 'Concluído' | 'Em Atraso' | 'Ativo' | 'Em andamento';
  createdAt?: string;
  // Email Notification Audit Fields
  emailNotified?: boolean; // E-mail Enviado: SIM (true) / NÃO (false)
  emailSentAt?: string; // Timestamp do envio
  emailRecipients?: string[]; // Destinatários que receberam a notificação
  emailDeliveryStatus?: 'enviado' | 'desativado' | 'sem_destinatario' | 'falha' | 'pendente_disparo';
  emailDeliveryMessage?: string;
}

export interface SubjectGrade {
  q1?: number;
  q2?: number;
  q3?: number;
  q4?: number;
  final?: number;
}

export interface AcademicAchievement {
  id: string;
  type: 'destaque' | 'certificacao' | 'olimpiada' | 'evolucao' | 'socioemocional' | 'outro';
  title: string;
  description: string;
  date: string;
}

export interface WeeklyAttendanceDay {
  dateStr: string;
  attended: boolean;
  isHoliday?: boolean;
  holidayName?: string;
}

export interface WeeklyAttendanceRecord {
  weekKey: string; // e.g. "2026-10-12"
  startDate: string;
  endDate: string;
  schoolDaysCount: number;
  attendedDaysCount: number;
  days: Record<string, WeeklyAttendanceDay>;
  notes?: string;
  recordedAt: string;
  recordedBy?: string;
}

export interface AcademicTracking {
  priorities?: string[];
  agreements?: string[];
  grades?: Record<string, SubjectGrade>;
  achievements?: AcademicAchievement[];
  attendance?: number;
  weeklyRecords?: Record<string, WeeklyAttendanceRecord>;
  lastWeeklyCheckIn?: string;
  updatedAt: string;
}

export interface TutoringSchedule {
  id: string;
  studentId: string;
  studentName: string;
  studentClass: string;
  date: string; // format YYYY-MM-DD
  startTime: string; // format HH:MM
  endTime: string; // format HH:MM
  type: 'Ordinário Mensal' | 'Retorno Urgente' | 'Alinhamento de Notas' | 'Outros';
  status: 'Agendado' | 'Realizado' | 'Cancelado' | 'Reagendado' | 'Falta Justificada' | 'Falta Injustificada' | 'Não Realizada por Imprevisto' | 'Pendente de Reagendamento';
  agenda: string; // Pauta / Objetivo Principal
  tutorId: string; // teacher who scheduled
  seriesId?: string;
  recurrenceRule?: 'none' | 'weekly' | 'biweekly' | 'monthly';
  updatedAt: string;
}

export type CoordinatorRole = 'vice_diretor' | 'coordenador';

export interface GlobalCoordinator {
  id: string;
  email: string;
  name: string;
  role: CoordinatorRole;
  addedBy: string;
  createdAt: string;
}

