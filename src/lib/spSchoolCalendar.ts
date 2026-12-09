import { format, startOfWeek, endOfWeek, addDays, isSameDay, parseISO, isValid } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export interface DayCalendarInfo {
  date: Date;
  dateStr: string; // YYYY-MM-DD
  dayOfWeek: number; // 1 = Monday, 5 = Friday
  dayName: string; // Segunda-feira, Terça-feira, etc.
  dayShortName: string; // Seg, Ter, Qua, Qui, Sex
  isSchoolDay: boolean; // false if weekend or holiday/recess
  isHoliday: boolean;
  holidayName?: string;
  holidayType?: 'nacional' | 'estadual_sp' | 'escolar_sp';
}

export interface WeekCalendarSummary {
  weekKey: string; // e.g. "2026-10-12" (Monday's dateStr)
  weekLabel: string; // "Semana de 12/10 a 16/10/2026"
  startDateStr: string;
  endDateStr: string;
  days: DayCalendarInfo[];
  totalSchoolDays: number;
  holidaysInWeek: { dateStr: string; name: string; type?: string }[];
}

/**
 * Calculates Easter Sunday for a given year using Meeus/Jones/Butcher algorithm
 */
function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1; // 0-indexed month (March=2, April=3)
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
}

/**
 * Formats a Date object to YYYY-MM-DD in local time
 */
export function formatDateToISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns all Federal and SP State holidays for a specific year
 */
export function getSPHolidaysForYear(year: number): Record<string, { name: string; type: 'nacional' | 'estadual_sp' | 'escolar_sp' }> {
  const holidays: Record<string, { name: string; type: 'nacional' | 'estadual_sp' | 'escolar_sp' }> = {
    // Feriados Federais Fixos
    [`${year}-01-01`]: { name: 'Confraternização Universal / Ano Novo', type: 'nacional' },
    [`${year}-04-21`]: { name: 'Tiradentes', type: 'nacional' },
    [`${year}-05-01`]: { name: 'Dia do Trabalhador', type: 'nacional' },
    [`${year}-09-07`]: { name: 'Independência do Brasil', type: 'nacional' },
    [`${year}-10-12`]: { name: 'Nossa Senhora Aparecida (Padroeira do Brasil)', type: 'nacional' },
    [`${year}-11-02`]: { name: 'Finados', type: 'nacional' },
    [`${year}-11-15`]: { name: 'Proclamação da República', type: 'nacional' },
    [`${year}-11-20`]: { name: 'Dia Nacional de Zumbi e da Consciência Negra', type: 'nacional' },
    [`${year}-12-25`]: { name: 'Natal', type: 'nacional' },

    // Feriado Estadual do Estado de São Paulo (Lei Estadual nº 9.497/1997)
    [`${year}-07-09`]: { name: 'Revolução Constitucionalista de 1932 (Feriado Estadual SP)', type: 'estadual_sp' },

    // Comemorações / Recessos Escolares de SP
    [`${year}-10-15`]: { name: 'Dia do Professor (Recesso Escolar)', type: 'escolar_sp' },
    [`${year}-10-28`]: { name: 'Dia do Servidor Público (Ponto Facultativo)', type: 'escolar_sp' }
  };

  // Feriados Móveis baseados na Páscoa
  const easter = getEasterSunday(year);

  // Carnaval: Segunda e Terça-feira (48 e 47 dias antes da Páscoa)
  const carnavalSegunda = addDays(easter, -48);
  const carnavalTerca = addDays(easter, -47);
  const quartaCinzas = addDays(easter, -46);
  holidays[formatDateToISO(carnavalSegunda)] = { name: 'Carnaval (Recesso Escolar)', type: 'escolar_sp' };
  holidays[formatDateToISO(carnavalTerca)] = { name: 'Carnaval (Feriado/Ponto Facultativo)', type: 'escolar_sp' };
  holidays[formatDateToISO(quartaCinzas)] = { name: 'Quarta-feira de Cinzas', type: 'escolar_sp' };

  // Sexta-feira Santa (2 dias antes da Páscoa)
  const sextaFeiraSanta = addDays(easter, -2);
  holidays[formatDateToISO(sextaFeiraSanta)] = { name: 'Sexta-feira Santa (Paixão de Cristo)', type: 'nacional' };

  // Corpus Christi (60 dias após a Páscoa - Quinta-feira)
  const corpusChristi = addDays(easter, 60);
  const sextaCorpusChristi = addDays(corpusChristi, 1);
  holidays[formatDateToISO(corpusChristi)] = { name: 'Corpus Christi (Feriado/Ponto Facultativo)', type: 'nacional' };
  holidays[formatDateToISO(sextaCorpusChristi)] = { name: 'Ponte Corpus Christi (Recesso Escolar SP)', type: 'escolar_sp' };

  return holidays;
}

/**
 * Returns school week info (Monday to Friday) for the week containing targetDate
 */
