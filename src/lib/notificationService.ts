import { collection, query, where, doc } from 'firebase/firestore';
import { db, auth } from './firebase';
import { safeGetDoc, safeSetDoc, safeGetDocs } from './offlineSync';
import { Student, AgreementLog, TutoringSchedule } from '../types';
import { generateTutoringEmailTemplate, EmailNotificationPayload, extractValidEmails } from './emailTemplate';

export { extractValidEmails };

export interface NotificationResult {
  success: boolean;
  recipients: string[];
  sentAt: string;
  deliveryStatus: 'enviado' | 'desativado' | 'sem_destinatario' | 'falha' | 'pendente_disparo';
  message: string;
  payload?: EmailNotificationPayload;
  gmailComposeUrl?: string;
  mailtoUrl?: string;
}

export const STORAGE_WEBHOOK_KEY = 'TUTORING_EMAIL_WEBHOOK_URL';
export const STORAGE_AUTO_GMAIL_KEY = 'TUTORING_AUTO_OPEN_GMAIL';

let inMemoryWebhookUrl = '';

/**
 * Gets the configured Webhook / Google Apps Script URL
 */
export function getStoredWebhookUrl(): string {
  if (inMemoryWebhookUrl && inMemoryWebhookUrl.startsWith('http')) {
    return inMemoryWebhookUrl;
  }

  try {
    const local = localStorage.getItem(STORAGE_WEBHOOK_KEY);
    if (local && local.trim().startsWith('http')) {
      inMemoryWebhookUrl = local.trim();
      return local.trim();
    }
  } catch {}

  if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_APPS_SCRIPT_EMAIL_WEBHOOK) {
    const envUrl = (import.meta as any).env.VITE_APPS_SCRIPT_EMAIL_WEBHOOK.trim();
    if (envUrl.startsWith('http')) {
      inMemoryWebhookUrl = envUrl;
      return envUrl;
    }
  }

  return '';
}

/**
 * Synchronizes webhook URL from Firestore settings/email_config
 */
export async function syncWebhookConfigFromFirestore(): Promise<string> {
  try {
    const snap = await safeGetDoc(doc(db, 'settings', 'email_config'));
    if (snap.exists()) {
      const data = snap.data();
      if (data?.webhookUrl && typeof data.webhookUrl === 'string' && data.webhookUrl.trim().startsWith('http')) {
        const url = data.webhookUrl.trim();
        inMemoryWebhookUrl = url;
        try {
          localStorage.setItem(STORAGE_WEBHOOK_KEY, url);
        } catch {}
        return url;
      }
    }
  } catch (e) {
    console.warn('Could not sync email config from Firestore:', e);
  }
  return getStoredWebhookUrl();
}

/**
 * Saves the Webhook URL to localStorage and syncs to Firestore
 */
export async function setStoredWebhookUrl(url: string): Promise<void> {
  const cleanUrl = url ? url.trim() : '';
  inMemoryWebhookUrl = cleanUrl;
  try {
    if (!cleanUrl) {
      localStorage.removeItem(STORAGE_WEBHOOK_KEY);
    } else {
      localStorage.setItem(STORAGE_WEBHOOK_KEY, cleanUrl);
    }
  } catch (err) {
    console.warn('Could not save webhook URL to localStorage:', err);
  }

  // Persist to Firestore settings so all tutors share the config
  try {
    await safeSetDoc(
      doc(db, 'settings', 'email_config'),
      {
        webhookUrl: cleanUrl,
        updatedAt: new Date().toISOString()
      },
      { merge: true },
      'Configuração de E-mail'
    );
  } catch (err) {
    console.warn('Could not persist webhook config to Firestore:', err);
  }
}

/**
 * Checks if auto-dispatch is configured
 */
export function isAutoDispatchConfigured(): boolean {
  const url = getStoredWebhookUrl();
  return Boolean(url && url.startsWith('http'));
}

/**
 * Checks if the user prefers to automatically open Gmail upon saving
 */
export function getAutoOpenGmailPref(): boolean {
  try {
    return localStorage.getItem(STORAGE_AUTO_GMAIL_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAutoOpenGmailPref(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_AUTO_GMAIL_KEY, enabled ? 'true' : 'false');
  } catch {}
}

/**
 * Safely opens a URL in a new window/tab, handling pop-up blockers
 */
export function safeOpenWindow(url: string): boolean {
  if (!url) return false;
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(win);
  } catch (e) {
    console.warn('Window open blocked:', e);
    return false;
  }
}

