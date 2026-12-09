import { getSPHolidaysForYear, formatDateToISO } from './spSchoolCalendar';

export interface CalendarHoliday {
  date: string; // YYYY-MM-DD
  name: string;
  type: 'nacional' | 'estadual_sp' | 'escolar_sp';
  isSchoolDay: boolean; // false for holidays and recess
  source?: 'api' | 'local';
}

export interface DateAvailability {
  unavailable: boolean;
  reason?: string;
  type?: 'nacional' | 'estadual_sp' | 'escolar_sp' | 'fim_de_semana';
  holidayName?: string;
}

// In-memory cache for fast lookups
const holidaysCache: Record<number, Record<string, CalendarHoliday>> = {};

/**
 * Fetches national and state holidays using BrasilAPI (free, CORS-enabled Brazilian public API)
 * and enriches it with São Paulo State official school calendar holidays and recess days (Seduc-SP).
 */
export async function fetchSPCalendarHolidays(year: number = new Date().getFullYear()): Promise<Record<string, CalendarHoliday>> {
  if (holidaysCache[year]) {
    return holidaysCache[year];
  }

  // Check localStorage cache
  const cacheKey = `sp_school_calendar_holidays_${year}`;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const cached = window.localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        holidaysCache[year] = parsed;
        return parsed;
      }
    } catch (e) {
      console.warn('Falha ao ler cache local de feriados:', e);
    }
  }

  // Start with offline deterministic base for São Paulo
  const localBase = getSPHolidaysForYear(year);
  const holidaysMap: Record<string, CalendarHoliday> = {};

  Object.entries(localBase).forEach(([dateStr, hol]) => {
    holidaysMap[dateStr] = {
      date: dateStr,
      name: hol.name,
      type: hol.type,
      isSchoolDay: false,
      source: 'local'
    };
  });

  // Fetch National Holidays from BrasilAPI
  try {
    const response = await fetch(`https://brasilapi.com.br/api/feriados/v1/${year}`, {
      headers: { 'Accept': 'application/json' }
    });

    if (response.ok) {
      const apiHolidays = await response.json();
      if (Array.isArray(apiHolidays)) {
        apiHolidays.forEach((item: any) => {
          if (item && item.date && item.name) {
            // Merge or augment
            holidaysMap[item.date] = {
              date: item.date,
              name: item.name,
              type: 'nacional',
              isSchoolDay: false,
              source: 'api'
            };
          }
        });
      }
    }
  } catch (err) {
    console.warn(`Aviso: Consulta à API de feriados offline/indisponível. Utilizando calendário oficial Seduc-SP local para ${year}.`, err);
  }

  // Garantir Feriados Estaduais de SP e Recessos Escolares SEDUC-SP
  // 1. Feriado Estadual SP - Revolução Constitucionalista de 1932 (Lei Estadual nº 9.497/1997)
  const spStateHoliday = `${year}-07-09`;
  holidaysMap[spStateHoliday] = {
    date: spStateHoliday,
    name: 'Revolução Constitucionalista de 1932 (Feriado Estadual SP)',
    type: 'estadual_sp',
    isSchoolDay: false,
    source: 'local'
  };

  // 2. Dia Nacional de Zumbi e da Consciência Negra (Lei nº 14.759/2023 - Feriado Nacional e Estadual)
  const conscNegra = `${year}-11-20`;
  holidaysMap[conscNegra] = {
    date: conscNegra,
    name: 'Dia Nacional de Zumbi e da Consciência Negra',
    type: 'estadual_sp',
    isSchoolDay: false,
    source: 'local'
  };

  // 3. Dia do Professor (Calendário Escolar SEDUC SP - Não Letivo)
  const diaProfessor = `${year}-10-15`;
  holidaysMap[diaProfessor] = {
    date: diaProfessor,
    name: 'Dia do Professor (Recesso Escolar SEDUC SP)',
    type: 'escolar_sp',
    isSchoolDay: false,
    source: 'local'
  };

  // 4. Dia do Servidor Público (Ponto Facultativo)
  const diaServidor = `${year}-10-28`;
  holidaysMap[diaServidor] = {
    date: diaServidor,
    name: 'Dia do Servidor Público (Ponto Facultativo Escolar)',
    type: 'escolar_sp',
    isSchoolDay: false,
    source: 'local'
  };

  // Save to memory and localStorage cache
  holidaysCache[year] = holidaysMap;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(cacheKey, JSON.stringify(holidaysMap));
    } catch (e) {
      console.warn('Falha ao persistir cache local de feriados:', e);
    }
  }

  return holidaysMap;
}

