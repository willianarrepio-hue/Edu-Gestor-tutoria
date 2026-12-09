import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Calendar, Check, X, AlertTriangle, AlertCircle, ChevronLeft, ChevronRight, 
  Sparkles, Clock, CheckCircle2, XCircle, Info, ShieldAlert, Award
} from 'lucide-react';
import { Student, WeeklyAttendanceRecord, WeeklyAttendanceDay } from '../types';
import { getSPWeekSummary, WeekCalendarSummary, formatDateToISO } from '../lib/spSchoolCalendar';
import { addWeeks, subWeeks, parseISO } from 'date-fns';
import { cn } from '../lib/utils';

interface WeeklyAttendanceModalProps {
  isOpen: boolean;
  student: Student;
  existingRecord?: WeeklyAttendanceRecord;
  allWeeklyRecords?: Record<string, WeeklyAttendanceRecord>;
  onClose: () => void;
  onSave: (record: WeeklyAttendanceRecord, newAttendancePct: number) => Promise<void>;
  isReadOnly?: boolean;
}

export const WeeklyAttendanceModal: React.FC<WeeklyAttendanceModalProps> = ({
  isOpen,
  student,
  existingRecord,
  allWeeklyRecords = {},
  onClose,
  onSave,
  isReadOnly = false,
}) => {
  const [currentWeekDate, setCurrentWeekDate] = useState<Date>(new Date());
  const [attendanceDays, setAttendanceDays] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Compute SP School Week summary for current selected week
  const weekSummary: WeekCalendarSummary = useMemo(() => {
    return getSPWeekSummary(currentWeekDate);
  }, [currentWeekDate]);

  // When weekSummary changes or modal opens, initialize days from existing record or defaults
  useEffect(() => {
    if (!isOpen) return;

    const recordForThisWeek = allWeeklyRecords[weekSummary.weekKey] || (existingRecord?.weekKey === weekSummary.weekKey ? existingRecord : undefined);

    const initialAttendance: Record<string, boolean> = {};
    weekSummary.days.forEach(day => {
      if (day.isSchoolDay) {
        if (recordForThisWeek?.days && recordForThisWeek.days[day.dateStr] !== undefined) {
          initialAttendance[day.dateStr] = recordForThisWeek.days[day.dateStr].attended;
        } else {
          // Default: present if not yet answered, or false if preferred.
          // In education management, default to true (present) makes quick confirmation effortless
          initialAttendance[day.dateStr] = true;
        }
      }
    });

    setAttendanceDays(initialAttendance);
    setNotes(recordForThisWeek?.notes || '');
    setErrorMessage(null);
  }, [isOpen, weekSummary, allWeeklyRecords, existingRecord]);

  // Count attended school days
  const attendedCount = useMemo(() => {
    let count = 0;
    weekSummary.days.forEach(d => {
      if (d.isSchoolDay && attendanceDays[d.dateStr]) {
        count++;
      }
    });
    return count;
  }, [weekSummary, attendanceDays]);

  const schoolDaysCount = weekSummary.totalSchoolDays;

  // Real-time calculation of new overall percentage
  const projectedOverallPct = useMemo(() => {
    let totalSchool = 0;
    let totalAttended = 0;

    // Sum other recorded weeks
    Object.entries(allWeeklyRecords).forEach(([key, rec]) => {
      const typedRec = rec as WeeklyAttendanceRecord | undefined;
      if (key !== weekSummary.weekKey && typedRec) {
        totalSchool += typedRec.schoolDaysCount ?? 0;
        totalAttended += typedRec.attendedDaysCount ?? 0;
      }
    });

    // Add this week
    totalSchool += schoolDaysCount;
    totalAttended += attendedCount;

    if (totalSchool === 0) return 100;
    return Math.round((totalAttended / totalSchool) * 100);
  }, [allWeeklyRecords, weekSummary.weekKey, schoolDaysCount, attendedCount]);

  // Weekly alert: Attended < 3 school days in the week
  const isWeeklyCritical = attendedCount < 3;
  // Overall alert: Projected attendance < 80%
  const isOverallCritical = projectedOverallPct < 80;

  const handleToggleDay = (dateStr: string) => {
    if (isReadOnly) return;
    setAttendanceDays(prev => ({
      ...prev,
      [dateStr]: !prev[dateStr]
    }));
  };

  const handleMarkAll = (attended: boolean) => {
    if (isReadOnly) return;
    const updated: Record<string, boolean> = {};
    weekSummary.days.forEach(d => {
      if (d.isSchoolDay) {
        updated[d.dateStr] = attended;
      }
    });
    setAttendanceDays(updated);
  };

  const handlePrevWeek = () => {
    setCurrentWeekDate(prev => subWeeks(prev, 1));
  };

  const handleNextWeek = () => {
    setCurrentWeekDate(prev => addWeeks(prev, 1));
  };

  const handleCurrentWeek = () => {
    setCurrentWeekDate(new Date());
  };

  const handleSave = async () => {
    if (isReadOnly) return;
    setIsSaving(true);
    setErrorMessage(null);

    try {
      const daysMap: Record<string, WeeklyAttendanceDay> = {};
      weekSummary.days.forEach(d => {
        daysMap[d.dateStr] = {
          dateStr: d.dateStr,
          attended: d.isSchoolDay ? Boolean(attendanceDays[d.dateStr]) : false,
          isHoliday: d.isHoliday,
          holidayName: d.holidayName
        };
      });

      const record: WeeklyAttendanceRecord = {
        weekKey: weekSummary.weekKey,
        startDate: weekSummary.startDateStr,
        endDate: weekSummary.endDateStr,
        schoolDaysCount,
        attendedDaysCount: attendedCount,
        days: daysMap,
        notes: notes.trim() || undefined,
        recordedAt: new Date().toISOString()
      };

      await onSave(record, projectedOverallPct);
      onClose();
    } catch (err) {
      console.error('Erro ao salvar presença semanal:', err);
      setErrorMessage(err instanceof Error ? err.message : 'Falha ao salvar registro de frequência.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-auto"
      >
        {/* Header com identificação do aluno e Calendário SP */}
        <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-800 p-5 sm:p-6 text-white relative">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-xs text-[10px] font-black uppercase tracking-wider mb-2 border border-white/20">
                <Calendar size={12} className="text-blue-200" />
                <span>Calendário Escolar de São Paulo</span>
              </div>
              <h2 className="text-lg sm:text-xl font-black tracking-tight">
                Foi visto na escola na semana?
              </h2>
              <p className="text-xs text-blue-100 font-medium mt-0.5">
                Estudante: <strong className="text-white">{student.name}</strong> • Turma: {student.class}
              </p>
            </div>
            <button
              onClick={onClose}
              disabled={isSaving}
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              aria-label="Fechar"
            >
              <X size={18} />
            </button>
          </div>

          {/* Navegação entre semanas */}
          <div className="mt-4 flex items-center justify-between bg-black/20 backdrop-blur-xs rounded-2xl p-1.5 border border-white/10 text-xs">
            <button
              type="button"
              onClick={handlePrevWeek}
              className="p-1.5 hover:bg-white/15 rounded-xl transition-all cursor-pointer flex items-center gap-1 text-[11px] font-bold"
              title="Semana anterior"
            >
              <ChevronLeft size={16} />
              <span className="hidden sm:inline">Anterior</span>
            </button>

            <div className="flex items-center gap-2">
              <span className="font-black text-xs sm:text-sm text-center">
                {weekSummary.weekLabel}
              </span>
              <button
                type="button"
                onClick={handleCurrentWeek}
                className="px-2 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 text-[9px] font-black uppercase tracking-widest transition-colors cursor-pointer"
              >
                Atual
              </button>
            </div>

            <button
              type="button"
              onClick={handleNextWeek}
              className="p-1.5 hover:bg-white/15 rounded-xl transition-all cursor-pointer flex items-center gap-1 text-[11px] font-bold"
              title="Próxima semana"
            >
              <span className="hidden sm:inline">Próxima</span>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        {/* Corpo do Pop-up */}
        <div className="p-5 sm:p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* Botões de Ação Rápida */}
          {!isReadOnly && (
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Ações Rápidas
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleMarkAll(true)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider transition-colors border border-emerald-200 dark:border-emerald-800 cursor-pointer"
                >
                  ✓ Presente todos os dias
                </button>
                <button
                  type="button"
                  onClick={() => handleMarkAll(false)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-black uppercase tracking-wider transition-colors border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  ✕ Ausente em todos
                </button>
              </div>
            </div>
          )}

          {/* Checklist de Segunda a Sexta */}
          <div className="space-y-2">
            {weekSummary.days.map((day) => {
              const isChecked = Boolean(attendanceDays[day.dateStr]);

              if (day.isHoliday) {
                return (
                  <div
                    key={day.dateStr}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/70 text-slate-700 dark:text-slate-200"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 flex flex-col items-center justify-center font-black text-xs shrink-0">
                        <span>{day.dayShortName}</span>
                        <span className="text-[9px] font-bold text-indigo-500 dark:text-indigo-400">{day.dateStr.slice(8, 10)}</span>
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs font-black text-slate-800 dark:text-slate-100">{day.dayName}</p>
                          <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wide bg-indigo-200/70 dark:bg-indigo-900/70 text-indigo-800 dark:text-indigo-200">
                            {day.holidayType === 'estadual_sp' ? 'Feriado SP' : 'Feriado / Recesso'}
                          </span>
                        </div>
                        <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">
                          {day.holidayName}
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold text-slate-400 dark:text-slate-300 bg-white/80 dark:bg-slate-800 px-2 py-1 rounded-lg border border-indigo-100 dark:border-indigo-900 shrink-0">
                      Não Letivo
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={day.dateStr}
                  onClick={() => handleToggleDay(day.dateStr)}
                  className={cn(
                    "flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer select-none",
                    isChecked
                      ? "bg-emerald-50/70 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-800 shadow-xs ring-1 ring-emerald-200/50 dark:ring-emerald-900/40"
                      : "bg-rose-50/60 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800 hover:bg-rose-50/90 dark:hover:bg-rose-950/50"
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={cn(
                      "w-10 h-10 rounded-xl flex flex-col items-center justify-center font-black text-xs shrink-0 transition-colors",
                      isChecked ? "bg-emerald-600 text-white" : "bg-rose-600 text-white"
                    )}>
                      <span>{day.dayShortName}</span>
                      <span className="text-[9px] font-bold opacity-80">{day.dateStr.slice(8, 10)}</span>
                    </div>

                    <div className="min-w-0">
                      <p className="text-xs font-black text-slate-800 dark:text-slate-100">
                        {day.dayName}
                        <span className="text-slate-400 dark:text-slate-500 font-normal ml-1.5 text-[11px]">
                          ({day.dateStr.slice(8, 10)}/{day.dateStr.slice(5, 7)})
                        </span>
                      </p>
                      <p className={cn(
                        "text-[11px] font-bold mt-0.5",
                        isChecked ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                      )}>
                        {isChecked ? "✓ Visto na escola" : "✕ Não foi visto na escola"}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 pl-2">
                    <button
                      type="button"
                      disabled={isReadOnly}
                      className={cn(
                        "w-8 h-8 rounded-xl flex items-center justify-center transition-all",
                        isChecked
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "bg-white dark:bg-slate-800 text-rose-500 dark:text-rose-400 border border-rose-300 dark:border-rose-700"
                      )}
                    >
                      {isChecked ? <Check size={18} strokeWidth={3} /> : <X size={18} strokeWidth={3} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Resumo da Frequência na Semana e Alertas */}
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-600 dark:text-slate-300">Presença nesta semana:</span>
              <span className="font-black text-slate-800 dark:text-slate-100">
                <strong className={cn(
                  "text-sm font-black",
                  isWeeklyCritical ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"
                )}>
                  {attendedCount}
                </strong> de {schoolDaysCount} dias letivos
              </span>
            </div>

            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200/60 dark:border-slate-700">
              <span className="font-bold text-slate-600 dark:text-slate-300">Frequência geral projetada:</span>
              <span className={cn(
                "font-black text-sm",
                isOverallCritical ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"
              )}>
                {projectedOverallPct}%
                <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 ml-1">
                  (Meta: 80%)
                </span>
              </span>
            </div>

            {/* ALERTA 1: Menos de 3 dias na semana */}
            {isWeeklyCritical && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 bg-amber-50 dark:bg-amber-950/50 rounded-xl border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-amber-900 dark:text-amber-200"
              >
                <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <p className="font-black uppercase tracking-tight text-[11px] text-amber-800 dark:text-amber-300">
                    Alerta de Infrequência Semanal Crítica
                  </p>
                  <p className="font-semibold text-amber-700 dark:text-amber-200 mt-0.5 leading-relaxed">
                    O aluno foi visto menos de 3 dias na semana ({attendedCount} dia{attendedCount !== 1 ? 's' : ''}). Comunique a coordenação e faça contato com a família.
                  </p>
                </div>
              </motion.div>
            )}

            {/* ALERTA 2: Frequência geral abaixo de 80% */}
            {isOverallCritical && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 bg-rose-50 dark:bg-rose-950/50 rounded-xl border border-rose-300 dark:border-rose-800 flex items-start gap-2.5 text-rose-900 dark:text-rose-200"
              >
                <ShieldAlert size={18} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <p className="font-black uppercase tracking-tight text-[11px] text-rose-800 dark:text-rose-300">
                    Alerta Crítico: Frequência Geral Abaixo de 80%
                  </p>
                  <p className="font-semibold text-rose-700 dark:text-rose-200 mt-0.5 leading-relaxed">
                    Frequência acumulada em {projectedOverallPct}%. A taxa mínima recomendada pela escola e pela legislação é de 80% (mínimo legal LDB 75%).
                  </p>
                </div>
              </motion.div>
            )}
          </div>

          {/* Campo Opcional de Anotação/Justificativa */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Observações / Justificativas da Semana (Opcional)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isReadOnly}
              placeholder="Ex: Aluno apresentou atestado médico na quarta-feira; família avisou sobre compromisso..."
              rows={2}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs font-medium text-slate-700 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-none transition-all"
            />
          </div>

          {errorMessage && (
            <p className="p-3 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              {errorMessage}
            </p>
          )}
        </div>

        {/* Rodapé de Ações */}
        <div className="p-4 sm:p-5 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Fechar
          </button>

          {!isReadOnly && (
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md hover:shadow-lg transition-all active:scale-95 flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Check size={16} strokeWidth={3} />
                  <span>Salvar Presença da Semana</span>
                </>
              )}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
