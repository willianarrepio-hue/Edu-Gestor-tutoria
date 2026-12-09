import { Student, AgreementLog, TutoringSchedule } from '../types';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

export interface EmailNotificationPayload {
  subject: string;
  to: string[];
  html: string;
  text: string;
  studentName: string;
  studentClass: string;
  tutorName: string;
  recordDate: string;
  category: string;
  type: string;
  nextSchedule?: TutoringSchedule | null;
}

/**
 * Robustly parses and extracts valid unique email addresses from strings, arrays,
 * handling comma, semicolon, space delimiters.
 */
export function extractValidEmails(input: unknown): string[] {
  if (!input) return [];
  const rawList: string[] = Array.isArray(input) ? input : [String(input)];
  const result: string[] = [];

  rawList.forEach(item => {
    if (typeof item === 'string') {
      const parts = item.split(/[,;\s]+/);
      parts.forEach(p => {
        const clean = p.trim().toLowerCase();
        // Basic RFC-like check: must contain @ and a period after @
        if (clean.includes('@') && clean.indexOf('.') > clean.indexOf('@') + 1) {
          if (!result.includes(clean)) {
            result.push(clean);
          }
        }
      });
    }
  });

  return result;
}

export function generateTutoringEmailTemplate(
  student: Student,
  agreement: Omit<AgreementLog, 'id'> & { id?: string },
  nextSchedule?: TutoringSchedule | null,
  tutorEmail?: string
): EmailNotificationPayload {
  const recordDateFormatted = format(new Date(agreement.date), "dd 'de' MMMM 'de' yyyy", { locale: ptBR });
  const subject = `[Tutoria Academic] Novo Registro de Acompanhamento - ${student.name} - ${format(new Date(agreement.date), 'dd/MM/yyyy')}`;

  // Recipients (all valid student + parent/family emails)
  const recipients = extractValidEmails([
    student.studentEmail,
    student.email,
    student.parentEmails,
    (student as any).parentEmail,
    (student.family as any)?.email,
    (student.family as any)?.fatherEmail,
    (student.family as any)?.motherEmail,
    student.family?.fatherPhone?.includes('@') ? student.family.fatherPhone : null,
    student.family?.motherPhone?.includes('@') ? student.family.motherPhone : null
  ]);

  // Type Label
  let typeLabel = 'Registro de Tutoria';
  let typeColor = '#2563eb';
  let typeBadgeBg = '#eff6ff';
  if (agreement.type === 'ocorrencia') {
    typeLabel = 'Registro de Alinhamento / Ocorrência';
    typeColor = '#d97706';
    typeBadgeBg = '#fffbeb';
  } else if (agreement.type === 'fazer') {
    typeLabel = 'Combinado: O que fazer (Ação Positiva)';
    typeColor = '#059669';
    typeBadgeBg = '#ecfdf5';
  } else if (agreement.type === 'nao-fazer') {
    typeLabel = 'Combinado: O que NÃO fazer';
    typeColor = '#dc2626';
    typeBadgeBg = '#fef2f2';
  }

  // Next schedule text & html
  let nextScheduleHtml = '';
  let nextScheduleText = '';
  if (nextSchedule) {
    const nextDateFormatted = format(new Date(nextSchedule.date + 'T12:00:00'), "EEEE, dd 'de' MMMM 'de' yyyy", { locale: ptBR });
    nextScheduleHtml = `
      <div style="margin-top: 24px; padding: 18px 20px; background: linear-gradient(135deg, #eef2ff 0%, #e0e7ff 100%); border: 1px solid #c7d2fe; border-radius: 14px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td style="vertical-align: top; width: 32px; padding-right: 12px;">
              <div style="width: 32px; height: 32px; background-color: #4f46e5; border-radius: 8px; text-align: center; line-height: 32px; color: #ffffff; font-size: 16px;">
                📅
              </div>
            </td>
            <td>
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #4338ca; margin-bottom: 2px;">
                Próxima Sessão Agendada
              </div>
              <div style="font-size: 15px; font-weight: 700; color: #1e1b4b; margin-bottom: 4px;">
                ${nextDateFormatted} • ${nextSchedule.startTime} às ${nextSchedule.endTime}
              </div>
              <div style="font-size: 12px; color: #3730a3; line-height: 1.4;">
                <strong>Tipo:</strong> ${nextSchedule.type} ${nextSchedule.agenda ? `• <strong>Pauta:</strong> ${nextSchedule.agenda}` : ''}
              </div>
            </td>
          </tr>
        </table>
      </div>
    `;
    nextScheduleText = `\n\n--- PRÓXIMO ATENDIMENTO AGENDADO ---\nData: ${nextDateFormatted}\nHorário: ${nextSchedule.startTime} às ${nextSchedule.endTime}\nTipo: ${nextSchedule.type}${nextSchedule.agenda ? `\nPauta: ${nextSchedule.agenda}` : ''}`;
  } else {
    nextScheduleHtml = `
      <div style="margin-top: 20px; padding: 14px 18px; background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; font-size: 12px; color: #64748b; text-align: center;">
        📌 <em>Nenhum atendimento futuro agendado no momento. Em caso de dúvidas, contate a coordenação ou o tutor responsável.</em>
      </div>
    `;
  }

  // Linked ToDo / NotToDo HTML
  let linkedActionHtml = '';
  let linkedActionText = '';
  if (agreement.linkedToDo || agreement.linkedNotToDo) {
    linkedActionHtml = `
      <div style="margin-top: 18px; padding-top: 18px; border-top: 1px dashed #e2e8f0;">
        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #64748b; margin-bottom: 10px;">
          Plano de Ação Firmado
        </div>
        ${agreement.linkedToDo ? `
          <div style="margin-bottom: 10px; padding: 12px 14px; background-color: #f0fdf4; border-left: 4px solid #16a34a; border-radius: 6px;">
            <div style="font-size: 11px; font-weight: 800; color: #15803d; text-transform: uppercase; margin-bottom: 2px;">✅ O que fazer (Compromisso)</div>
            <div style="font-size: 13px; font-weight: 600; color: #166534;">${agreement.linkedToDo}</div>
          </div>
        ` : ''}
        ${agreement.linkedNotToDo ? `
          <div style="padding: 12px 14px; background-color: #fef2f2; border-left: 4px solid #dc2626; border-radius: 6px;">
            <div style="font-size: 11px; font-weight: 800; color: #b91c1c; text-transform: uppercase; margin-bottom: 2px;">❌ O que evitar / NÃO fazer</div>
            <div style="font-size: 13px; font-weight: 600; color: #991b1b;">${agreement.linkedNotToDo}</div>
          </div>
        ` : ''}
      </div>
    `;

    if (agreement.linkedToDo) linkedActionText += `\n- [O QUE FAZER]: ${agreement.linkedToDo}`;
    if (agreement.linkedNotToDo) linkedActionText += `\n- [O QUE NÃO FAZER]: ${agreement.linkedNotToDo}`;
  }

  // Deadline HTML
  let deadlineHtml = '';
  let deadlineText = '';
  if (agreement.deadline) {
    const deadlineFormatted = format(new Date(agreement.deadline + 'T12:00:00'), 'dd/MM/yyyy');
    deadlineHtml = `
      <div style="margin-top: 12px; display: inline-block; padding: 6px 12px; background-color: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; font-size: 11px; font-weight: 700; color: #047857;">
        ⏰ Prazo Limite Acordado: <strong>${deadlineFormatted}</strong>
      </div>
    `;
    deadlineText = `\nPrazo Limite: ${deadlineFormatted}`;
  }

  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f1f5f9; padding: 30px 15px;">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.01); border: 1px solid #e2e8f0;">
          
          <!-- Header Banner -->
          <tr>
            <td style="padding: 30px 32px 24px 32px; background: linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%); text-align: left;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td>
                    <span style="display: inline-block; padding: 4px 10px; background: rgba(255,255,255,0.2); border-radius: 20px; font-size: 10px; font-weight: 800; color: #ffffff; letter-spacing: 0.15em; text-transform: uppercase;">
                      Tutoria Individual &bull; Acompanhamento
                    </span>
                    <h1 style="margin: 10px 0 4px 0; font-size: 22px; font-weight: 900; color: #ffffff; letter-spacing: -0.02em;">
                      ${student.name}
                    </h1>
                    <div style="font-size: 13px; font-weight: 600; color: #bfdbfe;">
                      Turma: ${student.class} &bull; Data: ${recordDateFormatted}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body Content -->
          <tr>
            <td style="padding: 28px 32px;">
              
              <!-- Greeting & Tutor Info -->
              <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6; color: #334155;">
                Olá, <strong>${student.name}</strong> e familiares,
              </p>
              <p style="margin: 0 0 20px 0; font-size: 13px; line-height: 1.6; color: #475569;">
                Informamos que um novo registro de tutoria e alinhamento pedagógico foi lançado pelo professor(a) tutor(a) <strong>${student.tutorName || 'Tutor Responsável'}</strong>.
              </p>

              <!-- Evolution / Agreement Highlight Card -->
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 20px; margin-bottom: 20px;">
                <div style="margin-bottom: 12px;">
                  <span style="display: inline-block; padding: 4px 10px; background-color: ${typeBadgeBg}; color: ${typeColor}; border: 1px solid ${typeColor}33; border-radius: 20px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em;">
                    ${typeLabel}
                  </span>
                  <span style="display: inline-block; margin-left: 6px; padding: 4px 10px; background-color: #f1f5f9; color: #64748b; border-radius: 20px; font-size: 11px; font-weight: 700; text-transform: uppercase;">
                    Categoria: ${agreement.category}
                  </span>
                </div>

                <div style="font-size: 14px; font-weight: 600; line-height: 1.6; color: #1e293b;">
                  ${agreement.content}
                </div>

                ${deadlineHtml}
                ${linkedActionHtml}
              </div>

              <!-- Next Tutoring Reminder -->
              ${nextScheduleHtml}

              <!-- Portal Access Tip -->
              <div style="margin-top: 24px; padding: 14px 18px; background-color: #faf5ff; border: 1px solid #f3e8ff; border-radius: 12px;">
                <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                  <tr>
                    <td style="font-size: 12px; color: #6b21a8; line-height: 1.5;">
                      🔐 <strong>Acesso Familiar:</strong> Pais e responsáveis podem acompanhar todas as anotações, sonhos e notas do estudante a qualquer momento escaneando o QR Code da ficha ou acessando com a senha familiar cadastrada.
                    </td>
                  </tr>
                </table>
              </div>

            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 32px 28px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
              <p style="margin: 0 0 6px 0; font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.1em;">
                Sistema de Gestão de Tutoria &bull; Secretaria da Educação
              </p>
              <p style="margin: 0; font-size: 11px; color: #94a3b8; line-height: 1.4;">
                Este é um e-mail gerado automaticamente pelo sistema de tutoria. Tutor: ${student.tutorName} (${tutorEmail || student.tutorContact || 'tutor@escola.sp.gov.br'})
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;

  const text = `
=== TUTORIA ACADEMIC - NOVO REGISTRO DE ACOMPANHAMENTO ===
Estudante: ${student.name} (Turma: ${student.class})
Data do Atendimento: ${recordDateFormatted}
Tutor(a) Responsável: ${student.tutorName}

--- DETALHES DO REGISTRO ---
Categoria: ${agreement.category}
Tipo: ${typeLabel}
Descrição: ${agreement.content}${deadlineText}${linkedActionText}
${nextScheduleText}

Acompanhamento Familiar: Utilize sua senha cadastrada para acessar o portal familiar.
Sistema de Gestão de Tutoria Escolar.
  `.trim();

  return {
    subject,
    to: recipients,
    html,
    text,
    studentName: student.name,
    studentClass: student.class,
    tutorName: student.tutorName,
    recordDate: recordDateFormatted,
    category: agreement.category,
    type: agreement.type,
    nextSchedule
  };
}