/**
 * Checks whether a given date is unavailable for tutoring scheduling or records.
 * Returns unavailability status and user-friendly explanation.
 */
export function isDateUnavailableForTutoring(
  dateInput: string | Date,
  holidaysMap?: Record<string, CalendarHoliday>
): DateAvailability {
  let dateObj: Date;
  let dateStr: string;

  if (typeof dateInput === 'string') {
    dateStr = dateInput.split('T')[0];
    dateObj = new Date(`${dateStr}T12:00:00`);
  } else {
    dateObj = dateInput;
    dateStr = formatDateToISO(dateInput);
  }

  // 1. Weekend check (0 = Sunday, 6 = Saturday)
  const dayOfWeek = dateObj.getDay();
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return {
      unavailable: true,
      reason: dayOfWeek === 0 ? 'Domingo (Sem expediente escolar)' : 'Sábado (Sem expediente escolar)',
      type: 'fim_de_semana'
    };
  }

  // 2. Holiday or school recess check
  const year = dateObj.getFullYear();
  const effectiveHolidays = getNormalizedHolidaysMap(year, holidaysMap);

  const holiday = effectiveHolidays[dateStr];
  if (holiday) {
    const prefix = holiday.type === 'estadual_sp' 
      ? 'Feriado Estadual SP' 
      : holiday.type === 'escolar_sp' 
      ? 'Recesso Escolar SP' 
      : 'Feriado Nacional';
    
    return {
      unavailable: true,
      reason: `${prefix}: ${holiday.name}`,
      type: holiday.type,
      holidayName: holiday.name
    };
  }

  return {
    unavailable: false
  };
}

/**
 * Ensures a typed Record<string, CalendarHoliday> map covering the requested year
 */
export function getNormalizedHolidaysMap(year: number, customMap?: Record<string, CalendarHoliday>): Record<string, CalendarHoliday> {
  const yearPrefix = `${year}-`;
  const hasYearInCustom = customMap && Object.keys(customMap).some((k) => k.startsWith(yearPrefix));
  if (hasYearInCustom && customMap) {
    return customMap;
  }

  const baseYearMap: Record<string, CalendarHoliday> = {};
  if (holidaysCache[year]) {
    Object.assign(baseYearMap, holidaysCache[year]);
  } else {
    const local = getSPHolidaysForYear(year);
    Object.entries(local).forEach(([dateStr, item]) => {
      baseYearMap[dateStr] = {
        date: dateStr,
        name: item.name,
        type: item.type,
        isSchoolDay: false,
        source: 'local'
      };
    });
  }

  return customMap ? { ...baseYearMap, ...customMap } : baseYearMap;
}

/**
 * Returns list of holidays in a specific month for calendar view
 */
export function getMonthHolidaysSP(year: number, monthZeroIndexed: number, holidaysMap?: Record<string, CalendarHoliday>): CalendarHoliday[] {
  const effectiveHolidays = getNormalizedHolidaysMap(year, holidaysMap);
  const monthPrefix = `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}`;

  return Object.values(effectiveHolidays)
    .filter(h => h.date.startsWith(monthPrefix))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Alias requested: Preenche automaticamente os feriados nacionais e estaduais no calendário de tutoria via API/SEDUC-SP
 */
export const populateSPCalendarHolidays = fetchSPCalendarHolidays;

/**
 * Returns summary stats of holidays for a year (nacionais, estaduais_sp, recessos escolares)
 */
export function getYearHolidaysSummary(year: number, holidaysMap?: Record<string, CalendarHoliday>) {
  const effectiveHolidays = getNormalizedHolidaysMap(year, holidaysMap);
  const list = Object.values(effectiveHolidays);
  const nacionais = list.filter(h => h.type === 'nacional');
  const estaduais = list.filter(h => h.type === 'estadual_sp');
  const escolares = list.filter(h => h.type === 'escolar_sp');

  return {
    year,
    total: list.length,
    nacionaisCount: nacionais.length,
    estaduaisCount: estaduais.length,
    escolaresCount: escolares.length,
    list: list.sort((a, b) => a.date.localeCompare(b.date))
  };
}

// ---------- Helpers de Reagendamento Inteligente (Dias Letivos + Sem Conflito) ----------

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = (timeStr || '09:00').split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return 9 * 60;
  return h * 60 + m;
}

function minutesToTimeStr(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseDateSafe(input: string | Date): Date {
  if (input instanceof Date) {
    return new Date(input.getFullYear(), input.getMonth(), input.getDate(), 12, 0, 0);
  }
  const clean = input.split('T')[0];
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 12, 0, 0);
}

