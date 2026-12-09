import React, { useState, useEffect, useMemo } from 'react';
import { collection, doc, query, where } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { safeGetDocs, safeSetDoc, onSyncCompleted } from '../lib/offlineSync';
import { TutoringSchedule } from '../types';
import { AlertTriangle, RefreshCw, Ban, Sparkles, Clock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { safeFormatDate, cn } from '../lib/utils';
import {
  fetchSPCalendarHolidays,
  isDateUnavailableForTutoring,
  findTimeConflictsForSlot,
  findNextFreeRescheduleSlot,
  CalendarHoliday
} from '../lib/spSchoolCalendarApi';

interface PendingRescheduleAlertsProps {
  onRescheduled?: () => void;
}

export const PendingRescheduleAlerts: React.FC<PendingRescheduleAlertsProps> = ({ onRescheduled }) => {
  const [pendingSchedules, setPendingSchedules] = useState<TutoringSchedule[]>([]);
  const [tutorSchedules, setTutorSchedules] = useState<TutoringSchedule[]>([]);
  const [spHolidays, setSpHolidays] = useState<Record<string, CalendarHoliday>>({});
  const [expandingId, setExpandingId] = useState<string | null>(null);

  // Form states
  const [newDate, setNewDate] = useState('');
  const [newStartTime, setNewStartTime] = useState('09:00');
  const [newEndTime, setNewEndTime] = useState('09:30');
  const [newAgenda, setNewAgenda] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const currentUserId = auth.currentUser?.uid || '';

  const fetchPending = async () => {
    if (!currentUserId) return;
    try {
      const currentYear = new Date().getFullYear();
      const [snap, hCurrent, hNext] = await Promise.all([
        safeGetDocs(query(collection(db, 'schedules'), where('tutorId', '==', currentUserId))),
        fetchSPCalendarHolidays(currentYear),
        fetchSPCalendarHolidays(currentYear + 1)
      ]);
      setSpHolidays({ ...hCurrent, ...hNext });

      const list = snap.docs.map(d => d.data() as TutoringSchedule);
      const mySchedules = list.filter(s => s.tutorId === currentUserId);
      setTutorSchedules(mySchedules);
      setPendingSchedules(mySchedules.filter(s => s.status === 'Pendente de Reagendamento'));
    } catch (e) {
      console.error("Error fetching pending reschedules:", e);
    }
  };

  useEffect(() => {
    fetchPending();
  }, [currentUserId]);

  useEffect(() => {
    return onSyncCompleted(() => {
      fetchPending();
    });
  }, [currentUserId]);

  const applySmartSuggestion = (sched: TutoringSchedule) => {
    const slot = findNextFreeRescheduleSlot({
      schedules: tutorSchedules,
      excludeScheduleId: sched.id,
      preferredStartTime: sched.startTime || '09:00',
      preferredEndTime: sched.endTime || '09:30',
      holidaysMap: spHolidays
    });
    setNewDate(slot.date);
    setNewStartTime(slot.startTime);
    setNewEndTime(slot.endTime);
    setFormError(null);
  };

  const handleExpand = (sched: TutoringSchedule) => {
    setExpandingId(sched.id);
    setNewAgenda(sched.agenda || '');
    applySmartSuggestion(sched);
  };

  const selectedAvailability = useMemo(() => {
    if (!newDate) return { unavailable: false };
    return isDateUnavailableForTutoring(newDate, spHolidays);
  }, [newDate, spHolidays]);

  const timeConflicts = useMemo(() => {
    if (!expandingId || !newDate || !newStartTime || !newEndTime) return [];
    return findTimeConflictsForSlot(tutorSchedules, newDate, newStartTime, newEndTime, expandingId);
  }, [tutorSchedules, expandingId, newDate, newStartTime, newEndTime]);

  const handleSaveReschedule = async (sched: TutoringSchedule) => {
    setFormError(null);
    if (!newDate || !newStartTime || !newEndTime) {
      setFormError("Por favor, preencha a data e os horários.");
      return;
    }
    if (newEndTime <= newStartTime) {
      setFormError("O horário de término deve ser posterior ao de início.");
      return;
    }
    const avail = isDateUnavailableForTutoring(newDate, spHolidays);
    if (avail.unavailable) {
      setFormError(`Data indisponível (${avail.reason}). Selecione um dia letivo.`);
      return;
    }

    setSubmitting(true);
    try {
      const updated = {
        ...sched,
        date: newDate,
        startTime: newStartTime,
        endTime: newEndTime,
        agenda: newAgenda.trim(),
        status: 'Reagendado' as const,
        updatedAt: new Date().toISOString()
      };
      await safeSetDoc(doc(db, 'schedules', sched.id), updated, undefined, `Reagendamento (${sched.studentName})`);
      setExpandingId(null);
      await fetchPending();
      if (onRescheduled) {
        onRescheduled();
      }
    } catch (e) {
      console.error("Error saving rescheduled appointment:", e);
      setFormError("Erro ao salvar reagendamento. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  if (pendingSchedules.length === 0) return null;

  return (
    <div className="w-full max-w-xl space-y-3 mt-6" id="pending-reschedule-alerts-root">
      <div className="flex items-center gap-2 mb-1 px-1">
        <AlertTriangle size={16} className="text-amber-500 animate-bounce" />
        <h4 className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">Reagendamentos Pendentes</h4>
        <span className="bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] font-black px-2 py-0.5 rounded-full">
          {pendingSchedules.length}
        </span>
      </div>

      <AnimatePresence>
        {pendingSchedules.map((sched) => (
          <motion.div
            key={sched.id}
            initial={{ opacity: 0, height: 0, y: -10 }}
            animate={{ opacity: 1, height: 'auto', y: 0 }}
            exit={{ opacity: 0, height: 0, y: 10 }}
            className="bg-amber-50/55 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/70 p-4 rounded-2xl shadow-sm text-slate-800 dark:text-slate-100 relative overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 rounded-xl flex items-center justify-center font-black text-xs shrink-0 mt-0.5">
                  {sched.studentName.split(' ').map(n=>n[0]).join('').slice(0,2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h5 className="text-xs font-black text-slate-800 dark:text-slate-100 leading-tight">Reagendar: {sched.studentName}</h5>
                  <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 mt-0.5 uppercase">
                    {sched.studentClass} • Originalmente {safeFormatDate(sched.date, "dd/MM/yyyy")}
                  </p>
                </div>
              </div>

              {expandingId !== sched.id && (
                <button
                  onClick={() => handleExpand(sched)}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-black uppercase flex items-center gap-1 shadow-sm transition-colors cursor-pointer"
                >
                  <RefreshCw size={10} />
                  Reagendar
                </button>
              )}
            </div>

            {expandingId === sched.id && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="mt-4 pt-4 border-t border-amber-200/50 dark:border-amber-800/50 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[9px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Sugestão em dia letivo livre
                  </span>
                  <button
                    type="button"
                    onClick={() => applySmartSuggestion(sched)}
                    className="inline-flex items-center gap-1 text-[9px] font-black uppercase text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-200 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 px-2 py-1 rounded-lg border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                  >
                    <Sparkles size={10} /> Sugerir Horário Livre
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500">Nova Data</label>
                    <input
                      type="date"
                      value={newDate}
                      onChange={e => {
                        setNewDate(e.target.value);
                        setFormError(null);
                      }}
                      className={cn(
                        "w-full px-3 py-2 rounded-xl border bg-white dark:bg-slate-800 text-xs font-bold outline-none focus:ring-2",
                        selectedAvailability.unavailable
                          ? "border-rose-400 dark:border-rose-700 bg-rose-50/40 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 focus:ring-rose-200 dark:focus:ring-rose-900/40"
                          : "border-amber-200 dark:border-amber-800 text-slate-700 dark:text-slate-200 focus:ring-amber-200 dark:focus:ring-amber-900/40"
                      )}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500">Início</label>
                    <input
                      type="time"
                      value={newStartTime}
                      onChange={e => {
                        setNewStartTime(e.target.value);
                        setFormError(null);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-amber-200 dark:focus:ring-amber-900/40 outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500">Fim</label>
                    <input
                      type="time"
                      value={newEndTime}
                      onChange={e => {
                        setNewEndTime(e.target.value);
                        setFormError(null);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-amber-200 dark:focus:ring-amber-900/40 outline-none"
                    />
                  </div>
                </div>

                {selectedAvailability.unavailable && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-[11px] flex items-start gap-2">
                    <Ban size={14} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-black leading-tight">Data indisponível para atendimento</p>
                      <p className="text-[10px] font-semibold mt-0.5">{selectedAvailability.reason}</p>
                    </div>
                  </div>
                )}

                {!selectedAvailability.unavailable && timeConflicts.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200 text-[11px] flex items-start gap-2">
                    <Clock size={14} className="text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-black leading-tight">Conflito de horário detectado</p>
                      <p className="text-[10px] font-semibold mt-0.5">
                        Já existe atendimento com {timeConflicts.map(c => `${c.studentName} (${c.startTime}-${c.endTime})`).join(', ')}.
                      </p>
                    </div>
                  </div>
                )}

                {formError && (
                  <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 rounded-xl">
                    {formError}
                  </p>
                )}

                <div className="space-y-1">
                  <label className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500">Pauta/Objetivo</label>
                  <input
                    type="text"
                    value={newAgenda}
                    onChange={e => setNewAgenda(e.target.value)}
                    placeholder="Alinhamento de notas, conversa..."
                    className="w-full px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-amber-200 dark:focus:ring-amber-900/40 outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setExpandingId(null)}
                    className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[10px] font-black uppercase cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={submitting || selectedAvailability.unavailable}
                    onClick={() => handleSaveReschedule(sched)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-[10px] font-black uppercase shadow-sm flex items-center gap-1 transition-colors",
                      selectedAvailability.unavailable
                        ? "bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed shadow-none"
                        : "bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                    )}
                  >
                    {selectedAvailability.unavailable ? 'Data Indisponível' : 'Confirmar'}
                  </button>
                </div>
              </motion.div>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