/**
 * Searches Firestore for the next upcoming scheduled tutoring session for this student
 */
export async function fetchNextTutoringSchedule(studentId: string): Promise<TutoringSchedule | null> {
  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const schedulesRef = collection(db, 'schedules');
    const uid = auth.currentUser?.uid;
    const q = uid
      ? query(
          schedulesRef,
          where('studentId', '==', studentId),
          where('tutorId', '==', uid)
        )
      : query(
          schedulesRef,
          where('studentId', '==', studentId)
        );

    const snapshot = await safeGetDocs(q);
    const schedules: TutoringSchedule[] = [];

    snapshot.forEach(doc => {
      const data = doc.data() as TutoringSchedule;
      schedules.push({ ...data, id: doc.id });
    });

    // Filter status Agendado / Reagendado and date >= todayStr, sorted by date & startTime ascending
    const upcoming = schedules
      .filter(s => (s.status === 'Agendado' || s.status === 'Reagendado') && s.date >= todayStr)
      .sort((a, b) => {
        const dateA = `${a.date}T${a.startTime || '00:00'}`;
        const dateB = `${b.date}T${b.startTime || '00:00'}`;
        return dateA.localeCompare(dateB);
      });

    return upcoming[0] || null;
  } catch (err) {
    console.warn('Could not fetch upcoming schedule for notification:', err);
    return null;
  }
}

/**
 * Creates a pre-filled mailto link for direct client fallback
 */
export function createMailtoLink(payload: EmailNotificationPayload): string {
  const toStr = payload.to.join(',');
  const subjectEncoded = encodeURIComponent(payload.subject);
  const bodyEncoded = encodeURIComponent(payload.text);
  return `mailto:${toStr}?subject=${subjectEncoded}&body=${bodyEncoded}`;
}

/**
 * Creates a direct Web Gmail compose link that opens the browser Gmail web interface
 * pre-filled with recipients, subject, and body text.
 */