export interface SchedulableAppointment {
  id: string;
  studentName?: string;
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  tutorId?: string;
}

/**
 * Retorna a primeira data letiva (segunda a sexta, sem feriados nacionais/estaduais/recesso SP)
 * a partir de startDateInput (inclusive).
 */
export function getNextAvailableTutoringDate(
  startDateInput: string | Date = new Date(),
  holidaysMap?: Record<string, CalendarHoliday>,
  maxLookaheadDays: number = 90
): string {
  const cursor = parseDateSafe(startDateInput);
  for (let i = 0; i < maxLookaheadDays; i++) {
    const candidateStr = formatDateToISO(cursor);
    const availability = isDateUnavailableForTutoring(candidateStr, holidaysMap);
    if (!availability.unavailable) {
      return candidateStr;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return formatDateToISO(parseDateSafe(startDateInput));
}

/**
 * Verifica conflitos de horário com atendimentos ativos ('Agendado' ou 'Reagendado') na mesma data.
 */
export function findTimeConflictsForSlot<T extends SchedulableAppointment>(
  schedules: T[],
  date: string,
  startTime: string,
  endTime: string,
  excludeScheduleId?: string
): T[] {
  if (!date || !startTime || !endTime) return [];
  const startMin = parseTimeToMinutes(startTime);
  const endMin = parseTimeToMinutes(endTime);
  if (endMin <= startMin) return [];

  return schedules.filter((s) => {
    if (excludeScheduleId && s.id === excludeScheduleId) return false;
    if (s.date !== date) return false;
    if (s.status !== 'Agendado' && s.status !== 'Reagendado') return false;
    const sStart = parseTimeToMinutes(s.startTime);
    const sEnd = parseTimeToMinutes(s.endTime);
    return startMin < sEnd && sStart < endMin;
  });
}

export interface SuggestedRescheduleSlot {
  date: string;
  startTime: string;
  endTime: string;
  skippedUnavailableDays: number;
  skippedBusySlots: number;
}

/**
 * Sugere automaticamente a próxima data e horário livres para reagendamento:
 * - Pula sábados, domingos, feriados nacionais, feriados estaduais SP e recessos escolares;
 * - Evita conflitos com atendimentos já agendados/reagendados, buscando outro horário no dia letivo
 *   ou avançando para o próximo dia letivo disponível.
 */
export function findNextFreeRescheduleSlot(params: {
  schedules: SchedulableAppointment[];
  excludeScheduleId?: string;
  startFromDate?: string | Date;
  preferredStartTime?: string;
  preferredEndTime?: string;
  holidaysMap?: Record<string, CalendarHoliday>;
  maxDaysToSearch?: number;
}): SuggestedRescheduleSlot {
  const {
    schedules,
    excludeScheduleId,
    startFromDate,
    preferredStartTime = '09:00',
    preferredEndTime,
    holidaysMap,
    maxDaysToSearch = 60
  } = params;

  const prefStartMin = parseTimeToMinutes(preferredStartTime);
  const prefEndMin = preferredEndTime ? parseTimeToMinutes(preferredEndTime) : prefStartMin + 30;
  const durationMinutes = Math.max(15, Math.min(120, prefEndMin - prefStartMin || 30));

  // Por padrão inicia amanhã (ou na data informada)
  let cursor: Date;
  if (startFromDate) {
    cursor = parseDateSafe(startFromDate);
  } else {
    cursor = parseDateSafe(new Date());
    cursor.setDate(cursor.getDate() + 1);
  }

  let skippedUnavailableDays = 0;
  let skippedBusySlots = 0;

  // Janela padrão de atendimento escolar (07:30 às 17:30)
  const schoolStartMin = 7 * 60 + 30;
  const schoolEndMin = 17 * 60 + 30;

  for (let i = 0; i < maxDaysToSearch; i++) {
    const dateStr = formatDateToISO(cursor);
    const avail = isDateUnavailableForTutoring(dateStr, holidaysMap);

    if (avail.unavailable) {
      skippedUnavailableDays++;
      cursor.setDate(cursor.getDate() + 1);
      continue;
    }

    // Lista de horários candidatos no dia letivo: primeiro o horário preferido, depois grade escolar
    const candidateStarts: number[] = [];
    if (prefStartMin >= schoolStartMin && prefStartMin + durationMinutes <= schoolEndMin) {
      candidateStarts.push(prefStartMin);
    }
    for (let m = schoolStartMin; m + durationMinutes <= schoolEndMin; m += 30) {
      if (!candidateStarts.includes(m)) {
        candidateStarts.push(m);
      }
    }

    for (const candStart of candidateStarts) {
      const startStr = minutesToTimeStr(candStart);
      const endStr = minutesToTimeStr(candStart + durationMinutes);
      const conflicts = findTimeConflictsForSlot(
        schedules,
        dateStr,
        startStr,
        endStr,
        excludeScheduleId
      );
      if (conflicts.length === 0) {
        return {
          date: dateStr,
          startTime: startStr,
          endTime: endStr,
          skippedUnavailableDays,
          skippedBusySlots
        };
      }
      skippedBusySlots++;
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  // Fallback seguro em dia letivo
  const fallbackDate = getNextAvailableTutoringDate(cursor, holidaysMap);
  return {
    date: fallbackDate,
    startTime: minutesToTimeStr(prefStartMin),
    endTime: minutesToTimeStr(prefStartMin + durationMinutes),
    skippedUnavailableDays,
    skippedBusySlots
  };
}

export type RecurrenceFrequency = 'none' | 'weekly' | 'biweekly' | 'monthly';

export interface RecurringSlotPreview {
  occurrenceIndex: number;
  originalDate: string;
  date: string;
  startTime: string;
  endTime: string;
  adjustedForHolidayOrWeekend: boolean;
  adjustmentReason?: string;
  adjustedForConflict: boolean;
  hasConflictWarning: boolean;
}

/**
 * Gera uma série de ocorrências futuras (semanal, quinzenal ou mensal),
 * pulando automaticamente fins de semana e feriados/recessos do Calendário SP
 * e sugerindo horários sem conflito.
 */
export function generateRecurringScheduleDates(params: {
  startDate: string;
  startTime: string;
  endTime: string;
  frequency: RecurrenceFrequency;
  occurrencesCount: number;
  existingSchedules: SchedulableAppointment[];
  holidaysMap?: Record<string, CalendarHoliday>;
}): RecurringSlotPreview[] {
  const {
    startDate,
    startTime,
    endTime,
    frequency,
    occurrencesCount,
    existingSchedules,
    holidaysMap
  } = params;

  const count = frequency === 'none' ? 1 : Math.max(1, Math.min(24, occurrencesCount));
  const results: RecurringSlotPreview[] = [];
  const virtualSchedules: SchedulableAppointment[] = [...existingSchedules];

  const baseDate = parseDateSafe(startDate);

  for (let i = 0; i < count; i++) {
    const target = new Date(baseDate.getTime());
    if (frequency === 'weekly') {
      target.setDate(baseDate.getDate() + i * 7);
    } else if (frequency === 'biweekly') {
      target.setDate(baseDate.getDate() + i * 14);
    } else if (frequency === 'monthly') {
      target.setMonth(baseDate.getMonth() + i);
    }

    const originalDate = formatDateToISO(target);
    const origAvail = isDateUnavailableForTutoring(originalDate, holidaysMap);
    const nextValidDate = origAvail.unavailable
      ? getNextAvailableTutoringDate(target, holidaysMap)
      : originalDate;

    const initialConflicts = findTimeConflictsForSlot(
      virtualSchedules,
      nextValidDate,
      startTime,
      endTime
    );

    let chosenDate = nextValidDate;
    let chosenStart = startTime;
    let chosenEnd = endTime;
    let adjustedForConflict = false;

    if (initialConflicts.length > 0) {
      const suggestion = findNextFreeRescheduleSlot({
        schedules: virtualSchedules,
        startFromDate: nextValidDate,
        preferredStartTime: startTime,
        preferredEndTime: endTime,
        holidaysMap
      });
      chosenDate = suggestion.date;
      chosenStart = suggestion.startTime;
      chosenEnd = suggestion.endTime;
      adjustedForConflict = true;
    }

    const finalConflicts = findTimeConflictsForSlot(
      virtualSchedules,
      chosenDate,
      chosenStart,
      chosenEnd
    );

    results.push({
      occurrenceIndex: i + 1,
      originalDate,
      date: chosenDate,
      startTime: chosenStart,
      endTime: chosenEnd,
      adjustedForHolidayOrWeekend: origAvail.unavailable || chosenDate !== originalDate,
      adjustmentReason: origAvail.unavailable ? origAvail.reason : undefined,
      adjustedForConflict,
      hasConflictWarning: finalConflicts.length > 0
    });

    virtualSchedules.push({
      id: `virtual-rec-${i}`,
      date: chosenDate,
      startTime: chosenStart,
      endTime: chosenEnd,
      status: 'Agendado'
    });
  }

  return results;
}



