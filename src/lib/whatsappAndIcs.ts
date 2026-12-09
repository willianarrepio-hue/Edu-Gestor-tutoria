import { Student, TutoringSchedule, AgreementLog } from '../types';
import { safeFormatDate } from './utils';

export interface PhoneRecipientOption {
  id: string;
  label: string;
  rawPhone: string;
  normalizedPhone: string;
}

export function normalizeBrazilianWhatsAppPhone(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return '';
  if (digits.startsWith('55') && digits.length >= 12) {
    return digits;
  }
  return `55${digits}`;
}

export function getStudentPhoneRecipients(student: Student): PhoneRecipientOption[] {
  const candidates: { id: string; label: string; raw?: string }[] = [
    { id: 'mother', label: `Mãe${student.family?.motherName ? ` (${student.family.motherName.split(' ')[0]})` : ''}`, raw: student.family?.motherPhone },
    { id: 'father', label: `Pai${student.family?.fatherName ? ` (${student.family.fatherName.split(' ')[0]})` : ''}`, raw: student.family?.fatherPhone },
    { id: 'student', label: `Estudante (${student.name.split(' ')[0]})`, raw: student.phone }
  ];

  const seen = new Set<string>();
  const result: PhoneRecipientOption[] = [];

  candidates.forEach((c) => {
    const normalized = normalizeBrazilianWhatsAppPhone(c.raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push({
        id: c.id,
        label: c.label,
        rawPhone: c.raw || '',
        normalizedPhone: normalized
      });
    }
  });

  return result;
}