export function getSPWeekSummary(targetDate: Date | string = new Date()): WeekCalendarSummary {
  let baseDate: Date;
  if (typeof targetDate === 'string') {
    // If it's a date string like '2026-10-16' or with time
    baseDate = targetDate.includes('T') ? parseISO(targetDate) : new Date(`${targetDate}T12:00:00`);
    if (!isValid(baseDate)) baseDate = new Date();
  } else {
    baseDate = targetDate;
  }

  // Week starts on Monday in Brazilian schools (weekStartsOn: 1)
  const monday = startOfWeek(baseDate, { weekStartsOn: 1 });
  const year = monday.getFullYear();
  const holidays = getSPHolidaysForYear(year);

  const days: DayCalendarInfo[] = [];
  const dayNames = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira'];
  const dayShortNames = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'];
  const holidaysInWeek: { dateStr: string; name: string; type?: string }[] = [];

  for (let i = 0; i < 5; i++) {
    const currentDay = addDays(monday, i);
    const dateStr = formatDateToISO(currentDay);
    const holiday = holidays[dateStr];

    const isHoliday = Boolean(holiday);
    if (holiday) {
      holidaysInWeek.push({
        dateStr,
        name: holiday.name,
        type: holiday.type
      });
    }

    days.push({
      date: currentDay,
      dateStr,
      dayOfWeek: i + 1,
      dayName: dayNames[i],
      dayShortName: dayShortNames[i],
      isSchoolDay: !isHoliday,
      isHoliday,
      holidayName: holiday?.name,
      holidayType: holiday?.type
    });
  }

  const mondayStr = formatDateToISO(monday);
  const fridayStr = formatDateToISO(days[4].date);
  const totalSchoolDays = days.filter(d => d.isSchoolDay).length;

  const startFormatted = format(monday, "dd/MM", { locale: ptBR });
  const endFormatted = format(days[4].date, "dd/MM/yyyy", { locale: ptBR });

  return {
    weekKey: mondayStr,
    weekLabel: `Semana de ${startFormatted} a ${endFormatted}`,
    startDateStr: mondayStr,
    endDateStr: fridayStr,
    days,
    totalSchoolDays,
    holidaysInWeek
  };
}

/**
 * Computes attendance metrics for a student:
 * - Weekly attendance for current week (< 3 days alert)
 * - Cumulative attendance percentage (< 80% critical alert)
 */
export function calculateAttendanceMetrics(
  weeklyRecords: Record<string, any> = {},
  directAttendancePct?: number,
  currentWeekKey?: string
) {
  const currentWeek = currentWeekKey || formatDateToISO(startOfWeek(new Date(), { weekStartsOn: 1 }));
  const currentRecord = weeklyRecords[currentWeek];

  let currentWeekSchoolDays = 5;
  let currentWeekAttendedDays = 0;
  let hasCurrentWeekRecord = false;

  if (currentRecord) {
    hasCurrentWeekRecord = true;
    currentWeekSchoolDays = currentRecord.schoolDaysCount ?? 5;
    currentWeekAttendedDays = currentRecord.attendedDaysCount ?? 0;
  } else {
    const weekSummary = getSPWeekSummary(new Date());
    currentWeekSchoolDays = weekSummary.totalSchoolDays;
  }

  // Calculate cumulative stats across all recorded weeks
  const recordsList = Object.values(weeklyRecords);
  let cumulativeSchoolDays = 0;
  let cumulativeAttendedDays = 0;

  recordsList.forEach((rec: any) => {
    if (rec && typeof rec.schoolDaysCount === 'number' && typeof rec.attendedDaysCount === 'number') {
      cumulativeSchoolDays += rec.schoolDaysCount;
      cumulativeAttendedDays += rec.attendedDaysCount;
    }
  });

  let cumulativePercentage: number;
  if (cumulativeSchoolDays > 0) {
    cumulativePercentage = Math.round((cumulativeAttendedDays / cumulativeSchoolDays) * 100);
  } else if (typeof directAttendancePct === 'number' && !isNaN(directAttendancePct)) {
    cumulativePercentage = Math.round(directAttendancePct);
  } else {
    cumulativePercentage = 100; // Default when no records exist yet
  }

  // Critical Alerts logic:
  // 1. Weekly alert: Attended < 3 school days in the week
  const isWeeklyCritical = hasCurrentWeekRecord && currentWeekAttendedDays < 3;

  // 2. Total overall alert: Cumulative attendance < 80%
  const isOverallCritical = cumulativePercentage < 80;

  return {
    hasCurrentWeekRecord,
    currentWeekKey: currentWeek,
    currentWeekSchoolDays,
    currentWeekAttendedDays,
    isWeeklyCritical,
    cumulativePercentage,
    cumulativeSchoolDays,
    cumulativeAttendedDays,
    isOverallCritical,
    totalWeeksRecorded: recordsList.length
  };
}
