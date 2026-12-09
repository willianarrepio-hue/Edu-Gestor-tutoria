import React, { useState, useEffect, useMemo } from 'react';
import { collection, doc, query, where } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { safeGetDocs, safeGetDoc, safeSetDoc } from '../lib/offlineSync';
import { Student, TutoringSchedule } from '../types';
import { Calendar, Clock, Check, X, AlertTriangle, AlertCircle, CalendarRange, User, RefreshCw, Ban, Sparkles } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { safeFormatDate, cn } from '../lib/utils';
import {
  fetchSPCalendarHolidays,
  isDateUnavailableForTutoring,
  findTimeConflictsForSlot,
  findNextFreeRescheduleSlot,
  CalendarHoliday
} from '../lib/spSchoolCalendarApi';

interface CheckInManagerProps {
  onSelectStudent: (student: Student, tab: 'perfil' | 'tutoria' | 'academico') => void;
  onRefresh: () => void;
  forceOpenSignal?: number;
}

export const CheckInManager: React.FC<CheckInManagerProps> = ({
  onSelectStudent,
  onRefresh,
  forceOpenSignal = 0
}) => {
  const [pendingSchedules, setPendingSchedules] = useState<TutoringSchedule[]>([]);
  const [tutorSchedules, setTutorSchedules] = useState<TutoringSchedule[]>([]);
  const [spHolidays, setSpHolidays] = useState<Record<string, CalendarHoliday>>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [modalState, setModalState] = useState<'checkin' | 'reschedule_prompt' | 'reschedule_form'>('checkin');
  const [loading, setLoading] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);

  // Reschedule Form Fields
  const [newDate, setNewDate] = useState('');
  const [newStartTime, setNewStartTime] = useState('09:00');
  const [newEndTime, setNewEndTime] = useState('09:30');
  const [newAgenda, setNewAgenda] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const currentUserId = auth.currentUser?.uid || '';

  const currentSchedule = pendingSchedules[currentIndex] || null;

  const applySmartSuggestion = (
    targetSchedule: TutoringSchedule,
    schedulesList: TutoringSchedule[],
    holidaysMap: Record<string, CalendarHoliday>
  ) => {
    const slot = findNextFreeRescheduleSlot({
      schedules: schedulesList,
      excludeScheduleId: targetSchedule.id,
      preferredStartTime: targetSchedule.startTime || '09:00',
      preferredEndTime: targetSchedule.endTime || '09:30',
      holidaysMap
    });
    setNewDate(slot.date);
    setNewStartTime(slot.startTime);
    setNewEndTime(slot.endTime);
    setNewAgenda(targetSchedule.agenda || '');
    setFormError(null);
  };

  useEffect(() => {
    if (!currentUserId) return;

    const fetchPendingSchedules = async () => {
      try {
        const currentYear = new Date().getFullYear();
        const [snap, hCurrent, hNext] = await Promise.all([
          safeGetDocs(query(collection(db, 'schedules'), where('tutorId', '==', currentUserId))),
          fetchSPCalendarHolidays(currentYear),
          fetchSPCalendarHolidays(currentYear + 1)
        ]);

        const mergedHolidays = { ...hCurrent, ...hNext };
        setSpHolidays(mergedHolidays);

        const list = snap.docs.map(d => d.data() as TutoringSchedule);
        const mySchedules = list.filter(s => s.tutorId === currentUserId);
        setTutorSchedules(mySchedules);

        const todayStr = new Date().toISOString().split('T')[0];
        const now = new Date();
        const currentTimeStr = now.toTimeString().slice(0, 5);

        // Filter for active/rescheduled tutorings that have passed or are running right now
        const pending = mySchedules.filter(s => {
          const isScheduled = s.status === 'Agendado' || s.status === 'Reagendado';
          const datePassed = s.date < todayStr;
          const timePassed = s.date === todayStr && currentTimeStr >= s.startTime;
          return isScheduled && (datePassed || timePassed);
        });

        // Sort chronologically (oldest first)
        pending.sort((a, b) => {
          const dComp = a.date.localeCompare(b.date);
          if (dComp !== 0) return dComp;
          return a.startTime.localeCompare(b.startTime);
        });

        setPendingSchedules(pending);
        if (pending.length > 0) {
          applySmartSuggestion(pending[0], mySchedules, mergedHolidays);
        }
      } catch (e) {
        console.error("Error fetching pending schedules for check-in:", e);
      }
    };

    if (forceOpenSignal > 0) {
      setIsDismissed(false);
      setCurrentIndex(0);
      setModalState('checkin');
    }

    fetchPendingSchedules();
  }, [currentUserId, forceOpenSignal]);

  const dateAvailability = useMemo(() => {
    if (!newDate) return { unavailable: false };
    return isDateUnavailableForTutoring(newDate, spHolidays);
  }, [newDate, spHolidays]);

  const timeConflicts = useMemo(() => {
    if (!newDate || !newStartTime || !newEndTime || !currentSchedule) return [];
    return findTimeConflictsForSlot(
      tutorSchedules,
      newDate,
      newStartTime,
      newEndTime,
      currentSchedule.id
    );
  }, [tutorSchedules, newDate, newStartTime, newEndTime, currentSchedule]);

  const dayActiveSchedules = useMemo(() => {
    if (!newDate || !currentSchedule) return [];
    return tutorSchedules
      .filter(
        s =>
          s.id !== currentSchedule.id &&
          s.date === newDate &&
          (s.status === 'Agendado' || s.status === 'Reagendado')
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [tutorSchedules, newDate, currentSchedule]);

  const handleNextOrClose = () => {
    if (currentIndex + 1 < pendingSchedules.length) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setModalState('checkin');
      applySmartSuggestion(pendingSchedules[nextIdx], tutorSchedules, spHolidays);
    } else {
      setPendingSchedules([]);
      onRefresh();
    }
  };

  const handleRegisterPresence = async (status: TutoringSchedule['status']) => {
    if (!currentSchedule) return;
    setLoading(true);

    try {
      if (status === 'Realizado') {
        // Update to Realizado
        const updatedSchedule = {
          ...currentSchedule,
          status: 'Realizado' as const,
          updatedAt: new Date().toISOString()
        };
        await safeSetDoc(
          doc(db, 'schedules', currentSchedule.id),
          updatedSchedule,
          undefined,
          `Check-in (${currentSchedule.studentName})`
        );
        setTutorSchedules(prev => prev.map(s => (s.id === currentSchedule.id ? updatedSchedule : s)));

        // Fetch Student object to trigger redirection
        const studentDoc = await safeGetDoc(doc(db, 'students', currentSchedule.studentId));
        if (studentDoc.exists()) {
          const studentData = { id: studentDoc.id, ...studentDoc.data() } as Student;
          onSelectStudent(studentData, 'tutoria');
        }

        handleNextOrClose();
      } else {
        // Update status to Falta or Não Realizada first
        const updatedSchedule = {
          ...currentSchedule,
          status,
          updatedAt: new Date().toISOString()
        };
        await safeSetDoc(
          doc(db, 'schedules', currentSchedule.id),
          updatedSchedule,
          undefined,
          `Registro de ausência (${currentSchedule.studentName})`
        );
        setTutorSchedules(prev => prev.map(s => (s.id === currentSchedule.id ? updatedSchedule : s)));
        applySmartSuggestion(currentSchedule, tutorSchedules, spHolidays);

        // Move to reschedule prompt
        setModalState('reschedule_prompt');
      }
    } catch (e) {
      console.error("Error updating schedule status:", e);
    } finally {
      setLoading(false);
    }
  };

  const handleRescheduleLater = async () => {
    if (!currentSchedule) return;
    setLoading(true);
    try {
      // Mark as Pendente de Reagendamento
      const updatedSchedule = {
        ...currentSchedule,
        status: 'Pendente de Reagendamento' as const,
        updatedAt: new Date().toISOString()
      };
      await safeSetDoc(
        doc(db, 'schedules', currentSchedule.id),
        updatedSchedule,
        undefined,
        `Reagendamento pendente (${currentSchedule.studentName})`
      );
      setTutorSchedules(prev => prev.map(s => (s.id === currentSchedule.id ? updatedSchedule : s)));
      handleNextOrClose();
    } catch (e) {
      console.error("Error marking reschedule as pending:", e);
    } finally {
      setLoading(false);
    }
  };

  const handleRescheduleNow = async () => {
    if (!currentSchedule) return;
    setFormError(null);
    if (!newDate || !newStartTime || !newEndTime) {
      setFormError("Por favor, preencha a data e os horários de início e término.");
      return;
    }

    if (newEndTime <= newStartTime) {
      setFormError("O horário de término deve ser posterior ao horário de início.");
      return;
    }

    const avail = isDateUnavailableForTutoring(newDate, spHolidays);
    if (avail.unavailable) {
      setFormError(`Data indisponível (${avail.reason}). Escolha um dia letivo.`);
      return;
    }

    setLoading(true);
    try {
      // Update schedule with the new date, times, and set status to 'Reagendado'
      const updatedSchedule = {
        ...currentSchedule,
        date: newDate,
        startTime: newStartTime,
        endTime: newEndTime,
        agenda: newAgenda.trim(),
        status: 'Reagendado' as const,
        updatedAt: new Date().toISOString()
      };
      await safeSetDoc(
        doc(db, 'schedules', currentSchedule.id),
        updatedSchedule,
        undefined,
        `Reagendamento (${currentSchedule.studentName})`
      );
      setTutorSchedules(prev => prev.map(s => (s.id === currentSchedule.id ? updatedSchedule : s)));
      handleNextOrClose();
    } catch (e) {
      console.error("Error rescheduling now:", e);
      setFormError("Erro ao salvar reagendamento. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  if (isDismissed || pendingSchedules.length === 0 || !currentSchedule) return null;

  return (
    <div className="fixed inset-0 bg-slate-900/75 z-50 flex items-center justify-center p-4 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: -20 }}
        className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden text-slate-800 dark:text-slate-100"
      >
        {/* Banner Header */}
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-6 relative">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-200">Acompanhamento e Frequência</p>
          <h3 className="text-xl font-black tracking-tight mt-1 flex items-center gap-2">
            <CalendarRange size={24} className="text-amber-300" />
            Check-in de Atendimento
          </h3>
          <div className="absolute top-5 right-5 flex items-center gap-2">
            <span className="bg-white/10 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-white/10 tabular-nums">
              {currentIndex + 1} de {pendingSchedules.length}
            </span>
            <button
              type="button"
              onClick={() => setIsDismissed(true)}
              className="rounded-lg p-1.5 bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              title="Responder mais tarde"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="p-6">
          <AnimatePresence mode="wait">
            {modalState === 'checkin' && (
              <motion.div
                key="checkin"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-5"
              >
                <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 p-4 rounded-2xl flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 rounded-2xl flex items-center justify-center font-black text-sm shrink-0">
                    {currentSchedule.studentName.split(' ').map(n=>n[0]).join('').slice(0,2).toUpperCase()}
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 leading-tight">{currentSchedule.studentName}</h4>
                    <p className="text-[10px] font-bold text-slate-400 dark:text-slate-400 uppercase mt-0.5">Turma: {currentSchedule.studentClass}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-100 dark:border-slate-700">
                    <p className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 mb-0.5">Data Prevista</p>
                    <p className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                      <Calendar size={12} className="text-blue-500 dark:text-blue-400" />
                      {safeFormatDate(currentSchedule.date, "dd/MM/yyyy")}
                    </p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-100 dark:border-slate-700">
                    <p className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 mb-0.5">Horário Previsto</p>
                    <p className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                      <Clock size={12} className="text-blue-500 dark:text-blue-400" />
                      {currentSchedule.startTime}h - {currentSchedule.endTime}h
                    </p>
                  </div>
                </div>

                {currentSchedule.agenda && (
                  <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-100 dark:border-slate-700 text-xs">
                    <p className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 mb-1">Pauta Original</p>
                    <p className="font-medium italic text-slate-600 dark:text-slate-300 leading-relaxed">"{currentSchedule.agenda}"</p>
                  </div>
                )}

                <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
                  <p className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider text-center mb-4">
                    Como foi a frequência deste atendimento?
                  </p>

                  <div className="flex flex-col gap-2.5">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleRegisterPresence('Realizado')}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-lg shadow-emerald-100 dark:shadow-none flex items-center justify-center gap-2"
                    >
                      <Check size={16} />
                      Presente / Realizado
                    </button>

                    <div className="grid grid-cols-3 gap-2 mt-1.5">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleRegisterPresence('Falta Justificada')}
                        className="py-2 px-1.5 border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer flex flex-col items-center justify-center gap-1 text-center"
                      >
                        <AlertCircle size={14} className="text-amber-600 dark:text-amber-400" />
                        Falta Justificada
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleRegisterPresence('Falta Injustificada')}
                        className="py-2 px-1.5 border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-800 dark:text-rose-300 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer flex flex-col items-center justify-center gap-1 text-center"
                      >
                        <AlertTriangle size={14} className="text-rose-600 dark:text-rose-400" />
                        Falta Injustificada
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleRegisterPresence('Não Realizada por Imprevisto')}
                        className="py-2 px-1.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer flex flex-col items-center justify-center gap-1 text-center"
                      >
                        <X size={14} className="text-slate-500 dark:text-slate-400" />
                        Não Realizada
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {modalState === 'reschedule_prompt' && (
              <motion.div
                key="reschedule_prompt"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-5 text-center py-4"
              >
                <div className="mx-auto w-12 h-12 bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-full flex items-center justify-center mb-2">
                  <AlertCircle size={24} />
                </div>
                <div>
                  <h4 className="text-base font-black text-slate-800 dark:text-slate-100">Atendimento Não Realizado</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mt-2 px-4">
                    O atendimento de <strong>{currentSchedule.studentName}</strong> foi registrado com sucesso. 
                    Deseja reagendar um novo horário agora para garantir o acompanhamento do aluno?
                  </p>
                </div>

                <div className="flex flex-col gap-2 pt-4">
                  <button
                    type="button"
                    onClick={() => setModalState('reschedule_form')}
                    className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-lg shadow-blue-100 dark:shadow-none flex items-center justify-center gap-2"
                  >
                    <RefreshCw size={14} /> Reagendar Agora
                  </button>

                  <button
                    type="button"
                    onClick={handleRescheduleLater}
                    className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
                  >
                    Reagendar Mais Tarde
                  </button>
                </div>
              </motion.div>
            )}

            {modalState === 'reschedule_form' && (
              <motion.div
                key="reschedule_form"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-4"
              >
                <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Calendar size={18} className="text-blue-500 dark:text-blue-400 shrink-0" />
                    <div className="min-w-0">
                      <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase">Definir Novo Horário</h4>
                      <p className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase truncate">{currentSchedule.studentName}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => applySmartSuggestion(currentSchedule, tutorSchedules, spHolidays)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer shrink-0"
                  >
                    <Sparkles size={12} /> Sugerir Livre
                  </button>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Nova Data (Somente Dias Letivos)</label>
                    <input
                      type="date"
                      value={newDate}
                      onChange={e => {
                        setNewDate(e.target.value);
                        setFormError(null);
                      }}
                      className={cn(
                        "w-full px-3.5 py-2.5 rounded-xl border text-xs font-bold focus:ring-4 transition-all outline-none",
                        dateAvailability.unavailable
                          ? "border-rose-400 dark:border-rose-700 bg-rose-50/50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 focus:ring-rose-100 dark:focus:ring-rose-900/40"
                          : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 focus:ring-blue-50 dark:focus:ring-blue-900/40"
                      )}
                    />
                  </div>

                  {dateAvailability.unavailable && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs flex items-start gap-2.5">
                      <Ban size={16} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-black text-[11px] leading-tight">Data indisponível para atendimento</p>
                        <p className="text-[10px] font-bold text-rose-700 dark:text-rose-300 mt-0.5">{dateAvailability.reason}</p>
                      </div>
                    </div>
                  )}

                  {!dateAvailability.unavailable && timeConflicts.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 text-xs flex items-start gap-2.5">
                      <Clock size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-black text-[11px] leading-tight">Conflito de horário detectado</p>
                        <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 mt-0.5">
                          Já existe atendimento marcado com {timeConflicts.map(c => `${c.studentName} (${c.startTime}–${c.endTime})`).join(', ')}.
                        </p>
                      </div>
                    </div>
                  )}

                  {!dateAvailability.unavailable && dayActiveSchedules.length > 0 && timeConflicts.length === 0 && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-600 dark:text-slate-300">
                      <p className="font-black uppercase text-slate-500 dark:text-slate-400 mb-1">
                        Atendimentos já agendados em {safeFormatDate(newDate, "dd/MM")}:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {dayActiveSchedules.map(s => (
                          <span key={s.id} className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200">
                            {s.startTime}–{s.endTime} • {s.studentName.split(' ')[0]}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Hora de Início</label>
                      <input
                        type="time"
                        value={newStartTime}
                        onChange={e => {
                          setNewStartTime(e.target.value);
                          setFormError(null);
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-100 focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 transition-all outline-none bg-white dark:bg-slate-800"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Hora de Término</label>
                      <input
                        type="time"
                        value={newEndTime}
                        onChange={e => {
                          setNewEndTime(e.target.value);
                          setFormError(null);
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-100 focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 transition-all outline-none bg-white dark:bg-slate-800"
                      />
                    </div>
                  </div>

                  {formError && (
                    <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 rounded-xl">
                      {formError}
                    </p>
                  )}

                  <div className="space-y-1">
                    <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Pauta / Objetivo do Atendimento</label>
                    <textarea
                      value={newAgenda}
                      onChange={e => setNewAgenda(e.target.value)}
                      rows={2}
                      placeholder="Ex: Alinhamento de notas, conversa de engajamento..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-100 focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 transition-all outline-none bg-white dark:bg-slate-800 resize-none"
                    />
                  </div>
                </div>

                <div className="flex gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setModalState('reschedule_prompt')}
                    className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold uppercase transition-all cursor-pointer"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    disabled={loading || dateAvailability.unavailable}
                    onClick={handleRescheduleNow}
                    className={cn(
                      "flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-lg",
                      dateAvailability.unavailable
                        ? "bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed shadow-none"
                        : "bg-green-600 hover:bg-green-700 text-white cursor-pointer shadow-green-100 dark:shadow-none"
                    )}
                  >
                    {loading ? 'Salvando...' : dateAvailability.unavailable ? 'Data Indisponível' : 'Confirmar'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
};