export function buildWhatsAppUrl(normalizedPhone: string, message: string): string {
  const encoded = encodeURIComponent(message);
  if (!normalizedPhone) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${normalizedPhone}?text=${encoded}`;
}

export function getFamilyPortalUrl(studentId: string): string {
  if (typeof window === 'undefined') return `/?family=${studentId}`;
  let origin = window.location.origin;
  if (origin.includes('-dev-')) {
    origin = origin.replace('-dev-', '-pre-');
  }
  const path = window.location.pathname.replace(/\/+$/, '');
  return `${origin}${path}/?family=${studentId}`;
}

export type WhatsAppTemplateType = 'lembrete' | 'resumo' | 'alerta' | 'portal';

export function buildWhatsAppTemplateMessage(params: {
  template: WhatsAppTemplateType;
  student: Student;
  nextSchedule?: TutoringSchedule | null;
  attendancePct?: number;
  criticalSubjects?: string[];
  agreements?: AgreementLog[];
}): string {
  const { template, student, nextSchedule, attendancePct, criticalSubjects = [], agreements = [] } = params;
  const firstName = student.name.split(' ')[0];
  const portalUrl = getFamilyPortalUrl(student.id);
  const tutor = student.tutorName || 'Professor(a) Tutor(a)';

  if (template === 'lembrete') {
    if (nextSchedule) {
      const formattedDate = safeFormatDate(nextSchedule.date, 'dd/MM/yyyy');
      return (
        `Olá! Aqui é ${tutor} (Tutoria Escolar - ${student.class}).\n\n` +
        `Lembramos que o próximo atendimento de tutoria do(a) estudante *${student.name}* está agendado para:\n` +
        `Data: ${formattedDate}\n` +
        `Horário: ${nextSchedule.startTime} às ${nextSchedule.endTime}\n` +
        (nextSchedule.agenda ? `Pauta: ${nextSchedule.agenda}\n` : '') +
        `\nPor favor, confirme a leitura no Portal da Família:\n${portalUrl}`
      );
    }
    return (
      `Olá! Aqui é ${tutor} (Tutoria Escolar - ${student.class}).\n\n` +
      `Gostaria de alinhar o próximo atendimento de tutoria do(a) estudante *${student.name}*.\n` +
      `Acesse o Portal da Família para acompanhar a ficha:\n${portalUrl}`
    );
  }

  if (template === 'alerta') {
    const details: string[] = [];
    if (typeof attendancePct === 'number' && attendancePct < 80) {
      details.push(`- Frequência geral atual: ${attendancePct}% (abaixo da meta de 80%)`);
    }
    if (criticalSubjects.length > 0) {
      details.push(`- Disciplinas que precisam de reforço (< 5,0): ${criticalSubjects.join(', ')}`);
    }
    const overdueCount = agreements.filter((a) => a.status === 'Em Atraso').length;
    if (overdueCount > 0) {
      details.push(`- ${overdueCount} combinado(s) em atraso aguardando acompanhamento`);
    }
    const detailsText =
      details.length > 0
        ? details.join('\n')
        : `- Acompanhamento preventivo de frequência e desempenho escolar`;

    return (
      `Olá! Aqui é ${tutor}, tutor(a) do(a) estudante *${student.name}* (${student.class}).\n\n` +
      `Identificamos pontos importantes no acompanhamento que merecem nossa atenção conjunta:\n` +
      `${detailsText}\n\n` +
      `Contamos com a parceria da família para apoiar ${firstName}. Confira os detalhes e confirme ciência no Portal da Família:\n${portalUrl}`
    );
  }

  if (template === 'resumo') {
    const activeAgreements = agreements
      .filter((a) => a.status !== 'Concluído')
      .slice(0, 3)
      .map((a) => `• ${a.content}`)
      .join('\n');

    return (
      `Olá! Segue o resumo de tutoria do(a) estudante *${student.name}* (${student.class}):\n\n` +
      (typeof attendancePct === 'number' ? `Frequência acompanhada: ${attendancePct}%\n` : '') +
      (activeAgreements
        ? `Combinados recentes em acompanhamento:\n${activeAgreements}\n\n`
        : 'Seguimos acompanhando a rotina e o Projeto de Vida.\n\n') +
      `Veja o boletim completo e evolução no Portal da Família:\n${portalUrl}\n\n` +
      `Atenciosamente,\n${tutor}`
    );
  }

  return (
    `Olá! Aqui é ${tutor} (Programa de Tutoria Escolar).\n\n` +
    `Compartilho o link exclusivo do Portal da Família para acompanhar a frequência, notas, combinados e próximos atendimentos de *${student.name}* (${student.class}):\n\n` +
    `${portalUrl}\n\n` +
    `O portal funciona sem necessidade de criar conta e também pode ser consultado off-line após o primeiro acesso.`
  );
}

// ---------- Exportação .ICS (Compatível com Google Calendar, Apple Calendar e Outlook) ----------

function formatDateTimeToIcsUtc(dateStr: string, timeStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '09:00').split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 9, mm || 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T` +
    `${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00Z`
  );
}

function escapeIcsText(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function buildScheduleIcsContent(schedule: TutoringSchedule, tutorName?: string): string {
  const dtStart = formatDateTimeToIcsUtc(schedule.date, schedule.startTime);
  const dtEnd = formatDateTimeToIcsUtc(schedule.date, schedule.endTime);
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const summary = escapeIcsText(`Tutoria: ${schedule.studentName} (${schedule.studentClass})`);
  const description = escapeIcsText(
    `Tipo: ${schedule.type}\nStatus: ${schedule.status}\n` +
      (tutorName ? `Tutor: ${tutorName}\n` : '') +
      `Pauta: ${schedule.agenda || 'Atendimento de acompanhamento individual'}`
  );

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//EduManage//Tutoria Escolar//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${schedule.id}@edumanage.local`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${description}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT30M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${summary}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
}

export function downloadScheduleIcs(schedule: TutoringSchedule, tutorName?: string) {
  const content = buildScheduleIcsContent(schedule, tutorName);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeStudent = schedule.studentName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_');
  link.href = url;
  link.download = `tutoria_${safeStudent}_${schedule.date}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
