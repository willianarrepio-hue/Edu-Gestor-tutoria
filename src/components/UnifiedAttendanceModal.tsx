import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Calendar, Check, X, AlertTriangle, AlertCircle, ChevronLeft, ChevronRight, 
  Sparkles, CheckCircle2, XCircle, Info, ShieldAlert, Search, Filter, 
  Users, User, CheckCheck, Save, RefreshCw, MessageSquare, ChevronDown, ChevronUp,
  FileCheck2, ShieldCheck, HelpCircle
} from 'lucide-react';
import { doc } from 'firebase/firestore';
import { db, auth, isStudentAssociatedWithUser } from '../lib/firebase';
import { safeGetDoc, safeSetDoc } from '../lib/offlineSync';
import { Student, WeeklyAttendanceRecord, WeeklyAttendanceDay, AcademicTracking } from '../types';
import { getSPWeekSummary, WeekCalendarSummary, formatDateToISO, calculateAttendanceMetrics } from '../lib/spSchoolCalendar';
import { addWeeks, subWeeks, format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { cn } from '../lib/utils';
import { useDeviceMode } from '../contexts/DeviceModeContext';

interface UnifiedAttendanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: Student[];
  initialStudentId?: string;
  onSuccess?: () => void;
  isReadOnly?: boolean;
}

interface StudentWeekState {
  days: Record<string, boolean>; // dateStr -> boolean (attended)
  notes: string;
  isModified: boolean;
  showNotes: boolean;
}

