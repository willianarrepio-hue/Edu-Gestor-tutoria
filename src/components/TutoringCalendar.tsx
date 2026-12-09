import React, { useState, useEffect, useMemo } from 'react';
import { 
  collection, 
  query, 
  where, 
  doc, 
  or
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { useAccess } from '../contexts/AccessContext';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import { safeGetDocs, safeSetDoc, safeDeleteDoc, onSyncCompleted } from '../lib/offlineSync';
import { Student, TutoringSchedule } from '../types';
import { PendingRescheduleAlerts } from './PendingRescheduleAlerts';
import { 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Clock, 
  User, 
  Check, 
  X, 
  Trash2, 
  Edit2, 
  ExternalLink,
  BookOpen,
  Filter,
  AlertCircle,
  Zap,
  Ban,
  RefreshCw,
  ShieldAlert,
  Info,
  Sparkles,
  Download,
  MessageCircle,
  ClipboardCheck,
  Repeat
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn, safeFormatDate } from '../lib/utils';
import { format, addMonths, subMonths, startOfMonth, endOfMonth, eachDayOfInterval, getDay, isSameDay, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { 
  fetchSPCalendarHolidays, 
  populateSPCalendarHolidays,
  isDateUnavailableForTutoring, 
  getMonthHolidaysSP, 
  getYearHolidaysSummary,
  getNextAvailableTutoringDate,
  findTimeConflictsForSlot,
  findNextFreeRescheduleSlot,
  generateRecurringScheduleDates,
  RecurrenceFrequency,
  CalendarHoliday, 
  DateAvailability 
} from '../lib/spSchoolCalendarApi';
import { downloadScheduleIcs } from '../lib/whatsappAndIcs';
import { WhatsAppMessageModal } from './WhatsAppMessageModal';

interface TutoringCalendarProps {
  onSelectStudent: (student: Student) => void;
  onOpenCheckIns?: () => void;
  refreshTrigger?: number;
}

export const TutoringCalendar: React.FC<TutoringCalendarProps> = ({
  onSelectStudent,
  onOpenCheckIns,
  refreshTrigger = 0
}) => {
  const { userEmail, currentUid: currentUserId, isGlobalCoordinator, hasGlobalReadAccess } = useAccess();
  const { isMobileLayout } = useDeviceMode();
  const isCalendarReadOnly = isGlobalCoordinator;

  // App State
  const [students, setStudents] = useState<Student[]>([]);
  const [schedules, setSchedules] = useState<TutoringSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Calendar State
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month');

  // Filter State
  const [filterStudent, setFilterStudent] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');

  // Form Modal State
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<TutoringSchedule | null>(null);

  // Form Fields State
  const [studentId, setStudentId] = useState('');
  const [dateStr, setDateStr] = useState(() => getNextAvailableTutoringDate(new Date()));
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('09:30');
  const [type, setType] = useState<TutoringSchedule['type']>('Ordinário Mensal');
  const [status, setStatus] = useState<TutoringSchedule['status']>('Agendado');
  const [agenda, setAgenda] = useState('');
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceFrequency>('none');
  const [recurrenceCount, setRecurrenceCount] = useState<number>(4);

  // Selected Schedule Detail Modal State
  const [selectedSchedule, setSelectedSchedule] = useState<TutoringSchedule | null>(null);
  const [whatsAppScheduleTarget, setWhatsAppScheduleTarget] = useState<TutoringSchedule | null>(null);

  // Feedback State
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error', text: string } | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Batch Scheduling State
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [batchProposal, setBatchProposal] = useState<TutoringSchedule[]>([]);
  const [batchStartHour, setBatchStartHour] = useState('09:00');
  const [batchDuration, setBatchDuration] = useState(30); // in minutes
  const [batchSessionsPerDay, setBatchSessionsPerDay] = useState(4);
  const [batchProgress, setBatchProgress] = useState(0);
  const [isWritingBatch, setIsWritingBatch] = useState(false);

  // Calendário Escolar SP State (Feriados Nacionais e Estaduais via API)
  const [spHolidays, setSpHolidays] = useState<Record<string, CalendarHoliday>>({});
  const [isLoadingHolidays, setIsLoadingHolidays] = useState<boolean>(false);
  const [lastApiSyncTime, setLastApiSyncTime] = useState<string>('');
  const [showHolidaysModal, setShowHolidaysModal] = useState<boolean>(false);

  // Preenchimento automático de feriados nacionais e estaduais no calendário de tutoria
  const loadHolidays = async (year: number, forceRefresh: boolean = false) => {
    setIsLoadingHolidays(true);
    try {
      if (forceRefresh && typeof window !== 'undefined') {
        window.localStorage.removeItem(`sp_school_calendar_holidays_${year}`);
        window.localStorage.removeItem(`sp_school_calendar_holidays_${year + 1}`);
      }
      const [holidays, nextYearHolidays] = await Promise.all([
        populateSPCalendarHolidays(year),
        populateSPCalendarHolidays(year + 1)
      ]);
      setSpHolidays({ ...holidays, ...nextYearHolidays });
      setLastApiSyncTime(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {
      console.error("Erro ao sincronizar feriados SP via API:", e);
    } finally {
      setIsLoadingHolidays(false);
    }
  };

  useEffect(() => {
    loadHolidays(currentDate.getFullYear());
  }, [currentDate.getFullYear()]);

  // Fetch Data on Mount & Refresh after Offline Sync
  useEffect(() => {
    fetchData();
  }, [userEmail, currentUserId, hasGlobalReadAccess]);

  useEffect(() => {
    return onSyncCompleted(() => {
      fetchData();
    });
  }, [userEmail, currentUserId, hasGlobalReadAccess]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      fetchData();
    }
  }, [refreshTrigger]);

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Fetch Students
      let studentsSnapshot;
      if (hasGlobalReadAccess) {
        studentsSnapshot = await safeGetDocs(collection(db, 'students'));
      } else if (userEmail && currentUserId) {
        const q = query(
          collection(db, 'students'),
          or(
            where('tutorId', '==', currentUserId),
            where('createdBy', '==', userEmail),
            where('tutorContact', '==', userEmail),
            where('approvedProfessors', 'array-contains', userEmail)
          )
        );
        studentsSnapshot = await safeGetDocs(q);
      } else if (currentUserId) {
        studentsSnapshot = await safeGetDocs(
          query(collection(db, 'students'), where('tutorId', '==', currentUserId))
        );
      } else {
        studentsSnapshot = { docs: [] } as any;
      }
      const fetchedStudents = studentsSnapshot.docs.map((doc: any) => ({ 
        id: doc.id, 
        ...doc.data() 
      } as Student));

      // Filter visible students of this tutor (or all if Global Coordinator)
      const myStudents = hasGlobalReadAccess
        ? fetchedStudents
        : fetchedStudents.filter(student => {
            const isTutor = student.tutorContact?.trim().toLowerCase() === userEmail || 
                            student.tutorId === currentUserId;
            const isCreator = student.createdBy?.trim().toLowerCase() === userEmail;
            const isApproved = student.approvedProfessors?.some(
              email => email.trim().toLowerCase() === userEmail
            ) || false;

            return isTutor || isCreator || isApproved;
          });
      setStudents(myStudents);

      // 2. Fetch Schedules
      const visibleStudentIds = myStudents.map(s => s.id);
      const schedulesSnapshot = hasGlobalReadAccess
        ? await safeGetDocs(collection(db, 'schedules'))
        : currentUserId
          ? await safeGetDocs(query(collection(db, 'schedules'), where('tutorId', '==', currentUserId)))
          : ({ docs: [] } as any);
      const fetchedSchedules = schedulesSnapshot.docs.map((doc: any) => ({ 
        id: doc.id, 
        ...doc.data() 
      } as TutoringSchedule));

      // Filter schedules: all for Global Coordinator, or tutor's visible students / own tutorId
      const mySchedules = hasGlobalReadAccess
        ? fetchedSchedules
        : fetchedSchedules.filter(sched => 
            visibleStudentIds.includes(sched.studentId) || sched.tutorId === currentUserId
          );

      setSchedules(mySchedules.sort((a, b) => {
        const dateCompare = a.date.localeCompare(b.date);
        if (dateCompare !== 0) return dateCompare;
        return a.startTime.localeCompare(b.startTime);
      }));
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Erro ao carregar dados do Firebase.');
    } finally {
      setLoading(false);
    }
  };

  // --- Batch Scheduling Operations ---

  const generateBatchProposal = () => {
    if (students.length === 0) {
      showFeedback('error', 'Nenhum estudante disponível para agendamento.');
      return;
    }

    const start = startOfMonth(currentDate);
    const end = endOfMonth(currentDate);
    const days = eachDayOfInterval({ start, end });
    const weekDays = days.filter(d => {
      const dayOfWeek = getDay(d);
      if (dayOfWeek < 1 || dayOfWeek > 5) return false; // Apenas segunda a sexta
      const dateString = format(d, 'yyyy-MM-dd');
      const availability = isDateUnavailableForTutoring(dateString, spHolidays);
      return !availability.unavailable; // Ignora feriados nacionais e estaduais de SP
    });

    if (weekDays.length === 0) {
      showFeedback('error', 'Nenhum dia letivo disponível neste mês (dias bloqueados por feriados ou recessos do Calendário SP).');
      return;
    }

    const proposal: TutoringSchedule[] = [];
    let dayIndex = 0;
    let slotIndex = 0;

    const [startH, startM] = batchStartHour.split(':').map(Number);

    students.forEach((student, index) => {
      if (dayIndex >= weekDays.length) {
        dayIndex = 0;
      }

      const targetDay = weekDays[dayIndex];
      const dateString = format(targetDay, 'yyyy-MM-dd');

      const totalMinutesOffset = slotIndex * batchDuration;
      const slotStartMinutes = startH * 60 + startM + totalMinutesOffset;
      const slotEndMinutes = slotStartMinutes + batchDuration;

      const sh = Math.floor(slotStartMinutes / 60);
      const sm = slotStartMinutes % 60;
      const eh = Math.floor(slotEndMinutes / 60);
      const em = slotEndMinutes % 60;

      const pad = (num: number) => String(num).padStart(2, '0');
      const startTimeStr = `${pad(sh)}:${pad(sm)}`;
      const endTimeStr = `${pad(eh)}:${pad(em)}`;

      proposal.push({
        id: `schedule-batch-${student.id}-${Date.now()}-${index}`,
        studentId: student.id,
        studentName: student.name,
        studentClass: student.class,
        date: dateString,
        startTime: startTimeStr,
        endTime: endTimeStr,
        type: 'Ordinário Mensal',
        status: 'Agendado',
        agenda: 'Sessão de Tutoria Mensal Planejada em Lote',
        tutorId: currentUserId,
        updatedAt: new Date().toISOString()
      });

      slotIndex++;
      if (slotIndex >= batchSessionsPerDay) {
        slotIndex = 0;
        dayIndex++;
      }
    });

    setBatchProposal(proposal);
    showFeedback('success', `Proposta com ${proposal.length} agendamentos gerada! Por favor, revise-os abaixo.`);
  };

  const handleEditProposedItem = (index: number, field: 'date' | 'startTime' | 'endTime', value: string) => {
    setBatchProposal(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const handleRemoveProposedItem = (index: number) => {
    setBatchProposal(prev => prev.filter((_, i) => i !== index));
    showFeedback('success', 'Agendamento removido da proposta.');
  };

  const handleSaveBatch = async () => {
    if (batchProposal.length === 0) return;
    setIsWritingBatch(true);
    setBatchProgress(0);

    try {
      let count = 0;
      for (const sched of batchProposal) {
        await safeSetDoc(doc(db, 'schedules', sched.id), sched, undefined, `Agendamento (${sched.studentName})`);
        count++;
        setBatchProgress(Math.round((count / batchProposal.length) * 100));
      }
      
      showFeedback(
        'success',
        navigator.onLine
          ? `${batchProposal.length} agendamentos gravados com sucesso!`
          : `${batchProposal.length} agendamentos salvos localmente (off-line) e serão sincronizados ao conectar!`
      );
      setBatchProposal([]);
      setIsBatchOpen(false);
      fetchData();
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Erro ao salvar agendamentos em lote.');
    } finally {
      setIsWritingBatch(false);
      setBatchProgress(0);
    }
  };

  const handleClearMonthSchedules = async () => {
    const activeMonthStr = format(currentDate, 'yyyy-MM');
    const monthSchedules = schedules.filter(s => s.date.startsWith(activeMonthStr));
    
    if (monthSchedules.length === 0) {
      showFeedback('error', 'Não há agendamentos salvos neste mês.');
      return;
    }

    if (!window.confirm(`Deseja realmente EXCLUIR todos os ${monthSchedules.length} agendamentos de ${format(currentDate, 'MMMM yyyy', { locale: ptBR })}? Esta ação removerá definitivamente os compromissos.`)) {
      return;
    }

    setLoading(true);
    try {
      let deletedCount = 0;
      for (const s of monthSchedules) {
        await safeDeleteDoc(doc(db, 'schedules', s.id), `Exclusão agendamento (${s.studentName})`);
        deletedCount++;
      }
      showFeedback('success', `${deletedCount} agendamentos foram removidos com sucesso.`);
      fetchData();
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Erro ao limpar agendamentos.');
    } finally {
      setLoading(false);
    }
  };

  // Pre-fill fields for a new schedule
  const handleOpenNewSchedule = (day?: Date) => {
    let targetDateStr: string;
    let suggestedStart = '09:00';
    let suggestedEnd = '09:30';

    if (day) {
      targetDateStr = format(day, 'yyyy-MM-dd');
      const avail = isDateUnavailableForTutoring(targetDateStr, spHolidays);
      if (avail.unavailable) {
        showFeedback('error', `A data ${format(day, 'dd/MM/yyyy')} é ${avail.reason} e está indisponível para agendamento.`);
        return;
      }
      const slot = findNextFreeRescheduleSlot({
        schedules,
        startFromDate: targetDateStr,
        preferredStartTime: '09:00',
        preferredEndTime: '09:30',
        holidaysMap: spHolidays
      });
      targetDateStr = slot.date;
      suggestedStart = slot.startTime;
      suggestedEnd = slot.endTime;
    } else {
      const slot = findNextFreeRescheduleSlot({
        schedules,
        startFromDate: getNextAvailableTutoringDate(new Date(), spHolidays),
        preferredStartTime: '09:00',
        preferredEndTime: '09:30',
        holidaysMap: spHolidays
      });
      targetDateStr = slot.date;
      suggestedStart = slot.startTime;
      suggestedEnd = slot.endTime;
    }

    setEditingSchedule(null);
    setStudentId(students[0]?.id || '');
    setDateStr(targetDateStr);
    setStartTime(suggestedStart);
    setEndTime(suggestedEnd);
    setType('Ordinário Mensal');
    setStatus('Agendado');
    setAgenda('');
    setRecurrenceRule('none');
    setRecurrenceCount(4);
    setShowFormModal(true);
  };

  // Pre-fill fields for editing
  const handleOpenEditSchedule = (sched: TutoringSchedule) => {
    setEditingSchedule(sched);
    setStudentId(sched.studentId);
    setDateStr(sched.date);
    setStartTime(sched.startTime);
    setEndTime(sched.endTime);
    setType(sched.type);
    setStatus(sched.status);
    setAgenda(sched.agenda);
    setRecurrenceRule('none');
    setRecurrenceCount(4);
    setSelectedSchedule(null);
    setShowFormModal(true);
  };

  // Pre-fill fields for rescheduling directly onto a free school day/time
  const handleOpenRescheduleModal = (sched: TutoringSchedule) => {
    const slot = findNextFreeRescheduleSlot({
      schedules,
      excludeScheduleId: sched.id,
      preferredStartTime: sched.startTime || '09:00',
      preferredEndTime: sched.endTime || '09:30',
      holidaysMap: spHolidays
    });
    setEditingSchedule(sched);
    setStudentId(sched.studentId);
    setDateStr(slot.date);
    setStartTime(slot.startTime);
    setEndTime(slot.endTime);
    setType(sched.type);
    setStatus('Reagendado');
    setAgenda(sched.agenda);
    setRecurrenceRule('none');
    setRecurrenceCount(4);
    setSelectedSchedule(null);
    setShowFormModal(true);
  };

  // Save Schedule Form
  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) {
      showFeedback('error', 'Por favor, selecione um estudante.');
      return;
    }
    if (!dateStr) {
      showFeedback('error', 'Por favor, escolha uma data.');
      return;
    }

    // Validação de Feriados Nacionais e Estaduais (Calendário Escolar SP via API)
    const availability = isDateUnavailableForTutoring(dateStr, spHolidays);
    if (availability.unavailable) {
      showFeedback('error', `Data indisponível: ${availability.reason}. O Calendário Escolar SP bloqueia agendamentos em dias não letivos.`);
      return;
    }

    const selectedStudent = students.find(s => s.id === studentId);
    if (!selectedStudent) {
      showFeedback('error', 'Estudante não encontrado.');
      return;
    }

    setSubmitting(true);

    try {
      if (!editingSchedule && recurrenceRule !== 'none') {
        const occurrences = generateRecurringScheduleDates({
          startDate: dateStr,
          startTime,
          endTime,
          frequency: recurrenceRule,
          occurrencesCount: recurrenceCount,
          existingSchedules: schedules,
          holidaysMap: spHolidays
        });

        const seriesId = `series-${Date.now()}`;
        let anyQueuedOffline = false;
        const baseTs = Date.now();

        for (const slot of occurrences) {
          const itemId = `schedule-${baseTs}-${slot.occurrenceIndex}`;
          const itemPayload: TutoringSchedule = {
            id: itemId,
            studentId,
            studentName: selectedStudent.name,
            studentClass: selectedStudent.class,
            date: slot.date,
            startTime: slot.startTime,
            endTime: slot.endTime,
            type,
            status,
            agenda: agenda.trim(),
            tutorId: currentUserId,
            seriesId,
            recurrenceRule,
            updatedAt: new Date().toISOString()
          };
          const res = await safeSetDoc(
            doc(db, 'schedules', itemId),
            itemPayload,
            undefined,
            `Agenda recorrente (${selectedStudent.name})`
          );
          if (res.queuedOffline) anyQueuedOffline = true;
        }

        showFeedback(
          'success',
          anyQueuedOffline
            ? `Série de ${occurrences.length} atendimentos salva localmente (off-line) — sincronizará ao conectar!`
            : `Série de ${occurrences.length} atendimentos agendada com sucesso!`
        );
        setShowFormModal(false);
        fetchData();
        return;
      }

      const schedId = editingSchedule?.id || `schedule-${Date.now()}`;

      const payload: TutoringSchedule = {
        id: schedId,
        studentId,
        studentName: selectedStudent.name,
        studentClass: selectedStudent.class,
        date: dateStr,
        startTime,
        endTime,
        type,
        status,
        agenda: agenda.trim(),
        tutorId: editingSchedule?.tutorId || currentUserId,
        ...(editingSchedule?.seriesId ? { seriesId: editingSchedule.seriesId } : {}),
        ...(editingSchedule?.recurrenceRule ? { recurrenceRule: editingSchedule.recurrenceRule } : {}),
        updatedAt: new Date().toISOString()
      };

      const res = await safeSetDoc(
        doc(db, 'schedules', schedId),
        payload,
        undefined,
        `Agenda (${selectedStudent.name})`
      );
      showFeedback(
        'success',
        res.queuedOffline
          ? 'Atendimento salvo localmente (off-line) — sincronizará ao retornar a conexão!'
          : editingSchedule
          ? 'Atendimento atualizado com sucesso!'
          : 'Atendimento agendado com sucesso!'
      );
      setShowFormModal(false);
      fetchData();
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Erro ao salvar o agendamento.');
    } finally {
      setSubmitting(false);
    }
  };

  // Delete Schedule (single or future occurrences in series)
  const handleDeleteSchedule = async (id: string, deleteFutureSeries = false) => {
    try {
      setLoading(true);
      const target = schedules.find((s) => s.id === id);
      if (deleteFutureSeries && target?.seriesId) {
        const toDelete = schedules.filter(
          (s) => s.seriesId === target.seriesId && s.date >= target.date
        );
        for (const item of toDelete) {
          await safeDeleteDoc(
            doc(db, 'schedules', item.id),
            `Exclusão de série (${item.studentName})`
          );
        }
        showFeedback('success', `${toDelete.length} atendimentos futuros da série removidos.`);
      } else {
        await safeDeleteDoc(doc(db, 'schedules', id), 'Exclusão de agendamento');
        showFeedback('success', 'Agendamento removido com sucesso.');
      }
      setSelectedSchedule(null);
      setDeleteConfirmId(null);
      fetchData();
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Erro ao excluir agendamento.');
    } finally {
      setLoading(false);
    }
  };

  // Direct Action: Go to Student evolution
  const handleGoToEvolution = (studentId: string) => {
    const student = students.find(s => s.id === studentId);
    if (student) {
      onSelectStudent(student);
    } else {
      showFeedback('error', 'Não foi possível acessar o prontuário deste aluno.');
    }
  };

  // Filtered list of schedules
  const filteredSchedules = useMemo(() => {
    return schedules.filter(s => {
      const matchStudent = filterStudent === 'all' || s.studentId === filterStudent;
      const matchStatus = filterStatus === 'all' || s.status === filterStatus;
      return matchStudent && matchStatus;
    });
  }, [schedules, filterStudent, filterStatus]);

  // Calendar Math and Grids
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  
  // Calculate padding days for the grid (so that segments line up with Seg, Ter, etc)
  const startDayOfWeek = getDay(monthStart); // 0 = Sun, 1 = Mon...
  // Adjusted for Brazilian order or standard start of interval
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
  
  const handlePrevMonth = () => setCurrentDate(subMonths(currentDate, 1));
  const handleNextMonth = () => setCurrentDate(addMonths(currentDate, 1));

  // Determine color coding class for a status
  const getStatusColorClass = (status: TutoringSchedule['status']) => {
    switch (status) {
      case 'Realizado':
        return 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-950/80';
      case 'Agendado':
        return 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-950/80';
      case 'Cancelado':
        return 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 line-through';
      case 'Reagendado':
        return 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/80';
      case 'Falta Justificada':
        return 'bg-amber-50/50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/80 text-amber-700 dark:text-amber-300 hover:bg-amber-100/50 dark:hover:bg-amber-950/60';
      case 'Falta Injustificada':
        return 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/80';
      case 'Não Realizada por Imprevisto':
        return 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800';
      case 'Pendente de Reagendamento':
        return 'bg-yellow-50 dark:bg-yellow-950/50 border-yellow-300 dark:border-yellow-700 text-yellow-800 dark:text-yellow-200 animate-pulse';
      default:
        return 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200';
    }
  };

  const getStatusBadge = (status: TutoringSchedule['status']) => {
    switch (status) {
      case 'Realizado':
        return <span className="bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 text-[9px] font-black uppercase px-2 py-0.5 rounded">Realizado</span>;
      case 'Agendado':
        return <span className="bg-blue-100 dark:bg-blue-950/80 text-blue-800 dark:text-blue-300 text-[9px] font-black uppercase px-2 py-0.5 rounded">Agendado</span>;
      case 'Cancelado':
        return <span className="bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[9px] font-black uppercase px-2 py-0.5 rounded">Cancelado</span>;
      case 'Reagendado':
        return <span className="bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[9px] font-black uppercase px-2 py-0.5 rounded">Reagendado</span>;
      case 'Falta Justificada':
        return <span className="bg-amber-100/75 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[9px] font-black uppercase px-2 py-0.5 rounded">Falta Justificada</span>;
      case 'Falta Injustificada':
        return <span className="bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 text-[9px] font-black uppercase px-2 py-0.5 rounded">Falta Injustificada</span>;
      case 'Não Realizada por Imprevisto':
        return <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-black uppercase px-2 py-0.5 rounded">Não Realizada</span>;
      case 'Pendente de Reagendamento':
        return <span className="bg-yellow-100 dark:bg-yellow-950/80 text-yellow-800 dark:text-yellow-300 text-[9px] font-black uppercase px-2 py-0.5 rounded">Pendente Reagendar</span>;
    }
  };

  // Days list for Month Grid
  const gridCells = useMemo(() => {
    const cells: (Date | null)[] = [];
    // Previous month padding
    for (let i = 0; i < startDayOfWeek; i++) {
      cells.push(null);
    }
    // Current month days
    daysInMonth.forEach(day => {
      cells.push(day);
    });
    return cells;
  }, [startDayOfWeek, daysInMonth]);

  // Feriados do mês selecionado
  const monthHolidays = useMemo(() => {
    return getMonthHolidaysSP(currentDate.getFullYear(), currentDate.getMonth(), spHolidays);
  }, [currentDate, spHolidays]);

  // Checagem de disponibilidade da data selecionada no formulário
  const selectedDateAvailability = useMemo(() => {
    if (!dateStr) return { unavailable: false };
    return isDateUnavailableForTutoring(dateStr, spHolidays);
  }, [dateStr, spHolidays]);

  const selectedDateConflicts = useMemo(() => {
    if (!dateStr || !startTime || !endTime) return [];
    return findTimeConflictsForSlot(
      schedules,
      dateStr,
      startTime,
      endTime,
      editingSchedule?.id
    );
  }, [schedules, dateStr, startTime, endTime, editingSchedule]);

  const selectedDateActiveSchedules = useMemo(() => {
    if (!dateStr) return [];
    return schedules
      .filter(
        s =>
          s.id !== editingSchedule?.id &&
          s.date === dateStr &&
          (s.status === 'Agendado' || s.status === 'Reagendado')
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [schedules, dateStr, editingSchedule]);

  const recurringPreview = useMemo(() => {
    if (editingSchedule || recurrenceRule === 'none' || !dateStr || !startTime || !endTime) return [];
    return generateRecurringScheduleDates({
      startDate: dateStr,
      startTime,
      endTime,
      frequency: recurrenceRule,
      occurrencesCount: recurrenceCount,
      existingSchedules: schedules,
      holidaysMap: spHolidays
    });
  }, [editingSchedule, recurrenceRule, recurrenceCount, dateStr, startTime, endTime, schedules, spHolidays]);

  const pendingCheckInCount = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const nowTime = new Date().toTimeString().slice(0, 5);
    return schedules.filter((s) => {
      const isSched = s.status === 'Agendado' || s.status === 'Reagendado';
      return isSched && (s.date < todayStr || (s.date === todayStr && nowTime >= s.startTime));
    }).length;
  }, [schedules]);

  const activeMobileDay = useMemo(() => {
    if (
      selectedDay &&
      selectedDay.getMonth() === currentDate.getMonth() &&
      selectedDay.getFullYear() === currentDate.getFullYear()
    ) {
      return selectedDay;
    }
    const now = new Date();
    if (now.getMonth() === currentDate.getMonth() && now.getFullYear() === currentDate.getFullYear()) {
      return now;
    }
    return startOfMonth(currentDate);
  }, [selectedDay, currentDate]);

  const activeMobileDayStr = format(activeMobileDay, 'yyyy-MM-dd');
  const activeMobileDayAvailability = isDateUnavailableForTutoring(activeMobileDayStr, spHolidays);
  const activeMobileDayHoliday = spHolidays[activeMobileDayStr];
  const activeMobileDaySchedules = useMemo(
    () => filteredSchedules.filter((s) => s.date === activeMobileDayStr),
    [filteredSchedules, activeMobileDayStr]
  );

  return (
    <div className="flex flex-1 flex-col h-full bg-slate-50 dark:bg-slate-950 overflow-hidden" id="tutoring-calendar-root">
      {/* Header Panel */}
      <header className={cn(
        "flex justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs shrink-0",
        isMobileLayout ? "flex-col items-stretch p-4" : "flex-col sm:flex-row items-start sm:items-center sm:gap-4 p-4 sm:p-6"
      )}>
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100 tracking-tight flex items-center gap-2.5 sm:gap-3">
            <CalendarIcon size={22} className="text-amber-600 dark:text-amber-400" />
            Agenda de Atendimentos
          </h2>
          <p className="text-[10px] sm:text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mt-0.5 sm:mt-1">
            Planejamento Mensal • Atendimento de Tutoria Individual
          </p>
        </div>
        <div className={cn("flex flex-wrap items-center gap-2", isMobileLayout ? "w-full" : "w-full sm:w-auto")}>
          {/* Status da API de Calendário SP */}
          <div className={cn(
            "flex items-center gap-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-300 shadow-2xs",
            isMobileLayout ? "min-h-[40px] w-full justify-between" : "py-1.5"
          )}>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className={cn("text-slate-500 dark:text-slate-400", isMobileLayout ? "inline" : "hidden sm:inline")}>Calendário SP:</span>
              <button
                type="button"
                onClick={() => setShowHolidaysModal(true)}
                className="font-extrabold text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-300 underline flex items-center gap-1 cursor-pointer"
                title="Clique para ver os feriados nacionais e estaduais de SP mapeados e indisponíveis"
              >
                <span>{monthHolidays.length} Feriado{monthHolidays.length === 1 ? '' : 's'}</span>
                <Info size={11} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                loadHolidays(currentDate.getFullYear(), true);
                showFeedback('success', 'Feriados do Calendário SP sincronizados via API!');
              }}
              disabled={isLoadingHolidays}
              className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
              title="Recarregar feriados da API do calendário escolar"
            >
              <RefreshCw size={12} className={isLoadingHolidays ? "animate-spin text-blue-600 dark:text-blue-400" : ""} />
            </button>
          </div>

          {pendingCheckInCount > 0 && onOpenCheckIns && !isCalendarReadOnly && (
            <button
              type="button"
              onClick={onOpenCheckIns}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3 text-xs font-bold text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/80 transition-colors cursor-pointer whitespace-nowrap tabular-nums",
                isMobileLayout ? "w-full min-h-[44px]" : "py-2"
              )}
              title="Registrar presença ou reagendar atendimentos em aberto"
            >
              <ClipboardCheck size={14} className="text-rose-600 dark:text-rose-400" />
              <span>Check-ins Pendentes ({pendingCheckInCount})</span>
            </button>
          )}

          {isCalendarReadOnly ? (
            <span className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-3 py-1.5 text-xs font-bold text-blue-800 dark:text-blue-300">
              Equipe Gestora · Somente Leitura
            </span>
          ) : (
            <div className={cn("flex items-center gap-2", isMobileLayout ? "w-full" : "")}>
              <button 
                type="button"
                onClick={() => setIsBatchOpen(!isBatchOpen)}
                className={cn(
                  "flex items-center justify-center gap-1.5 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-950/80 font-extrabold text-amber-900 dark:text-amber-300 px-3.5 rounded-xl border border-amber-300 dark:border-amber-700 transition-all text-xs cursor-pointer",
                  isMobileLayout ? "flex-1 min-h-[44px]" : "flex-1 sm:flex-none py-2"
                )}
              >
                <Zap size={14} className="text-amber-600 dark:text-amber-400" />
                Agendar Mês
              </button>
              <button 
                onClick={() => handleOpenNewSchedule()}
                className={cn(
                  "flex items-center justify-center gap-1.5 bg-amber-600 hover:bg-amber-700 font-bold text-slate-50 px-3.5 rounded-xl shadow-md shadow-amber-100 dark:shadow-none transition-all text-xs sm:text-sm cursor-pointer",
                  isMobileLayout ? "flex-1 min-h-[44px]" : "flex-1 sm:flex-none py-2 sm:px-5 sm:py-2.5"
                )}
              >
                <Plus size={16} />
                Agendar
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Batch Scheduling Assistant Panel */}
      {isBatchOpen && (
        <div
          className={cn(
            "rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 text-slate-800 dark:text-slate-100 space-y-4 shrink-0 shadow-sm",
            isMobileLayout ? "mx-3 mt-3 p-4" : "mx-6 mt-4 p-5"
          )}
          id="batch-scheduling-panel"
        >
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="text-base font-black text-amber-950 dark:text-amber-200 tracking-tight flex items-center gap-2">
                <Zap size={18} className="text-amber-600 dark:text-amber-400 animate-pulse" />
                Assistente de Agendamento em Lote
              </h3>
              <p className="text-[10px] font-bold text-amber-800 dark:text-amber-300/90 uppercase tracking-widest mt-0.5">
                Mapeamento e distribuição automática de atendimentos para seus tutorados
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleClearMonthSchedules()}
                className="px-3 min-h-[40px] py-1.5 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl text-[10px] font-black uppercase transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
                title="Apagar todos os atendimentos já salvos para o mês atual"
              >
                <Trash2 size={12} /> Limpar Lote Salvo
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsBatchOpen(false);
                  setBatchProposal([]);
                }}
                className="p-2 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg text-amber-900 dark:text-amber-300 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className={cn("grid gap-4 bg-white/70 dark:bg-slate-900/70 p-4 rounded-xl border border-amber-200/60 dark:border-amber-800/50", isMobileLayout ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-3")}>
            <div className="space-y-1">
              <label className="text-[9px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-300">Hora de Início do Primeiro Slot</label>
              <input
                type="time"
                value={batchStartHour}
                onChange={e => setBatchStartHour(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-bold text-amber-950 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:ring-4 focus:ring-amber-100 dark:focus:ring-amber-950/50"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-300">Duração da Sessão (Minutos)</label>
              <select
                value={batchDuration}
                onChange={e => setBatchDuration(Number(e.target.value))}
                className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-bold text-amber-950 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:ring-4 focus:ring-amber-100 dark:focus:ring-amber-950/50 cursor-pointer"
              >
                <option value={15}>15 minutos</option>
                <option value={30}>30 minutos</option>
                <option value={45}>45 minutos</option>
                <option value={60}>60 minutos</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[9px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-300">Sessões Máximas por Dia</label>
              <input
                type="number"
                min={1}
                max={10}
                value={batchSessionsPerDay}
                onChange={e => setBatchSessionsPerDay(Number(e.target.value))}
                className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-xs font-bold text-amber-950 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:ring-4 focus:ring-amber-100 dark:focus:ring-amber-950/50"
              />
            </div>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={generateBatchProposal}
              className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs shadow-lg shadow-amber-200 dark:shadow-none transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              <Zap size={14} /> Distribuir Alunos e Criar Proposta
            </button>
            {batchProposal.length > 0 && (
              <button
                type="button"
                onClick={() => setBatchProposal([])}
                className="px-4 py-2.5 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-300 font-bold rounded-xl text-xs transition-all cursor-pointer"
              >
                Limpar Proposta
              </button>
            )}
          </div>

          {/* Proposal Review List */}
          {batchProposal.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-amber-200/60 dark:border-amber-800/60 overflow-hidden shadow-inner">
              <div className="bg-amber-950 dark:bg-amber-900 text-amber-50 px-4 py-2 text-[9px] font-black uppercase tracking-wider">
                Proposta Gerada ({batchProposal.length} Agendamentos) • Revise as Sugestões Abaixo
              </div>
              <div className="divide-y divide-amber-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                {batchProposal.map((prop, i) => (
                  <div key={prop.id} className="p-3 flex items-center justify-between gap-4 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-amber-50/30 dark:hover:bg-slate-800/50 transition-colors">
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold text-slate-900 dark:text-slate-100 leading-none truncate">{prop.studentName}</p>
                      <p className="text-[9px] text-slate-400 dark:text-slate-500 uppercase mt-0.5 font-bold">{prop.studentClass}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="space-y-0.5 text-right">
                        <input
                          type="date"
                          value={prop.date}
                          onChange={e => handleEditProposedItem(i, 'date', e.target.value)}
                          className="border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 focus:outline-none"
                        />
                        <div className="flex gap-1 items-center justify-end">
                          <input
                            type="time"
                            value={prop.startTime}
                            onChange={e => handleEditProposedItem(i, 'startTime', e.target.value)}
                            className="border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 focus:outline-none w-14"
                          />
                          <span className="text-slate-300 dark:text-slate-600">-</span>
                          <input
                            type="time"
                            value={prop.endTime}
                            onChange={e => handleEditProposedItem(i, 'endTime', e.target.value)}
                            className="border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 focus:outline-none w-14"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveProposedItem(i)}
                        className="p-1 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-500 dark:text-rose-400 rounded transition-colors"
                        title="Remover este agendamento da proposta"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Progress Indicator and Action Confirmation */}
              <div className="bg-amber-50 dark:bg-amber-950/40 p-4 border-t border-amber-200/60 dark:border-amber-800/60 flex flex-col sm:flex-row justify-between items-center gap-4">
                {isWritingBatch ? (
                  <div className="w-full space-y-1.5">
                    <div className="flex justify-between text-[10px] font-black uppercase text-amber-900 dark:text-amber-300">
                      <span>Salvando agendamentos...</span>
                      <span>{batchProgress}%</span>
                    </div>
                    <div className="w-full bg-amber-200 dark:bg-amber-900 h-2 rounded-full overflow-hidden">
                      <div className="bg-amber-600 h-full transition-all duration-300" style={{ width: `${batchProgress}%` }} />
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-[10px] font-bold text-amber-800 dark:text-amber-300 uppercase max-w-sm">
                      Ao salvar, todos os {batchProposal.length} agendamentos acima serão adicionados definitivamente à base de dados.
                    </p>
                    <button
                      type="button"
                      onClick={handleSaveBatch}
                      className="w-full sm:w-auto px-6 py-2 bg-amber-950 dark:bg-amber-600 hover:bg-amber-900 dark:hover:bg-amber-700 text-amber-50 dark:text-white font-black uppercase rounded-xl text-[10px] tracking-wider transition-all shadow-md cursor-pointer shrink-0"
                    >
                      Confirmar e Gravar Lote
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Floating Notifications */}
      <AnimatePresence>
        {feedback && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-6 right-6 z-50 p-4 rounded-xl shadow-xl flex items-center gap-3 border ${
              feedback.type === 'success' 
                ? 'bg-emerald-50 dark:bg-emerald-950/90 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800' 
                : 'bg-rose-50 dark:bg-rose-950/90 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
            }`}
          >
            {feedback.type === 'success' ? <Check size={18} /> : <AlertCircle size={18} />}
            <span className="text-xs font-extrabold">{feedback.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className={cn("flex flex-1", isMobileLayout ? "flex-col overflow-y-auto" : "flex-col md:flex-row overflow-y-auto md:overflow-hidden")}>
        {/* Left Column: Calendar Grid */}
        <div className={cn(
          "flex flex-col bg-slate-50 dark:bg-slate-950",
          isMobileLayout
            ? "p-3 shrink-0"
            : "flex-1 p-3 sm:p-4 md:p-6 md:overflow-y-auto border-r-0 md:border-r border-slate-200 dark:border-slate-800 shrink-0 md:shrink"
        )}>
          {/* Controls & Navigation */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-4 border border-slate-200 dark:border-slate-800 shadow-sm mb-4 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4">
            <div className={cn("flex items-center gap-2", isMobileLayout && "w-full justify-between")}>
              <button 
                onClick={handlePrevMonth}
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl sm:rounded-lg text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                title="Mês anterior"
              >
                <ChevronLeft size={18} />
              </button>
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-100 min-w-36 text-center">
                {format(currentDate, 'MMMM yyyy', { locale: ptBR })}
              </h3>
              <button 
                onClick={handleNextMonth}
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl sm:rounded-lg text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                title="Próximo mês"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            {/* Quick Filter Panel */}
            <div className={cn("flex gap-2 w-full", isMobileLayout ? "flex-col" : "flex-wrap sm:w-auto")}>
              <div className={cn("flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700", isMobileLayout ? "w-full min-h-[44px]" : "w-full sm:w-auto")}>
                <Filter size={13} className="text-slate-400 dark:text-slate-500 shrink-0" />
                <select 
                  className="w-full bg-transparent text-base sm:text-xs font-bold text-slate-700 dark:text-slate-200 border-none outline-none pr-2 cursor-pointer"
                  value={filterStudent}
                  onChange={e => setFilterStudent(e.target.value)}
                >
                  <option value="all" className="dark:bg-slate-900">TODOS OS ALUNOS</option>
                  {students.sort((a,b)=>a.name.localeCompare(b.name)).map(s => (
                    <option key={s.id} value={s.id} className="dark:bg-slate-900">{s.name.split(' ')[0]} ({s.class})</option>
                  ))}
                </select>
              </div>

              <div className={cn("flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700", isMobileLayout ? "w-full min-h-[44px]" : "w-full sm:w-auto")}>
                <select 
                  className="w-full bg-transparent text-base sm:text-xs font-bold text-slate-700 dark:text-slate-200 border-none outline-none pr-2 cursor-pointer"
                  value={filterStatus}
                  onChange={e => setFilterStatus(e.target.value)}
                >
                  <option value="all" className="dark:bg-slate-900">TODOS STATUS</option>
                  <option value="Agendado" className="dark:bg-slate-900">AGENDADO</option>
                  <option value="Realizado" className="dark:bg-slate-900">REALIZADO</option>
                  <option value="Reagendado" className="dark:bg-slate-900">REAGENDADO</option>
                  <option value="Falta Justificada" className="dark:bg-slate-900">FALTA JUSTIFICADA</option>
                  <option value="Falta Injustificada" className="dark:bg-slate-900">FALTA INJUSTIFICADA</option>
                  <option value="Não Realizada por Imprevisto" className="dark:bg-slate-900">NÃO REALIZADA</option>
                  <option value="Pendente de Reagendamento" className="dark:bg-slate-900">PENDENTE REAGENDAMENTO</option>
                  <option value="Cancelado" className="dark:bg-slate-900">CANCELADO</option>
                </select>
              </div>
            </div>
          </div>

          {/* Alerta Informativo do Calendário Escolar SP */}
          <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 text-blue-900 dark:text-blue-200 text-xs flex items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="p-1 rounded-lg bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 shrink-0">
                <ShieldAlert size={14} />
              </span>
              <p className="text-[11px] font-bold text-blue-950 dark:text-blue-100 line-clamp-2 sm:truncate">
                <strong className="font-black">Calendário Escolar SP:</strong> Feriados nacionais, estaduais e recessos bloqueados automaticamente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHolidaysModal(true)}
              className="text-[10px] font-black uppercase text-blue-700 dark:text-blue-300 hover:text-blue-950 dark:hover:text-blue-100 underline shrink-0 cursor-pointer"
            >
              Ver {monthHolidays.length}
            </button>
          </div>

          {isMobileLayout ? (
            /* Mobile Interactive Mini Calendar Selector + Selected Day Card Panel */
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                <div className="grid grid-cols-7 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 py-2.5 text-center text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <div>D</div>
                  <div>S</div>
                  <div>T</div>
                  <div>Q</div>
                  <div>Q</div>
                  <div>S</div>
                  <div>S</div>
                </div>
                <div className="grid grid-cols-7 gap-1 p-2 bg-white dark:bg-slate-900">
                  {gridCells.map((day, index) => {
                    if (!day) {
                      return <div key={`empty-${index}`} className="min-h-[46px]" />;
                    }
                    const dayDateStr = format(day, 'yyyy-MM-dd');
                    const dayOfWeek = getDay(day);
                    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
                    const holiday = spHolidays[dayDateStr];
                    const isHoliday = Boolean(holiday);
                    const daySchedules = filteredSchedules.filter((s) => s.date === dayDateStr);
                    const isToday = isSameDay(day, new Date());
                    const isSelectedDay = isSameDay(day, activeMobileDay);

                    return (
                      <button
                        key={dayDateStr}
                        type="button"
                        onClick={() => setSelectedDay(day)}
                        className={cn(
                          "min-h-[46px] rounded-xl flex flex-col items-center justify-center gap-1 transition-all relative cursor-pointer border",
                          isSelectedDay
                            ? "bg-amber-600 text-white border-amber-700 shadow-sm font-black"
                            : isHoliday
                            ? "bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                            : isToday
                            ? "bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-400 dark:border-amber-600 font-black"
                            : isWeekend
                            ? "bg-slate-50 dark:bg-slate-800/40 text-slate-400 dark:text-slate-500 border-transparent"
                            : "bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                        )}
                      >
                        <span className="text-xs font-bold leading-none tabular-nums">{format(day, 'd')}</span>
                        <div className="flex items-center gap-0.5 h-1.5">
                          {isHoliday && (
                            <span className={cn("w-1.5 h-1.5 rounded-full", isSelectedDay ? "bg-white" : "bg-rose-500")} />
                          )}
                          {daySchedules.length > 0 && (
                            <span className={cn("w-1.5 h-1.5 rounded-full", isSelectedDay ? "bg-amber-200" : "bg-blue-600 dark:bg-blue-400")} />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Day Agenda Card Panel */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
                      Dia Selecionado
                    </p>
                    <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 capitalize mt-0.5">
                      {format(activeMobileDay, "EEEE, dd 'de' MMMM", { locale: ptBR })}
                    </h4>
                  </div>
                  <span className={cn(
                    "px-2.5 py-1 rounded-lg text-[10px] font-black uppercase shrink-0",
                    activeMobileDayAvailability.unavailable
                      ? "bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300"
                      : "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300"
                  )}>
                    {activeMobileDayAvailability.unavailable ? 'Não Letivo' : 'Dia Letivo'}
                  </span>
                </div>

                {activeMobileDayHoliday && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs flex items-center gap-2">
                    <Ban size={15} className="text-rose-600 dark:text-rose-400 shrink-0" />
                    <div>
                      <p className="font-black leading-tight">{activeMobileDayHoliday.name}</p>
                      <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-300 mt-0.5">
                        Indisponível para agendamentos conforme Calendário Escolar SP.
                      </p>
                    </div>
                  </div>
                )}

                {!isCalendarReadOnly && !activeMobileDayAvailability.unavailable && (
                  <button
                    type="button"
                    onClick={() => handleOpenNewSchedule(activeMobileDay)}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm cursor-pointer transition-colors"
                  >
                    <Plus size={15} />
                    Agendar neste dia
                  </button>
                )}

                <div className="space-y-2.5 pt-1">
                  {activeMobileDaySchedules.length === 0 ? (
                    <div className="text-center py-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 text-xs font-bold">
                      Nenhum atendimento neste dia.
                    </div>
                  ) : (
                    activeMobileDaySchedules.map((sched) => (
                      <button
                        key={sched.id}
                        type="button"
                        onClick={() => setSelectedSchedule(sched)}
                        className={cn(
                          "w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 min-h-[60px]",
                          getStatusColorClass(sched.status)
                        )}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black truncate">{sched.studentName}</span>
                            <span className="text-[10px] font-bold opacity-75">{sched.studentClass}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] font-bold opacity-85">
                            <Clock size={12} />
                            <span>{sched.startTime} – {sched.endTime}</span>
                            <span>•</span>
                            <span className="truncate">{sched.type}</span>
                          </div>
                        </div>
                        <div className="shrink-0">{getStatusBadge(sched.status)}</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Desktop Month Calendar Grid */
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex-1 flex flex-col min-h-[400px]">
              {/* Weekdays row */}
              <div className="grid grid-cols-7 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 py-3 text-center text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <div>Dom</div>
                <div>Seg</div>
                <div>Ter</div>
                <div>Qua</div>
                <div>Qui</div>
                <div>Sex</div>
                <div>Sáb</div>
              </div>

              {/* Days Grid */}
              <div className="grid grid-cols-7 flex-1 divide-x divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
                {gridCells.map((day, index) => {
                  const dayDateStr = day ? format(day, 'yyyy-MM-dd') : '';
                  const dayOfWeek = day ? getDay(day) : -1;
                  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
                  const availability = day ? isDateUnavailableForTutoring(dayDateStr, spHolidays) : { unavailable: false };
                  const holiday = day ? spHolidays[dayDateStr] : undefined;
                  const isHoliday = Boolean(holiday);
                  const isUnavailable = availability.unavailable;

                  const daySchedules = day 
                    ? filteredSchedules.filter(s => s.date === dayDateStr)
                    : [];
                  
                  const isToday = day ? isSameDay(day, new Date()) : false;

                  return (
                    <div 
                      key={index} 
                      className={cn(
                        "min-h-24 p-2 flex flex-col group transition-all relative",
                        !day && "bg-slate-50 dark:bg-slate-950/80 text-slate-300 dark:text-slate-700",
                        day && !isUnavailable && "bg-white dark:bg-slate-900 hover:bg-slate-50/60 dark:hover:bg-slate-800/60",
                        day && isHoliday && (
                          holiday?.type === 'estadual_sp' 
                            ? "bg-purple-50/40 dark:bg-purple-950/25 hover:bg-purple-50/60 dark:hover:bg-purple-950/40 border-purple-100/60 dark:border-purple-900/40" 
                            : holiday?.type === 'escolar_sp'
                            ? "bg-amber-50/40 dark:bg-amber-950/25 hover:bg-amber-50/60 dark:hover:bg-amber-950/40 border-amber-100/60 dark:border-amber-900/40"
                            : "bg-rose-50/40 dark:bg-rose-950/25 hover:bg-rose-50/60 dark:hover:bg-rose-950/40 border-rose-100/60 dark:border-rose-900/40"
                        ),
                        day && isWeekend && !isHoliday && "bg-slate-50/80 dark:bg-slate-950/50 text-slate-400 dark:text-slate-600",
                        isToday && "ring-2 ring-amber-500 ring-inset"
                      )}
                    >
                      {day && (
                        <>
                          {/* Day Number Header */}
                          <div className="flex justify-between items-center mb-1">
                            <span className={cn(
                              "text-xs font-bold",
                              isToday && "bg-amber-500 text-white px-1.5 py-0.5 rounded-full",
                              !isToday && isHoliday && (
                                holiday?.type === 'estadual_sp' ? "text-purple-700 dark:text-purple-300 font-black" : "text-rose-700 dark:text-rose-300 font-black"
                              ),
                              !isToday && !isHoliday && isWeekend && "text-slate-400 dark:text-slate-600 font-semibold",
                              !isToday && !isHoliday && !isWeekend && "text-slate-700 dark:text-slate-200 font-bold"
                            )}>
                              {format(day, 'd')}
                            </span>
                            
                            {/* Action Button: Disabled if holiday/weekend, or Add if school day */}
                            {isCalendarReadOnly ? null : isUnavailable ? (
                              <button
                                type="button"
                                onClick={() => {
                                  showFeedback('error', `A data ${format(day, 'dd/MM/yyyy')} é ${availability.reason} e está indisponível para novos registros.`);
                                }}
                                className="p-0.5 text-slate-300 dark:text-slate-600 hover:text-rose-500 dark:hover:text-rose-400 rounded transition-all cursor-not-allowed"
                                title={`Data indisponível para registros: ${availability.reason}`}
                              >
                                <Ban size={12} className={isHoliday ? "text-rose-500 dark:text-rose-400" : "text-slate-300 dark:text-slate-600"} />
                              </button>
                            ) : (
                              <button 
                                type="button"
                                onClick={() => handleOpenNewSchedule(day)}
                                className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 dark:text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 rounded transition-all cursor-pointer"
                                title="Agendar atendimento para este dia letivo"
                              >
                                <Plus size={12} />
                              </button>
                            )}
                          </div>

                          {/* Holiday Badge (Preenchimento automático de feriados) */}
                          {isHoliday && holiday && (
                            <div 
                              onClick={() => {
                                showFeedback('error', `${holiday.name} (${holiday.type === 'estadual_sp' ? 'Feriado Estadual SP' : holiday.type === 'escolar_sp' ? 'Recesso Escolar SP' : 'Feriado Nacional'}). Dia indisponível para registros.`);
                              }}
                              className={cn(
                                "p-1.5 rounded-xl border text-[9px] font-bold leading-tight flex flex-col gap-0.5 shadow-2xs mb-1 select-none cursor-pointer transition-transform hover:scale-[1.02]",
                                holiday.type === 'estadual_sp'
                                  ? "bg-purple-100/90 dark:bg-purple-950/70 border-purple-200 dark:border-purple-800 text-purple-950 dark:text-purple-200"
                                  : holiday.type === 'escolar_sp'
                                  ? "bg-amber-100/90 dark:bg-amber-950/70 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200"
                                  : "bg-rose-100/90 dark:bg-rose-950/70 border-rose-200 dark:border-rose-800 text-rose-950 dark:text-rose-200"
                              )}
                              title={`${holiday.name} - Indisponível para registros conforme Calendário Escolar SP`}
                            >
                              <div className="flex items-center gap-1 font-black uppercase text-[7px] tracking-wider opacity-90">
                                <span className={cn(
                                  "w-1.5 h-1.5 rounded-full shrink-0",
                                  holiday.type === 'estadual_sp' ? "bg-purple-600 dark:bg-purple-400" : holiday.type === 'escolar_sp' ? "bg-amber-600 dark:bg-amber-400" : "bg-rose-600 dark:bg-rose-400"
                                )} />
                                <span className="truncate">
                                  {holiday.type === 'estadual_sp' ? 'Estadual SP' : holiday.type === 'escolar_sp' ? 'Recesso SP' : 'Feriado Nacional'}
                                </span>
                              </div>
                              <span className="font-extrabold truncate text-[9.5px] leading-tight" title={holiday.name}>
                                {holiday.name}
                              </span>
                              <span className="text-[7px] uppercase font-black opacity-80 flex items-center gap-0.5 mt-0.5 text-rose-700 dark:text-rose-300">
                                <Ban size={7} /> Indisponível p/ registros
                              </span>
                            </div>
                          )}

                          {/* List day items (schedules) */}
                          <div className="flex-1 overflow-y-auto space-y-1 pr-1 scrollbar-thin">
                            {daySchedules.map(sched => (
                              <div 
                                key={sched.id}
                                onClick={() => setSelectedSchedule(sched)}
                                className={cn(
                                  "p-1.5 rounded-lg text-[10px] border font-semibold flex flex-col leading-tight cursor-pointer transition-all",
                                  getStatusColorClass(sched.status),
                                  isUnavailable && "border-rose-400 dark:border-rose-600 ring-1 ring-rose-300 dark:ring-rose-700"
                                )}
                                title={`${sched.studentName} (${sched.startTime} - ${sched.endTime})${isUnavailable ? ' [Atenção: Cadastrado em dia não letivo]' : ''}`}
                              >
                                <div className="flex justify-between items-center">
                                  <span className="font-extrabold truncate w-[80%]">{sched.studentName.split(' ')[0]}</span>
                                  <span className="text-[8px] font-medium opacity-85 shrink-0">{sched.startTime}</span>
                                </div>
                                <span className="text-[8px] opacity-60 truncate font-normal">{sched.type}</span>
                                {isUnavailable && (
                                  <span className="text-[6.5px] bg-rose-200 dark:bg-rose-900/80 text-rose-900 dark:text-rose-200 px-1 py-0.2 rounded font-black uppercase mt-0.5 flex items-center gap-0.5">
                                    <AlertCircle size={6} /> Dia Não Letivo
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Upcoming Agenda Panel */}
        <div className={cn(
          "bg-white dark:bg-slate-900 flex flex-col shrink-0",
          isMobileLayout
            ? "w-full border-t border-slate-200 dark:border-slate-800 pb-6"
            : "w-full md:w-80 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 md:overflow-hidden pb-24 md:pb-0"
        )}>
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50">
            <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest flex items-center gap-2">
              <Clock size={14} className="text-amber-500" /> Atendimentos Ordenados
            </h3>
            <p className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase mt-1">Próximos compromissos no mês</p>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <PendingRescheduleAlerts onRescheduled={() => fetchData()} />

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map(i => (
                  <div key={i} className="h-16 bg-slate-50 dark:bg-slate-800 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : filteredSchedules.length === 0 ? (
              <div className="text-center py-12 text-slate-400 dark:text-slate-500">
                <CalendarIcon size={36} className="mx-auto mb-3 opacity-10 text-slate-600 dark:text-slate-400" />
                <p className="text-xs font-bold uppercase italic">Nenhum atendimento</p>
              </div>
            ) : (
              filteredSchedules
                .filter(s => new Date(s.date) >= new Date(new Date().setHours(0,0,0,0)))
                .slice(0, 15)
                .map((sched) => (
                  <div 
                    key={sched.id}
                    onClick={() => setSelectedSchedule(sched)}
                    className="p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800 hover:border-amber-200 dark:hover:border-amber-700 hover:shadow-md bg-white dark:bg-slate-800/60 transition-all cursor-pointer flex gap-3 group relative min-h-[64px]"
                  >
                    {/* Color bar */}
                    <div className={cn(
                      "w-1.5 rounded-full shrink-0",
                      sched.status === 'Realizado' ? 'bg-emerald-500' :
                      sched.status === 'Agendado' ? 'bg-blue-500' :
                      sched.status === 'Reagendado' ? 'bg-amber-500' : 'bg-slate-400'
                    )} />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500">
                          {format(parseISO(sched.date), "dd/MM/yyyy")}
                        </span>
                        <span className="text-[9px] font-black text-slate-500 dark:text-slate-400 flex items-center gap-0.5">
                          <Clock size={9} /> {sched.startTime} - {sched.endTime}
                        </span>
                      </div>
                      <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 leading-tight truncate">{sched.studentName}</h4>
                      <p className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-0.5">{sched.studentClass} • {sched.type}</p>
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>

      {/* MODAL 1: SCHEDULE DETAIL VIEWER */}
      {selectedSchedule && (
        <div className={cn(
          "fixed inset-0 bg-slate-900/60 dark:bg-slate-950/75 z-50 flex justify-center backdrop-blur-sm",
          isMobileLayout ? "items-end p-0" : "items-center p-4"
        )}>
          <div className={cn(
            "bg-white dark:bg-slate-900 w-full shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden text-slate-800 dark:text-slate-100 flex flex-col",
            isMobileLayout ? "rounded-t-3xl max-h-[92dvh]" : "rounded-3xl max-w-md"
          )}>
            {/* Header banner */}
            <div className="bg-gradient-to-r from-amber-500 to-amber-600 text-white p-5 sm:p-6 flex justify-between items-center shrink-0">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.2em] opacity-80">Detalhes da Sessão</p>
                <h3 className="text-lg font-black tracking-tight mt-0.5">Atendimento de Tutoria</h3>
              </div>
              <button 
                onClick={() => {
                  setSelectedSchedule(null);
                  setDeleteConfirmId(null);
                }}
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 hover:bg-white/20 rounded-lg text-white transition-all cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className={cn("p-5 sm:p-6 space-y-5 overflow-y-auto", isMobileLayout && "pb-safe")}>
              <div className="flex items-center gap-4 bg-slate-50 dark:bg-slate-800/70 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                <div className="w-12 h-12 bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 rounded-full flex items-center justify-center font-black text-sm shrink-0">
                  {selectedSchedule.studentName.split(' ').map(n=>n[0]).join('').slice(0,2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 leading-tight">{selectedSchedule.studentName}</h4>
                  <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">Turma: {selectedSchedule.studentClass}</p>
                </div>
              </div>

              <div className={cn("grid gap-4 text-xs font-bold", isMobileLayout ? "grid-cols-1" : "grid-cols-2")}>
                <div className="space-y-1">
                  <p className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Data do Atendimento</p>
                  <p className="text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 px-3 py-2.5 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
                    <CalendarIcon size={12} className="text-amber-500 dark:text-amber-400" />
                    {format(parseISO(selectedSchedule.date), "dd/MM/yyyy")}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Horário</p>
                  <p className="text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 px-3 py-2.5 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
                    <Clock size={12} className="text-amber-500 dark:text-amber-400" />
                    {selectedSchedule.startTime} - {selectedSchedule.endTime}
                  </p>
                </div>
              </div>

              <div className={cn("grid gap-4 text-xs font-bold", isMobileLayout ? "grid-cols-1" : "grid-cols-2")}>
                <div className="space-y-1">
                  <p className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Tipo de Atendimento</p>
                  <p className="text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 rounded-xl border border-slate-100 dark:border-slate-800 truncate">
                    {selectedSchedule.type}
                    {selectedSchedule.recurrenceRule && selectedSchedule.recurrenceRule !== 'none' && (
                      <span className="ml-1.5 text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                        · {selectedSchedule.recurrenceRule === 'weekly' ? 'Semanal' : selectedSchedule.recurrenceRule === 'biweekly' ? 'Quinzenal' : 'Mensal'}
                      </span>
                    )}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Status Atual</p>
                  <div className="pt-0.5">
                    {getStatusBadge(selectedSchedule.status)}
                  </div>
                </div>
              </div>

              <div className="space-y-1 text-xs">
                <p className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Pauta/Objetivo Principal</p>
                <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800 p-3 rounded-xl font-medium text-slate-600 dark:text-slate-300 min-h-16 break-words whitespace-pre-wrap leading-relaxed">
                  {selectedSchedule.agenda || 'Nenhuma pauta cadastrada.'}
                </div>
              </div>

              {/* Ação de Registro Direto, WhatsApp & .ics */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2">
                <button 
                  onClick={() => handleGoToEvolution(selectedSchedule.studentId)}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 rounded-xl text-xs shadow-lg shadow-blue-100 dark:shadow-none transition-all cursor-pointer"
                >
                  <ExternalLink size={14} />
                  Ir para Prontuário / Registrar Evolução
                </button>

                {(() => {
                  const canSendWhatsApp = !isCalendarReadOnly;
                  return (
                    <div className={cn('grid gap-2', canSendWhatsApp ? (isMobileLayout ? 'grid-cols-1' : 'grid-cols-2') : 'grid-cols-1')}>
                      <button
                        type="button"
                        onClick={() => {
                          const matched = students.find((s) => s.id === selectedSchedule.studentId);
                          downloadScheduleIcs(
                            selectedSchedule,
                            matched?.tutorName || auth.currentUser?.displayName || undefined
                          );
                          showFeedback('success', 'Arquivo .ics baixado para seu calendário!');
                        }}
                        className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <Download size={13} className="text-blue-600 dark:text-blue-400" />
                        <span>Baixar .ics</span>
                      </button>

                      {canSendWhatsApp && (
                        <button
                          type="button"
                          onClick={() => {
                            const matched = students.find((s) => s.id === selectedSchedule.studentId);
                            if (!matched) {
                              showFeedback('error', 'Dados do estudante não encontrados para envio.');
                              return;
                            }
                            setWhatsAppScheduleTarget(selectedSchedule);
                          }}
                          className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-950/80 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 transition-colors cursor-pointer"
                        >
                          <MessageCircle size={13} />
                          <span>Lembrete WhatsApp</span>
                        </button>
                      )}
                    </div>
                  );
                })()}

                {!isCalendarReadOnly && (
                  deleteConfirmId === selectedSchedule.id ? (
                    <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 rounded-2xl flex flex-col gap-2.5 mt-1">
                      <p className="text-xs font-black text-rose-800 dark:text-rose-300 uppercase tracking-wider flex items-center gap-1.5">
                        <AlertCircle size={14} /> Tem certeza que deseja excluir?
                      </p>
                      <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                        {selectedSchedule.seriesId
                          ? 'Este atendimento faz parte de uma série recorrente. Escolha excluir apenas esta data ou toda a série futura.'
                          : 'Esta ação é permanente e removerá o atendimento da agenda do aluno.'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(null)}
                          className="flex-1 min-h-[44px] py-2 px-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          Manter
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSchedule(selectedSchedule.id, false)}
                          className="flex-1 min-h-[44px] py-2 px-2 bg-rose-600 hover:bg-rose-700 rounded-xl text-xs font-bold text-white transition-colors cursor-pointer flex items-center justify-center gap-1"
                        >
                          <Trash2 size={12} /> {selectedSchedule.seriesId ? 'Somente este' : 'Sim, Excluir'}
                        </button>
                        {selectedSchedule.seriesId && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSchedule(selectedSchedule.id, true)}
                            className="w-full min-h-[44px] py-2 px-2 bg-rose-800 hover:bg-rose-900 rounded-xl text-xs font-bold text-white transition-colors cursor-pointer"
                          >
                            Excluir esta série futura
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className={cn("flex gap-2 mt-1", isMobileLayout && "flex-col")}>
                      <button 
                        onClick={() => handleOpenRescheduleModal(selectedSchedule)}
                        className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer border border-amber-200 dark:border-amber-800"
                      >
                        <RefreshCw size={12} /> Reagendar
                      </button>
                      <button 
                        onClick={() => handleOpenEditSchedule(selectedSchedule)}
                        className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
                      >
                        <Edit2 size={12} /> Editar
                      </button>
                      <button 
                        onClick={() => setDeleteConfirmId(selectedSchedule.id)}
                        className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 border border-rose-100 dark:border-rose-900/60 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer"
                      >
                        <Trash2 size={12} /> Excluir
                      </button>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: SCHEDULE CREATE / EDIT FORM */}
      {showFormModal && (
        <div className={cn(
          "fixed inset-0 bg-slate-900/60 dark:bg-slate-950/75 z-50 flex justify-center backdrop-blur-sm",
          isMobileLayout ? "items-end p-0" : "items-center p-4"
        )}>
          <div className={cn(
            "bg-white dark:bg-slate-900 w-full shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden text-slate-800 dark:text-slate-100 flex flex-col",
            isMobileLayout ? "rounded-t-3xl max-h-[94dvh]" : "rounded-3xl max-w-md"
          )}>
            {/* Header banner */}
            <div className="bg-gradient-to-r from-amber-600 to-amber-700 text-white p-5 sm:p-6 flex justify-between items-center shrink-0">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.2em] opacity-80">Formulário</p>
                <h3 className="text-lg font-black tracking-tight mt-0.5">
                  {editingSchedule ? 'Editar Agendamento' : 'Novo Agendamento de Tutoria'}
                </h3>
              </div>
              <button 
                onClick={() => setShowFormModal(false)}
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 hover:bg-white/20 rounded-lg text-white transition-all cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className={cn("p-5 sm:p-6 space-y-4 overflow-y-auto", isMobileLayout ? "flex-1 pb-safe" : "max-h-[82vh]")}>
              {/* Nome do Aluno (vínculo por relacionamento/lookup) */}
              <div className="space-y-1">
                <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1">
                  <User size={12} /> Nome do Aluno
                </label>
                <select
                  required
                  className="w-full min-h-[46px] sm:min-h-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-50 dark:focus:ring-amber-900/40 cursor-pointer"
                  value={studentId}
                  onChange={e => setStudentId(e.target.value)}
                >
                  <option value="" disabled>Selecione um Aluno...</option>
                  {students.sort((a,b)=>a.name.localeCompare(b.name)).map(s => (
                    <option key={s.id} value={s.id}>{s.name} ({s.class})</option>
                  ))}
                </select>
              </div>

              {/* Data do Atendimento */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1">
                    <CalendarIcon size={12} /> Data do Atendimento
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const slot = findNextFreeRescheduleSlot({
                        schedules,
                        excludeScheduleId: editingSchedule?.id,
                        startFromDate: dateStr || undefined,
                        preferredStartTime: startTime,
                        preferredEndTime: endTime,
                        holidaysMap: spHolidays
                      });
                      setDateStr(slot.date);
                      setStartTime(slot.startTime);
                      setEndTime(slot.endTime);
                    }}
                    className="inline-flex items-center gap-1 text-[9px] font-black uppercase text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-200 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 px-2 py-0.5 rounded-lg border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                  >
                    <Sparkles size={10} /> Sugerir Horário Livre
                  </button>
                </div>
                <input
                  required
                  type="date"
                  value={dateStr}
                  onChange={e => setDateStr(e.target.value)}
                  className={cn(
                    "w-full min-h-[46px] sm:min-h-0 rounded-xl border bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-base sm:text-xs font-bold outline-none transition-all",
                    selectedDateAvailability.unavailable
                      ? "border-rose-400 dark:border-rose-600 bg-rose-50/50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200 focus:ring-4 focus:ring-rose-100 dark:focus:ring-rose-900/40"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-100 focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-50 dark:focus:ring-amber-900/40"
                  )}
                />

                {/* Alerta de Data Indisponível (Feriado ou Fim de Semana do Calendário SP) */}
                {selectedDateAvailability.unavailable && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs flex items-start gap-2.5 mt-2">
                    <Ban size={18} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="font-black text-rose-950 dark:text-rose-200 leading-tight">Data Indisponível para Registros</p>
                      <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 mt-0.5">{selectedDateAvailability.reason}</p>
                      <p className="text-[10px] text-rose-600/90 dark:text-rose-300/80 mt-1 leading-snug">
                        Conforme as normas do Calendário Escolar do Estado de São Paulo, não é permitido registrar atendimentos de tutoria em feriados nacionais, estaduais ou recessos escolares.
                      </p>
                    </div>
                  </div>
                )}

                {/* Alerta de Conflito de Horário na mesma data */}
                {!selectedDateAvailability.unavailable && selectedDateConflicts.length > 0 && (
                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 text-xs flex items-start gap-2.5 mt-2">
                    <Clock size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="font-black text-[11px] leading-tight">Horário já ocupado nesta data</p>
                      <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 mt-0.5">
                        Conflito com: {selectedDateConflicts.map(c => `${c.studentName} (${c.startTime}–${c.endTime})`).join(', ')}.
                      </p>
                    </div>
                  </div>
                )}

                {!selectedDateAvailability.unavailable && selectedDateActiveSchedules.length > 0 && selectedDateConflicts.length === 0 && (
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-600 dark:text-slate-300 mt-1.5">
                    <p className="font-black uppercase text-slate-500 dark:text-slate-400 mb-1">
                      Já agendados em {safeFormatDate(dateStr, "dd/MM")}:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedDateActiveSchedules.map(s => (
                        <span key={s.id} className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200">
                          {s.startTime}–{s.endTime} • {s.studentName.split(' ')[0]}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Horário Início / Horário Término */}
              <div className={cn("grid gap-4", isMobileLayout ? "grid-cols-1" : "grid-cols-2")}>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1">
                    <Clock size={12} /> Horário de Início
                  </label>
                  <input
                    required
                    type="time"
                    value={startTime}
                    onChange={e => setStartTime(e.target.value)}
                    className="w-full min-h-[46px] sm:min-h-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-50 dark:focus:ring-amber-900/40"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1">
                    <Clock size={12} /> Horário de Término
                  </label>
                  <input
                    required
                    type="time"
                    value={endTime}
                    onChange={e => setEndTime(e.target.value)}
                    className="w-full min-h-[46px] sm:min-h-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-50 dark:focus:ring-amber-900/40"
                  />
                </div>
              </div>

              {/* Tipo de Atendimento / Status da Sessão */}
              <div className={cn("grid gap-4", isMobileLayout ? "grid-cols-1" : "grid-cols-2")}>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Tipo de Atendimento
                  </label>
                  <select
                    required
                    value={type}
                    onChange={e => setType(e.target.value as TutoringSchedule['type'])}
                    className="w-full min-h-[46px] sm:min-h-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-50 dark:focus:ring-amber-900/40 cursor-pointer"
                  >
                    <option value="Ordinário Mensal">Ordinário Mensal</option>
                    <option value="Retorno Urgente">Retorno Urgente</option>
                    <option value="Alinhamento de Notas">Alinhamento de Notas</option>
                    <option value="Outros">Outros</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Status da Sessão
                  </label>
                  <select
                    required
                    value={status}
                    onChange={e => setStatus(e.target.value as TutoringSchedule['status'])}
                    className="w-full min-h-[46px] sm:min-h-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-50 dark:focus:ring-amber-900/40 cursor-pointer"
                  >
                    <option value="Agendado">Agendado</option>
                    <option value="Realizado">Realizado</option>
                    <option value="Cancelado">Cancelado</option>
                    <option value="Reagendado">Reagendado</option>
                  </select>
                </div>
              </div>

              {/* Recorrência (apenas para novos agendamentos) */}
              {!editingSchedule && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-3">
                  <div className={cn("grid gap-3", isMobileLayout ? "grid-cols-1" : "grid-cols-2")}>
                    <div className="space-y-1">
                      <label className="text-[9px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Repeat size={11} /> Repetição / Recorrência
                      </label>
                      <select
                        value={recurrenceRule}
                        onChange={(e) => setRecurrenceRule(e.target.value as RecurrenceFrequency)}
                        className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-100 outline-none focus:border-amber-500 cursor-pointer"
                      >
                        <option value="none">Atendimento único</option>
                        <option value="weekly">Semanal</option>
                        <option value="biweekly">Quinzenal</option>
                        <option value="monthly">Mensal</option>
                      </select>
                    </div>

                    {recurrenceRule !== 'none' && (
                      <div className="space-y-1">
                        <label className="text-[9px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Quantidade de sessões
                        </label>
                        <select
                          value={recurrenceCount}
                          onChange={(e) => setRecurrenceCount(Number(e.target.value))}
                          className="w-full min-h-[44px] sm:min-h-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-100 outline-none focus:border-amber-500 cursor-pointer tabular-nums"
                        >
                          {[2, 3, 4, 5, 6, 8, 10, 12].map((num) => (
                            <option key={num} value={num}>
                              {num} atendimentos
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {recurrenceRule !== 'none' && recurringPreview.length > 0 && (
                    <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-700 pt-2.5">
                      <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        Prévia das datas (pula sábados, domingos, feriados SP e conflitos):
                      </p>
                      <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                        {recurringPreview.map((slot) => (
                          <div
                            key={slot.occurrenceIndex}
                            className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] tabular-nums"
                          >
                            <span className="font-bold text-slate-800 dark:text-slate-100">
                              #{slot.occurrenceIndex} · {safeFormatDate(slot.date, 'dd/MM/yyyy')} ({slot.startTime}–{slot.endTime})
                            </span>
                            <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 truncate">
                              {slot.adjustedForHolidayOrWeekend
                                ? 'Ajustado p/ dia letivo'
                                : slot.adjustedForConflict
                                ? 'Horário livre sugerido'
                                : 'Livre'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Pauta / Objetivo Principal */}
              <div className="space-y-1">
                <label className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Pauta / Objetivo Principal
                </label>
                <textarea
                  value={agenda}
                  onChange={e => setAgenda(e.target.value)}
                  placeholder="Anotações prévias sobre o foco da conversa..."
                  rows={3}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-base sm:text-xs font-medium text-slate-700 dark:text-slate-100 outline-none transition-all focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-50 dark:focus:ring-amber-900/40 resize-none placeholder:text-slate-300 dark:placeholder:text-slate-600"
                />
              </div>

              {/* Action buttons */}
              <div className={cn("pt-3 flex gap-3", isMobileLayout && "flex-col-reverse")}>
                <button 
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="flex-1 min-h-[46px] sm:min-h-0 py-3 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button 
                  type="submit"
                  disabled={submitting || selectedDateAvailability.unavailable}
                  className={cn(
                    "flex-1 min-h-[46px] sm:min-h-0 py-3 font-bold rounded-xl text-xs transition-all flex justify-center items-center shadow-lg",
                    selectedDateAvailability.unavailable
                      ? "bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed shadow-none"
                      : "bg-amber-600 hover:bg-amber-700 text-white shadow-amber-100 dark:shadow-none cursor-pointer"
                  )}
                >
                  {submitting
                    ? 'Salvando...'
                    : selectedDateAvailability.unavailable
                    ? 'Data Indisponível'
                    : !editingSchedule && recurrenceRule !== 'none'
                    ? `Agendar Série (${recurrenceCount}x)`
                    : 'Salvar Agendamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: FERIADOS DO CALENDÁRIO ESCOLAR SP (API Sincronizada) */}
      {showHolidaysModal && (
        <div className={cn(
          "fixed inset-0 bg-slate-900/60 dark:bg-slate-950/75 z-50 flex justify-center backdrop-blur-sm overflow-y-auto",
          isMobileLayout ? "items-end p-0" : "items-center p-4"
        )}>
          <div className={cn(
            "bg-white dark:bg-slate-900 w-full shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden text-slate-800 dark:text-slate-100 flex flex-col",
            isMobileLayout ? "rounded-t-3xl max-h-[92dvh]" : "rounded-3xl max-w-lg my-auto"
          )}>
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-800 text-white p-5 sm:p-6 flex justify-between items-start shrink-0">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-xs text-[9px] font-black uppercase tracking-wider mb-2 border border-white/20">
                  <ShieldAlert size={11} className="text-blue-200" />
                  <span>Sincronizado via API • SEDUC-SP & BrasilAPI</span>
                </div>
                <h3 className="text-lg font-black tracking-tight">
                  Calendário Escolar do Estado de SP
                </h3>
                <p className="text-xs text-blue-100 font-medium mt-0.5">
                  Feriados nacionais e estaduais preenchidos automaticamente como indisponíveis
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setShowHolidaysModal(false)}
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 hover:bg-white/20 rounded-lg text-white transition-all cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            <div className={cn("p-5 sm:p-6 space-y-5 overflow-y-auto", isMobileLayout ? "flex-1 pb-safe" : "max-h-[75vh]")}>
              {/* Resumo do Mês Atual */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex justify-between items-center">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Feriados em {format(currentDate, 'MMMM yyyy', { locale: ptBR })}
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 text-[10px] font-black">
                    {monthHolidays.length} no mês
                  </span>
                </div>

                {monthHolidays.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium italic py-2">
                    Nenhum feriado nacional ou estadual previsto neste mês. Todos os dias úteis (Seg-Sex) são letivos e disponíveis para registros de tutoria.
                  </p>
                ) : (
                  <div className="space-y-2 pt-1">
                    {monthHolidays.map((h) => {
                      const dateObj = new Date(`${h.date}T12:00:00`);
                      const dayOfWeekFormatted = format(dateObj, 'EEEE', { locale: ptBR });
                      const dayFormatted = format(dateObj, "dd/MM/yyyy");

                      return (
                        <div 
                          key={h.date}
                          className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xs"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 flex flex-col items-center justify-center font-black text-xs shrink-0">
                              <span>{h.date.slice(8, 10)}</span>
                            </div>
                            <div>
                              <p className="text-xs font-black text-slate-900 dark:text-slate-100 leading-tight">{h.name}</p>
                              <p className="text-[10px] text-slate-400 dark:text-slate-500 capitalize font-medium">{dayOfWeekFormatted} ({dayFormatted})</p>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className={cn(
                              "px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider",
                              h.type === 'estadual_sp' 
                                ? "bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300" 
                                : h.type === 'escolar_sp'
                                ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                                : "bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300"
                            )}>
                              {h.type === 'estadual_sp' ? 'Estadual SP' : h.type === 'escolar_sp' ? 'Recesso SP' : 'Nacional'}
                            </span>
                            <span className="text-[8px] font-black uppercase text-rose-600 dark:text-rose-400 flex items-center gap-0.5">
                              <Ban size={8} /> Bloqueado
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Informações Oficiais do Calendário Escolar SP */}
              <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-black text-amber-900 dark:text-amber-300">
                  <Info size={15} className="text-amber-600 dark:text-amber-400" />
                  <span>Regras do Calendário Escolar de São Paulo</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-[11px] font-medium text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                  <li><strong>Dias Letivos:</strong> Apenas de segunda a sexta-feira, excluindo feriados e recessos oficiais.</li>
                  <li><strong>Feriados Estaduais de SP:</strong> Inclui o feriado de 9 de Julho (Revolução Constitucionalista de 1932 - Lei Estadual nº 9.497/1997) e 20 de Novembro (Consciência Negra).</li>
                  <li><strong>Recessos Oficiais:</strong> Dia do Professor (15 de Outubro), Carnaval e recessos homologados pela SEDUC-SP são preenchidos automaticamente.</li>
                  <li><strong>Bloqueio de Registros:</strong> O sistema impede a criação manual ou em lote de agendamentos nessas datas para manter os registros estritamente em conformidade escolar.</li>
                </ul>
              </div>

              {/* Status de Sincronização e Ação de Atualização */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold">
                  Última sincronização: {lastApiSyncTime || 'Inicializada automaticamente'}
                </span>
                <div className={cn("flex items-center gap-2 w-full sm:w-auto", isMobileLayout && "flex-col")}>
                  <button
                    type="button"
                    onClick={() => {
                      loadHolidays(currentDate.getFullYear(), true);
                      showFeedback('success', 'Feriados do Calendário Escolar SP atualizados com a API!');
                    }}
                    disabled={isLoadingHolidays}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw size={13} className={isLoadingHolidays ? "animate-spin text-blue-600 dark:text-blue-400" : ""} />
                    Sincronizar Novamente
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHolidaysModal(false)}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer"
                  >
                    Entendido
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {whatsAppScheduleTarget && (() => {
        const matchedStudent = students.find((s) => s.id === whatsAppScheduleTarget.studentId);
        if (!matchedStudent) return null;
        return (
          <WhatsAppMessageModal
            isOpen={Boolean(whatsAppScheduleTarget)}
            onClose={() => setWhatsAppScheduleTarget(null)}
            student={matchedStudent}
            nextSchedule={whatsAppScheduleTarget}
            defaultTemplate="lembrete"
          />
        );
      })()}
    </div>
  );
};