export function createGmailComposeLink(payload: EmailNotificationPayload): string {
  const toStr = payload.to.join(',');
  const subjectEncoded = encodeURIComponent(payload.subject);
  const bodyEncoded = encodeURIComponent(payload.text);
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(toStr)}&su=${subjectEncoded}&body=${bodyEncoded}`;
}

/**
 * Tests a Webhook connection by dispatching a test ping
 */
export async function testWebhook(webhookUrl: string, targetEmail: string): Promise<{ success: boolean; message: string }> {
  try {
    const testPayload = {
      to: [targetEmail],
      subject: '[Teste de Integração] Envio de E-mails EduManage Tutoria',
      studentName: 'Aluno de Teste',
      recordDate: new Date().toLocaleDateString('pt-BR'),
      text: `Olá!\n\nEste é um e-mail de teste confirmando que sua integração via Google Apps Script / Webhook com o EduManage está funcionando 100% perfeitamente.\n\nData do disparo: ${new Date().toLocaleString('pt-BR')}\nDestinatário: ${targetEmail}`,
      html: `
        <div style="font-family: sans-serif; padding: 24px; background: #f0fdf4; border: 1px solid #86efac; border-radius: 16px; max-width: 500px;">
          <h2 style="color: #166534; margin-top: 0;">✅ Integração de E-mail Ativa!</h2>
          <p style="color: #15803d; line-height: 1.5;">Este e-mail confirma que o disparo automático em segundo plano do <strong>EduManage</strong> via Google Apps Script está funcionando corretamente.</p>
          <p style="font-size: 12px; color: #166534; border-top: 1px solid #bbf7d0; padding-top: 10px; margin-bottom: 0;">Disparado em: ${new Date().toLocaleString('pt-BR')}</p>
        </div>
      `
    };

    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testPayload),
      mode: 'no-cors'
    });

    return {
      success: true,
      message: `Disparo de teste enviado para "${targetEmail}"! Verifique a caixa de entrada (e pasta de spam caso necessário).`
    };
  } catch (err) {
    return {
      success: false,
      message: `Falha ao acionar webhook: ${err instanceof Error ? err.message : 'Erro de conexão'}`
    };
  }
}

/**
 * Main routine to dispatch or prepare the tutoring follow-up email notification
 */
export async function sendTutoringFollowupNotification(
  student: Student,
  agreement: Omit<AgreementLog, 'id'> & { id?: string },
  options: {
    enabled: boolean;
    notifyStudent: boolean;
    notifyParents: boolean;
    tutorEmail?: string;
    overrideRecipients?: string[];
  }
): Promise<NotificationResult> {
  const nowIso = new Date().toISOString();

  // If tutor explicitly disabled notification
  if (!options.enabled) {
    return {
      success: false,
      recipients: [],
      sentAt: nowIso,
      deliveryStatus: 'desativado',
      message: 'Notificação por e-mail desativada pelo tutor.'
    };
  }

  // Compile list of target recipients based on options
  const recipients: string[] = [];

  if (options.overrideRecipients && options.overrideRecipients.length > 0) {
    const valid = extractValidEmails(options.overrideRecipients);
    valid.forEach(e => {
      if (!recipients.includes(e)) recipients.push(e);
    });
  } else {
    if (options.notifyStudent) {
      const sEmails = extractValidEmails([student.studentEmail, student.email]);
      sEmails.forEach(e => {
        if (!recipients.includes(e)) recipients.push(e);
      });
    }
    if (options.notifyParents) {
      const pEmails = extractValidEmails([
        student.parentEmails,
        (student as any).parentEmail,
        (student.family as any)?.email,
        (student.family as any)?.fatherEmail,
        (student.family as any)?.motherEmail,
        student.family?.fatherPhone?.includes('@') ? student.family.fatherPhone : null,
        student.family?.motherPhone?.includes('@') ? student.family.motherPhone : null
      ]);
      pEmails.forEach(e => {
        if (!recipients.includes(e)) recipients.push(e);
      });
    }
  }

  if (recipients.length === 0) {
    return {
      success: false,
      recipients: [],
      sentAt: nowIso,
      deliveryStatus: 'sem_destinatario',
      message: 'Nenhum e-mail de estudante ou responsável válido cadastrado no perfil.'
    };
  }

  // Fetch next upcoming schedule for highlight card
  const nextSchedule = await fetchNextTutoringSchedule(student.id);

  // Generate payload
  const payload = generateTutoringEmailTemplate(
    student,
    agreement,
    nextSchedule,
    options.tutorEmail
  );
  // Override recipients to strictly match selection
  payload.to = recipients;

  const gmailComposeUrl = createGmailComposeLink(payload);
  const mailtoUrl = createMailtoLink(payload);

  // Check if webhook / Apps Script is configured
  const webhookUrl = getStoredWebhookUrl();

  if (webhookUrl && webhookUrl.startsWith('http')) {
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        mode: 'no-cors' // Allows Google Apps Script Web App calls without CORS blocks
      });
      
      console.log('Automated email trigger dispatched via webhook to:', recipients);

      return {
        success: true,
        recipients,
        sentAt: nowIso,
        deliveryStatus: 'enviado',
        message: `Notificação enviada com sucesso em segundo plano para ${recipients.length} destinatário(s)!`,
        payload,
        gmailComposeUrl,
        mailtoUrl
      };
    } catch (err) {
      console.warn('Webhook dispatch error:', err);
      return {
        success: false,
        recipients,
        sentAt: nowIso,
        deliveryStatus: 'falha',
        message: `Falha ao disparar e-mail via Webhook: ${err instanceof Error ? err.message : 'Erro na requisição'}`,
        payload,
        gmailComposeUrl,
        mailtoUrl
      };
    }
  }

  // If no webhook configured: return pendente_disparo with clear links and instruction
  console.info('[Tutoria Email Service] Webhook de segundo plano não configurado. Disponibilizando links diretos de disparo (Gmail/Mailto). Destinatários:', recipients);

  return {
    success: false,
    recipients,
    sentAt: nowIso,
    deliveryStatus: 'pendente_disparo',
    message: `Combinado salvo! O webhook de envio automático em segundo plano ainda não foi configurado. Dispare agora diretamente pelo Gmail ou configure o Google Apps Script.`,
    payload,
    gmailComposeUrl,
    mailtoUrl
  };
}