export const UnifiedAttendanceModal: React.FC<UnifiedAttendanceModalProps> = ({
  isOpen,
  onClose,
  students,
  initialStudentId,
  onSuccess,
  isReadOnly = false,
}) => {
  const { isMobileLayout } = useDeviceMode();
  // Navigation: selected week date
  const [currentWeekDate, setCurrentWeekDate] = useState<Date>(new Date());
  
  // Loaded academic tracking data per student: studentId -> AcademicTracking
  const [academicMap, setAcademicMap] = useState<Record<string, AcademicTracking>>({});
  const [loadingAcademic, setLoadingAcademic] = useState<boolean>(true);

  // Editable attendance state per student: studentId -> StudentWeekState
  const [studentStates, setStudentStates] = useState<Record<string, StudentWeekState>>({});

  // Filtering & search
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'alerts' | 'full' | 'unrecorded'>('all');

  // Saving state & feedback
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ current: number; total: number } | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Vincula estritamente os alunos ao e-mail / UID da conta autenticada
  const currentUserEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
  const currentUserUid = auth.currentUser?.uid || '';

  const scopedStudents = useMemo(() => {
    if (!currentUserEmail && !currentUserUid) return [];
    return students.filter((student) =>
      isStudentAssociatedWithUser(student, currentUserEmail, currentUserUid)
    );
  }, [students, currentUserEmail, currentUserUid]);

  // SP School Week summary for selected week
  const weekSummary: WeekCalendarSummary = useMemo(() => {
    return getSPWeekSummary(currentWeekDate);
  }, [currentWeekDate]);

  // Unique classes for filter dropdown
  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    scopedStudents.forEach(s => {
      if (s.class && s.class.trim()) set.add(s.class.trim());
    });
    return Array.from(set).sort();
  }, [scopedStudents]);

  // Load academic/current data for all students when modal opens or students change
  useEffect(() => {
    if (!isOpen) return;
    if (scopedStudents.length === 0) {
      setAcademicMap({});
      setLoadingAcademic(false);
      return;
    }

    let isMounted = true;
    setLoadingAcademic(true);
    setErrorMessage(null);

    const loadAllAcademic = async () => {
      try {
        const promises = scopedStudents.map(async (student) => {
          try {
            const snap = await safeGetDoc(doc(db, `students/${student.id}/academic/current`));
            if (snap.exists()) {
              return { studentId: student.id, data: snap.data() as AcademicTracking };
            }
          } catch (err) {
            console.warn(`Could not load academic tracking for student ${student.id}:`, err);
          }
          return { studentId: student.id, data: { updatedAt: '' } as AcademicTracking };
        });

        const results = await Promise.all(promises);
        if (!isMounted) return;

        const map: Record<string, AcademicTracking> = {};
        results.forEach(res => {
          map[res.studentId] = res.data;
        });

        setAcademicMap(map);
        setLoadingAcademic(false);
      } catch (e) {
        console.error("Error loading academic tracking for students:", e);
        if (isMounted) {
          setLoadingAcademic(false);
          setErrorMessage("Não foi possível carregar os dados de frequência anteriores.");
        }
      }
    };

    loadAllAcademic();

    return () => {
      isMounted = false;
    };
  }, [isOpen, scopedStudents]);

  // Initialize or update student attendance states whenever weekSummary or academicMap updates
  useEffect(() => {
    if (!isOpen) return;

    const newStates: Record<string, StudentWeekState> = {};

    scopedStudents.forEach((student) => {
      const studentAcademic = academicMap[student.id];
      const existingWeekly = studentAcademic?.weeklyRecords?.[weekSummary.weekKey];

      const days: Record<string, boolean> = {};

      weekSummary.days.forEach((day) => {
        if (day.isSchoolDay) {
          if (existingWeekly?.days && existingWeekly.days[day.dateStr] !== undefined) {
            days[day.dateStr] = existingWeekly.days[day.dateStr].attended;
          } else {
            // Default to true (presente) for fast launching
            days[day.dateStr] = true;
          }
        } else {
          // Non-school days (holidays/recess) are always false
          days[day.dateStr] = false;
        }
      });

      newStates[student.id] = {
        days,
        notes: existingWeekly?.notes || '',
        isModified: false,
        showNotes: Boolean(existingWeekly?.notes)
      };
    });

    setStudentStates(newStates);
    setSuccessNotice(null);
  }, [isOpen, weekSummary.weekKey, academicMap, scopedStudents]);

  // Scroll to initialStudentId if provided on open
  useEffect(() => {
    if (isOpen && initialStudentId) {
      setTimeout(() => {
        const el = document.getElementById(`unified-row-${initialStudentId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 300);
    }
  }, [isOpen, initialStudentId, loadingAcademic]);

  // Compute metrics for a specific student given their local attendance state
  const getStudentMetrics = (studentId: string) => {
    const state = studentStates[studentId];
    if (!state) {
      return {
        attendedCount: weekSummary.totalSchoolDays,
        isWeeklyCritical: false,
        projectedOverallPct: 100,
        isOverallCritical: false,
        isRecorded: false
      };
    }

    let attendedCount = 0;
    weekSummary.days.forEach(d => {
      if (d.isSchoolDay && state.days[d.dateStr]) {
        attendedCount++;
      }
    });

    const isWeeklyCritical = attendedCount < 3;

    // Cumulative stats
    const studentAcademic = academicMap[studentId];
    const weeklyRecords = studentAcademic?.weeklyRecords || {};

    let totalSchool = 0;
    let totalAttended = 0;

    Object.entries(weeklyRecords).forEach(([key, value]) => {
      const rec = value as WeeklyAttendanceRecord | undefined;
      if (key !== weekSummary.weekKey && rec) {
        totalSchool += rec.schoolDaysCount ?? 0;
        totalAttended += rec.attendedDaysCount ?? 0;
      }
    });

    totalSchool += weekSummary.totalSchoolDays;
    totalAttended += attendedCount;

    const projectedOverallPct = totalSchool === 0 ? 100 : Math.round((totalAttended / totalSchool) * 100);
    const isOverallCritical = projectedOverallPct < 80;
    const isRecorded = Boolean(studentAcademic?.weeklyRecords?.[weekSummary.weekKey]);

    return {
      attendedCount,
      isWeeklyCritical,
      projectedOverallPct,
      isOverallCritical,
      isRecorded
    };
  };

  // Filter students
  const filteredStudents = useMemo(() => {
    return scopedStudents.filter(student => {
      // Class filter
      if (selectedClass !== 'all' && student.class !== selectedClass) return false;

      // Search term
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matchesName = student.name?.toLowerCase().includes(term);
        const matchesClass = student.class?.toLowerCase().includes(term);
        if (!matchesName && !matchesClass) return false;
      }

      // Status filter
      if (statusFilter !== 'all') {
        const metrics = getStudentMetrics(student.id);
        if (statusFilter === 'alerts' && !metrics.isWeeklyCritical && !metrics.isOverallCritical) {
          return false;
        }
        if (statusFilter === 'full' && metrics.attendedCount !== weekSummary.totalSchoolDays) {
          return false;
        }
        if (statusFilter === 'unrecorded' && metrics.isRecorded) {
          return false;
        }
      }

      return true;
    });
  }, [scopedStudents, selectedClass, searchTerm, statusFilter, studentStates, weekSummary, academicMap]);

  // Aggregate stats across all visible students
  const aggregateStats = useMemo(() => {
    let fullCount = 0;
    let alertWeeklyCount = 0;
    let alertOverallCount = 0;
    let recordedCount = 0;

    scopedStudents.forEach(s => {
      const m = getStudentMetrics(s.id);
      if (m.attendedCount === weekSummary.totalSchoolDays) fullCount++;
      if (m.isWeeklyCritical) alertWeeklyCount++;
      if (m.isOverallCritical) alertOverallCount++;
      if (m.isRecorded) recordedCount++;
    });

    return {
      totalStudents: scopedStudents.length,
      fullCount,
      alertWeeklyCount,
      alertOverallCount,
      recordedCount,
      pendingCount: scopedStudents.length - recordedCount
    };
  }, [scopedStudents, studentStates, weekSummary, academicMap]);

  // Handlers for individual day toggling
  const handleToggleStudentDay = (studentId: string, dateStr: string) => {
    if (isReadOnly) return;
    setStudentStates(prev => {
      const current = prev[studentId];
      if (!current) return prev;
      return {
        ...prev,
        [studentId]: {
          ...current,
          days: {
            ...current.days,
            [dateStr]: !current.days[dateStr]
          },
          isModified: true
        }
      };
    });
  };

  // Set 100% for an individual student
  const handleSetStudent100 = (studentId: string) => {
    if (isReadOnly) return;
    setStudentStates(prev => {
      const current = prev[studentId];
      if (!current) return prev;
      const updatedDays: Record<string, boolean> = {};
      weekSummary.days.forEach(d => {
        updatedDays[d.dateStr] = d.isSchoolDay ? true : false;
      });
      return {
        ...prev,
        [studentId]: {
          ...current,
          days: updatedDays,
          isModified: true
        }
      };
    });
  };

  // Set all absent for an individual student
  const handleSetStudentZero = (studentId: string) => {
    if (isReadOnly) return;
    setStudentStates(prev => {
      const current = prev[studentId];
      if (!current) return prev;
      const updatedDays: Record<string, boolean> = {};
      weekSummary.days.forEach(d => {
        updatedDays[d.dateStr] = false;
      });
      return {
        ...prev,
        [studentId]: {
          ...current,
          days: updatedDays,
          isModified: true
        }
      };
    });
  };

  // Quick action: Set ALL visible students to 100% present on all school days
  const handleSetAll100 = () => {
    if (isReadOnly) return;
    setStudentStates(prev => {
      const updated = { ...prev };
      filteredStudents.forEach(student => {
        const updatedDays: Record<string, boolean> = {};
        weekSummary.days.forEach(d => {
          updatedDays[d.dateStr] = d.isSchoolDay ? true : false;
        });
        updated[student.id] = {
          ...(updated[student.id] || { notes: '', showNotes: false }),
          days: updatedDays,
          isModified: true
        };
      });
      return updated;
    });
  };

  // Quick action: Toggle a single day for all visible students
  const handleToggleDayColumn = (dateStr: string, isSchoolDay: boolean) => {
    if (isReadOnly || !isSchoolDay) return;

    // Check if majority are present on this day
    let presentCount = 0;
    filteredStudents.forEach(s => {
      if (studentStates[s.id]?.days?.[dateStr]) presentCount++;
    });
    const targetState = presentCount < filteredStudents.length / 2;

    setStudentStates(prev => {
      const updated = { ...prev };
      filteredStudents.forEach(student => {
        if (updated[student.id]) {
          updated[student.id] = {
            ...updated[student.id],
            days: {
              ...updated[student.id].days,
              [dateStr]: targetState
            },
            isModified: true
          };
        }
      });
      return updated;
    });
  };

  // Update note for student
  const handleUpdateStudentNotes = (studentId: string, notes: string) => {
    setStudentStates(prev => {
      const current = prev[studentId];
      if (!current) return prev;
      return {
        ...prev,
        [studentId]: {
          ...current,
          notes,
          isModified: true
        }
      };
    });
  };

  const handleToggleShowNotes = (studentId: string) => {
    setStudentStates(prev => {
      const current = prev[studentId];
      if (!current) return prev;
      return {
        ...prev,
        [studentId]: {
          ...current,
          showNotes: !current.showNotes
        }
      };
    });
  };

  // Week Navigation
  const handlePrevWeek = () => {
    setCurrentWeekDate(prev => subWeeks(prev, 1));
  };

  const handleNextWeek = () => {
    setCurrentWeekDate(prev => addWeeks(prev, 1));
  };

  const handleCurrentWeek = () => {
    setCurrentWeekDate(new Date());
  };

  // Batch Save All Students
  const handleSaveAll = async () => {
    if (isReadOnly) return;
    const studentsToSave = filteredStudents.length > 0 ? filteredStudents : scopedStudents;
    if (studentsToSave.length === 0) return;

    setIsSaving(true);
    setErrorMessage(null);
    setSuccessNotice(null);
    setSaveProgress({ current: 0, total: studentsToSave.length });

    const now = new Date().toISOString();
    const recordedBy = auth.currentUser?.email || 'Tutor';
    let savedCount = 0;
    let anyQueuedOffline = false;

    try {
      // Process in concurrent chunks of 6 to avoid browser socket exhaustion
      const chunkSize = 6;
      for (let i = 0; i < studentsToSave.length; i += chunkSize) {
        const chunk = studentsToSave.slice(i, i + chunkSize);

        await Promise.all(
          chunk.map(async (student) => {
            const state = studentStates[student.id];
            if (!state) return;

            // Build days record
            const daysRecord: Record<string, WeeklyAttendanceDay> = {};
            let attendedDaysCount = 0;

            weekSummary.days.forEach(day => {
              const attended = day.isSchoolDay ? Boolean(state.days[day.dateStr]) : false;
              if (day.isSchoolDay && attended) {
                attendedDaysCount++;
              }
              daysRecord[day.dateStr] = {
                dateStr: day.dateStr,
                attended,
                isHoliday: day.isHoliday,
                holidayName: day.holidayName
              };
            });

            const record: WeeklyAttendanceRecord = {
              weekKey: weekSummary.weekKey,
              startDate: weekSummary.startDateStr,
              endDate: weekSummary.endDateStr,
              schoolDaysCount: weekSummary.totalSchoolDays,
              attendedDaysCount,
              days: daysRecord,
              notes: state.notes?.trim() || undefined,
              recordedAt: now,
              recordedBy
            };

            // Calculate new cumulative attendance percentage
            const currentAcademic = academicMap[student.id];
            const currentRecords = currentAcademic?.weeklyRecords || {};
            const updatedRecords = {
              ...currentRecords,
              [weekSummary.weekKey]: record
            };

            let totalSchool = 0;
            let totalAttended = 0;
            (Object.values(updatedRecords) as (WeeklyAttendanceRecord | undefined)[]).forEach(rec => {
              if (rec) {
                totalSchool += rec.schoolDaysCount ?? 0;
                totalAttended += rec.attendedDaysCount ?? 0;
              }
            });

            const newAttendancePct = totalSchool === 0 ? 100 : Math.round((totalAttended / totalSchool) * 100);
            const isWeeklyCritical = attendedDaysCount < 3;
            const isOverallCritical = newAttendancePct < 80;

            // 1. Update academic/current subcollection
            const res1 = await safeSetDoc(
              doc(db, `students/${student.id}/academic/current`),
              {
                attendance: newAttendancePct,
                weeklyRecords: updatedRecords,
                lastWeeklyCheckIn: now,
                updatedAt: now
              },
              { merge: true },
              `Frequência semanal (${student.name})`
            );

            // 2. Update student root document for fast list-level filtering and badges
            const res2 = await safeSetDoc(
              doc(db, 'students', student.id),
              {
                attendancePct: newAttendancePct,
                weeklyAttended: attendedDaysCount,
                weeklySchoolDays: weekSummary.totalSchoolDays,
                isWeeklyCritical,
                isOverallCritical,
                updatedAt: now
              },
              { merge: true },
              `Resumo de frequência (${student.name})`
            );

            if (res1.queuedOffline || res2.queuedOffline) {
              anyQueuedOffline = true;
            }

            savedCount++;
            setSaveProgress({ current: savedCount, total: studentsToSave.length });
          })
        );
      }

      // Update local academicMap cache
      setAcademicMap(prev => {
        const updated = { ...prev };
        studentsToSave.forEach(student => {
          const state = studentStates[student.id];
          if (!state) return;

          let attendedDaysCount = 0;
          const daysRecord: Record<string, WeeklyAttendanceDay> = {};
          weekSummary.days.forEach(day => {
            const attended = day.isSchoolDay ? Boolean(state.days[day.dateStr]) : false;
            if (day.isSchoolDay && attended) attendedDaysCount++;
            daysRecord[day.dateStr] = {
              dateStr: day.dateStr,
              attended,
              isHoliday: day.isHoliday,
              holidayName: day.holidayName
            };
          });

          const rec: WeeklyAttendanceRecord = {
            weekKey: weekSummary.weekKey,
            startDate: weekSummary.startDateStr,
            endDate: weekSummary.endDateStr,
            schoolDaysCount: weekSummary.totalSchoolDays,
            attendedDaysCount,
            days: daysRecord,
            notes: state.notes,
            recordedAt: now,
            recordedBy
          };

          const existingWeekly = updated[student.id]?.weeklyRecords || {};
          updated[student.id] = {
            ...updated[student.id],
            weeklyRecords: {
              ...existingWeekly,
              [weekSummary.weekKey]: rec
            },
            updatedAt: now
          };
        });
        return updated;
      });

      // Reset modified flags
      setStudentStates(prev => {
        const updated = { ...prev };
        studentsToSave.forEach(s => {
          if (updated[s.id]) {
            updated[s.id] = { ...updated[s.id], isModified: false };
          }
        });
        return updated;
      });

      setSuccessNotice(
        anyQueuedOffline
          ? `Frequência de ${savedCount} estudantes salva no modo off-line (${weekSummary.weekLabel}) e será sincronizada automaticamente ao conectar!`
          : `Frequência de ${savedCount} estudantes gravada com sucesso para a ${weekSummary.weekLabel}!`
      );
      onSuccess?.();
    } catch (e) {
      console.error("Error batch saving attendance:", e);
      setErrorMessage("Ocorreu um erro ao salvar os registros de frequência no banco de dados.");
    } finally {
      setIsSaving(false);
      setSaveProgress(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className={cn(
        'fixed inset-0 z-[120] flex justify-center bg-slate-950/70 backdrop-blur-md overflow-hidden',
        isMobileLayout ? 'items-end p-0' : 'items-center p-2 sm:p-4'
      )}
    >
      <motion.div
        initial={{ scale: isMobileLayout ? 1 : 0.96, opacity: 0, y: 15 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: isMobileLayout ? 1 : 0.96, opacity: 0, y: 15 }}
        transition={{ duration: 0.2 }}
        className={cn(
          'bg-white dark:bg-slate-900 w-full max-w-6xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden text-slate-800 dark:text-slate-100',
          isMobileLayout
            ? 'h-[95dvh] max-h-[95dvh] rounded-t-3xl'
            : 'rounded-3xl h-[95vh] sm:h-[90vh]'
        )}
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-400 shrink-0">
                <FileCheck2 size={24} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-black tracking-tight uppercase">
                    Lançamento Unificado de Frequência Semanal
                  </h2>
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30">
                    Meus Alunos ({scopedStudents.length})
                  </span>
                </div>
                <p className="text-[11px] text-blue-200/80 font-medium mt-0.5">
                  {currentUserEmail ? `Conta vinculada: ${currentUserEmail} • ` : ''}Calendário Escolar SP • Assiduidade (&lt; 3 dias / &lt; 80%)
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              disabled={isSaving}
              className="self-end sm:self-center p-2 text-slate-300 hover:text-white rounded-xl hover:bg-white/10 transition-colors"
              title="Fechar (Esc)"
            >
              <X size={20} />
            </button>
          </div>

          {/* Week Navigator Bar */}
          <div className="mt-3 pt-3 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrevWeek}
                disabled={isSaving}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors disabled:opacity-50"
                title="Semana anterior"
              >
                <ChevronLeft size={16} />
              </button>
              
              <div className="flex items-center gap-2 px-3 py-1 rounded-xl bg-white/10 border border-white/10">
                <Calendar size={14} className="text-amber-300" />
                <span className="text-xs font-black tracking-wider uppercase">
                  {weekSummary.weekLabel}
                </span>
                <span className="text-[9px] font-black bg-blue-500/30 px-2 py-0.5 rounded-md text-blue-200">
                  {weekSummary.totalSchoolDays} {weekSummary.totalSchoolDays === 1 ? 'dia letivo' : 'dias letivos'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleNextWeek}
                disabled={isSaving}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors disabled:opacity-50"
                title="Próxima semana"
              >
                <ChevronRight size={16} />
              </button>

              <button
                type="button"
                onClick={handleCurrentWeek}
                disabled={isSaving}
                className="text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-all shadow-xs"
              >
                Semana Atual
              </button>
            </div>

            {/* Holidays in Week Pill */}
            {weekSummary.holidaysInWeek.length > 0 && (
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-200 bg-amber-500/20 px-2.5 py-1 rounded-xl border border-amber-400/30 flex-wrap">
                <AlertCircle size={12} className="text-amber-300 shrink-0" />
                <span>
                  Feriados/Recesso na Semana: {weekSummary.holidaysInWeek.map(h => `${h.dateStr.slice(8, 10)}/${h.dateStr.slice(5, 7)} - ${h.name}`).join('; ')}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Toolbar: Filters & Super-Fast Batch Actions */}
        <div className="p-3 sm:px-5 sm:py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
          {/* Quick Filters */}
          <div className="flex items-center gap-2 flex-wrap flex-1">
            {/* Search */}
            <div className="relative min-w-[160px] sm:w-56">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={13} />
              <input
                type="text"
                placeholder="Buscar estudante..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Turma filter */}
            {availableClasses.length > 1 && (
              <select
                value={selectedClass}
                onChange={e => setSelectedClass(e.target.value)}
                className="py-1.5 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-black text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 cursor-pointer shadow-2xs"
              >
                <option value="all">Todas as Turmas ({scopedStudents.length})</option>
                {availableClasses.map(c => (
                  <option key={c} value={c}>
                    Turma {c} ({scopedStudents.filter(s => s.class === c).length})
                  </option>
                ))}
              </select>
            )}

            {/* Status Tabs */}
            <div className="flex items-center bg-slate-200/80 dark:bg-slate-800 p-0.5 rounded-xl text-[9px] font-black uppercase">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={cn(
                  "px-2.5 py-1 rounded-lg transition-all",
                  statusFilter === 'all' ? "bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-2xs" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                )}
              >
                Todos ({scopedStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('alerts')}
                className={cn(
                  "px-2.5 py-1 rounded-lg transition-all flex items-center gap-1",
                  statusFilter === 'alerts' ? "bg-white dark:bg-slate-700 text-rose-700 dark:text-rose-300 shadow-2xs" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                )}
              >
                <AlertTriangle size={10} className="text-amber-500" />
                Alertas ({aggregateStats.alertWeeklyCount + aggregateStats.alertOverallCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('unrecorded')}
                className={cn(
                  "px-2.5 py-1 rounded-lg transition-all",
                  statusFilter === 'unrecorded' ? "bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-2xs" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                )}
              >
                Pendentes ({aggregateStats.pendingCount})
              </button>
            </div>
          </div>

          {/* Super-Fast Bulk Action: ⚡ Marcar Todos 100% */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSetAll100}
              disabled={isSaving || isReadOnly}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase tracking-wider transition-all shadow-xs active:scale-95 disabled:opacity-50 cursor-pointer"
              title="Marca presença para todos os estudantes listados em todos os dias letivos da semana"
            >
              <CheckCheck size={14} />
              <span>⚡ Marcar Todos 100% Presentes</span>
            </button>
          </div>
        </div>

        {/* Notices: Success or Error */}
        <AnimatePresence>
          {successNotice && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 px-4 py-2 flex items-center justify-between text-emerald-800 dark:text-emerald-200 text-xs font-bold"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{successNotice}</span>
              </div>
              <button onClick={() => setSuccessNotice(null)} className="p-1 hover:text-emerald-950 dark:hover:text-emerald-100">
                <X size={14} />
              </button>
            </motion.div>
          )}

          {errorMessage && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-800 px-4 py-2 flex items-center justify-between text-rose-800 dark:text-rose-200 text-xs font-bold"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <button onClick={() => setErrorMessage(null)} className="p-1 hover:text-rose-950 dark:hover:text-rose-100">
                <X size={14} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Column Headers for Desktop Grid */}
        {!isMobileLayout && (
        <div className="hidden md:grid grid-cols-12 gap-3 px-5 py-2.5 bg-slate-100/90 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">
          <div className="col-span-4 flex items-center gap-1.5">
            <Users size={12} className="text-blue-600 dark:text-blue-400" />
            <span>Estudante / Turma</span>
          </div>

          {/* 5 School Days Headers */}
          <div className="col-span-5 grid grid-cols-5 gap-1.5 text-center">
            {weekSummary.days.map((day) => (
              <button
                key={day.dateStr}
                type="button"
                onClick={() => handleToggleDayColumn(day.dateStr, day.isSchoolDay)}
                disabled={!day.isSchoolDay || isReadOnly}
                className={cn(
                  "py-1 px-1 rounded-lg border text-center transition-all flex flex-col items-center justify-center",
                  !day.isSchoolDay 
                    ? "bg-slate-200/80 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-400 dark:text-slate-500 cursor-not-allowed"
                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer shadow-2xs"
                )}
                title={!day.isSchoolDay ? `${day.holidayName || 'Feriado / Recesso'} (Não Letivo)` : `Alternar todos em ${day.dayName}`}
              >
                <span className="font-extrabold text-[10px]">{day.dayShortName}</span>
                <span className="text-[8px] font-medium opacity-75">{day.dateStr.slice(8, 10)}/{day.dateStr.slice(5, 7)}</span>
                {!day.isSchoolDay && (
                  <span className="text-[7px] font-black uppercase text-amber-700 dark:text-amber-400">Feriado</span>
                )}
              </button>
            ))}
          </div>

          <div className="col-span-2 text-center flex items-center justify-center">
            <span>Presença Semanal</span>
          </div>

          <div className="col-span-1 text-right flex items-center justify-end">
            <span>Ações</span>
          </div>
        </div>
        )}

        {/* Scrollable Students List */}
        <div className="flex-1 overflow-y-auto p-2 sm:p-4 space-y-2 mobile-scrollbar touch-scroll bg-slate-50/50 dark:bg-slate-950/60">
          {loadingAcademic ? (
            <div className="py-20 text-center flex flex-col items-center justify-center">
              <RefreshCw size={28} className="animate-spin text-blue-600 dark:text-blue-400 mb-3" />
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Carregando histórico de frequência dos estudantes...
              </p>
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="py-16 text-center text-slate-400 dark:text-slate-500 px-4">
              <Users size={40} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                {scopedStudents.length === 0
                  ? `Nenhum estudante vinculado ao e-mail ${currentUserEmail || 'autenticado'}.`
                  : 'Nenhum estudante encontrado com os filtros atuais.'}
              </p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                {scopedStudents.length === 0
                  ? 'Apenas os alunos cadastrados nesta conta ou compartilhados com seu e-mail aparecem aqui.'
                  : 'Tente limpar a busca ou selecionar outra turma.'}
              </p>
            </div>
          ) : (
            filteredStudents.map((student) => {
              const state = studentStates[student.id];
              const metrics = getStudentMetrics(student.id);
              const isHighlighted = initialStudentId === student.id;

              return (
                <div
                  key={student.id}
                  id={`unified-row-${student.id}`}
                  className={cn(
                    "bg-white dark:bg-slate-900 rounded-2xl border transition-all p-3 sm:p-3.5 shadow-2xs hover:shadow-xs",
                    isHighlighted 
                      ? "ring-2 ring-blue-500 border-blue-400 bg-blue-50/30 dark:bg-blue-950/30" 
                      : state?.isModified 
                      ? "border-amber-300 dark:border-amber-700 bg-amber-50/20 dark:bg-amber-950/20" 
                      : "border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  )}
                >
                  <div className={cn('grid gap-3 items-center', isMobileLayout ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-12')}>
                    {/* Student Info */}
                    <div className={cn('flex items-center gap-2.5 min-w-0', !isMobileLayout && 'md:col-span-4')}>
                      <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 flex items-center justify-center text-xs font-black shrink-0 border border-blue-200 dark:border-blue-800">
                        {student.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className={cn('font-black text-slate-900 dark:text-slate-100 truncate', isMobileLayout ? 'text-sm' : 'text-xs')}>
                            {student.name}
                          </h4>
                          {isHighlighted && (
                            <span className="text-[8px] font-black uppercase bg-blue-600 text-white px-1.5 py-0.2 rounded-md">
                              Foco
                            </span>
                          )}
                          {state?.isModified && (
                            <span className="text-[8px] font-black uppercase bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-1.5 py-0.2 rounded-md">
                              Modificado
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-0.5">
                          <span className="text-slate-600 dark:text-slate-300">{student.class}</span>
                          <span>•</span>
                          <span>Acumulado: <strong className={cn(metrics.isOverallCritical ? "text-rose-600 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}>{metrics.projectedOverallPct}%</strong></span>
                        </div>
                      </div>
                    </div>

                    {/* 5 Day Checkboxes / Badges */}
                    <div className={cn('grid grid-cols-5 gap-1.5', !isMobileLayout && 'md:col-span-5')}>
                      {weekSummary.days.map((day) => {
                        const isAttended = state ? Boolean(state.days[day.dateStr]) : true;
                        const isSchoolDay = day.isSchoolDay;

                        if (!isSchoolDay) {
                          return (
                            <div
                              key={day.dateStr}
                              className={cn(
                                'px-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center flex flex-col items-center justify-center select-none',
                                isMobileLayout ? 'min-h-[48px] py-2' : 'py-2'
                              )}
                              title={`${day.holidayName || 'Dia Não Letivo'}`}
                            >
                              <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase">{day.dayShortName}</span>
                              <span className="text-[8px] text-slate-400 dark:text-slate-500 font-bold">Feriado</span>
                            </div>
                          );
                        }

                        return (
                          <button
                            key={day.dateStr}
                            type="button"
                            onClick={() => handleToggleStudentDay(student.id, day.dateStr)}
                            disabled={isReadOnly}
                            className={cn(
                              'px-1 rounded-xl border text-center transition-all flex flex-col items-center justify-center active:scale-95 cursor-pointer shadow-2xs touch-manipulation',
                              isMobileLayout ? 'min-h-[48px] py-2' : 'py-1.5',
                              isAttended
                                ? "bg-emerald-500 hover:bg-emerald-600 text-white border-emerald-600 shadow-emerald-100 dark:shadow-none"
                                : "bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                            )}
                            title={`${day.dayName} (${day.dateStr.slice(8, 10)}/${day.dateStr.slice(5, 7)}): Clique para alternar entre Presente e Falta`}
                          >
                            <span className="text-[9px] font-black uppercase opacity-90">{day.dayShortName}</span>
                            <div className="flex items-center gap-0.5 mt-0.5">
                              {isAttended ? (
                                <>
                                  <Check size={12} strokeWidth={3} />
                                  <span className="text-[10px] font-extrabold">P</span>
                                </>
                              ) : (
                                <>
                                  <X size={12} strokeWidth={3} />
                                  <span className="text-[10px] font-extrabold">F</span>
                                </>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Weekly Presence Stats & Alerts */}
                    <div className="md:col-span-2 flex flex-col items-center justify-center text-center">
                      <div className="flex items-center gap-1.5">
                        <span className={cn(
                          "px-2 py-0.5 rounded-lg text-xs font-black",
                          metrics.isWeeklyCritical 
                            ? "bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800"
                            : metrics.attendedCount === weekSummary.totalSchoolDays
                            ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300"
                            : "bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300"
                        )}>
                          {metrics.attendedCount} / {weekSummary.totalSchoolDays}d
                        </span>
                      </div>

                      {/* Warning badges */}
                      <div className="flex flex-col gap-0.5 mt-1">
                        {metrics.isWeeklyCritical && (
                          <span className="text-[8px] font-black uppercase text-rose-600 dark:text-rose-400 flex items-center gap-0.5">
                            <AlertTriangle size={9} /> &lt; 3 dias (Alerta)
                          </span>
                        )}
                        {metrics.isOverallCritical && (
                          <span className="text-[8px] font-black uppercase text-rose-700 dark:text-rose-400 flex items-center gap-0.5">
                            <ShieldAlert size={9} /> &lt; 80% institucional
                          </span>
                        )}
                        {!metrics.isWeeklyCritical && !metrics.isOverallCritical && metrics.attendedCount === weekSummary.totalSchoolDays && (
                          <span className="text-[8px] font-bold text-emerald-600 dark:text-emerald-400">
                            ✓ 100% Presente
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Quick Row Actions */}
                    <div className="md:col-span-1 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSetStudent100(student.id)}
                        disabled={isReadOnly}
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200 dark:border-slate-700 transition-colors text-[9px] font-black"
                        title="Marcar 100% de presença nesta semana para este aluno"
                      >
                        100%
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleShowNotes(student.id)}
                        className={cn(
                          "p-1.5 rounded-lg border transition-colors",
                          state?.notes 
                            ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800" 
                            : "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 border-slate-200 dark:border-slate-700"
                        )}
                        title={state?.notes ? `Ver observação: "${state.notes}"` : "Adicionar observação / justificativa"}
                      >
                        <MessageSquare size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Expandable Notes Input */}
                  {state?.showNotes && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
                    >
                      <span className="text-[9px] font-black uppercase text-slate-400 dark:text-slate-500 shrink-0">
                        Observação:
                      </span>
                      <input
                        type="text"
                        placeholder="Ex: Atestado médico de 2 dias, consulta, viagem autorizada..."
                        value={state.notes}
                        onChange={e => handleUpdateStudentNotes(student.id, e.target.value)}
                        className="flex-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:bg-white dark:focus:bg-slate-800 outline-none focus:border-blue-500"
                      />
                    </motion.div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Sticky Footer Action Bar */}
        <div
          className={cn(
            'border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 shadow-lg',
            isMobileLayout ? 'p-3.5 pb-safe' : 'p-3.5 sm:p-5'
          )}
        >
          <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 font-medium flex-wrap">
            <span>
              Total listado: <strong className="text-slate-900 dark:text-slate-100">{filteredStudents.length}</strong> de {scopedStudents.length} estudantes
            </span>
            <span>•</span>
            <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
              <CheckCircle2 size={13} />
              {aggregateStats.fullCount} com 100%
            </span>
            {aggregateStats.alertWeeklyCount > 0 && (
              <>
                <span>•</span>
                <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-black">
                  <AlertTriangle size={13} />
                  {aggregateStats.alertWeeklyCount} em alerta (&lt; 3d)
                </span>
              </>
            )}
            {saveProgress && (
              <span className="text-blue-600 dark:text-blue-400 font-bold animate-pulse">
                Salvando ({saveProgress.current}/{saveProgress.total})...
              </span>
            )}
          </div>

          <div className={cn('flex items-center gap-2.5', isMobileLayout ? 'w-full' : 'justify-end')}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className={cn(
                'min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-black uppercase tracking-wider transition-all cursor-pointer',
                isMobileLayout && 'flex-1'
              )}
            >
              Cancelar
            </button>

            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving || isReadOnly || loadingAcademic || filteredStudents.length === 0}
              className={cn(
                'min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-md active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                isMobileLayout && 'flex-[2]',
                isSaving 
                  ? "bg-blue-400 dark:bg-blue-700 text-white cursor-wait"
                  : "bg-blue-600 hover:bg-blue-700 text-white shadow-blue-200 dark:shadow-none"
              )}
            >
              {isSaving ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  <span>Gravando...</span>
                </>
              ) : (
                <>
                  <Save size={14} />
                  <span>{isMobileLayout ? `Salvar (${filteredStudents.length})` : `Salvar Frequência da Turma (${filteredStudents.length} Alunos)`}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
