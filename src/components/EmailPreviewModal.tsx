import React, { useState } from 'react';
import { motion } from 'motion/react';
import { 
  X, Mail, CheckCircle, Send, ExternalLink, Copy, Check, Calendar, 
  AlertCircle, Settings2, Sparkles 
} from 'lucide-react';
import { EmailNotificationPayload } from '../lib/emailTemplate';
import { 
  createMailtoLink, 
  createGmailComposeLink, 
  isAutoDispatchConfigured 
} from '../lib/notificationService';
import { EmailConfigModal } from './EmailConfigModal';

interface EmailPreviewModalProps {
  isOpen: boolean;
  payload: EmailNotificationPayload;
  onClose: () => void;
  onReSend?: () => Promise<void> | void;
  isSending?: boolean;
  auditInfo?: {
    emailNotified?: boolean;
    emailSentAt?: string;
    emailRecipients?: string[];
    emailDeliveryStatus?: string;
    emailDeliveryMessage?: string;
  };
}

export const EmailPreviewModal: React.FC<EmailPreviewModalProps> = ({
  isOpen,
  payload,
  onClose,
  onReSend,
  isSending = false,
  auditInfo
}) => {
  const [activeTab, setActiveTab] = useState<'preview' | 'text'>('preview');
  const [copied, setCopied] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);

  if (!isOpen) return null;

  const handleCopyText = () => {
    navigator.clipboard.writeText(payload.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const mailtoHref = createMailtoLink(payload);
  const gmailHref = createGmailComposeLink(payload);
  const autoConfigured = isAutoDispatchConfigured();

  return (
    <>
      <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 15 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 15 }}
          className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5 bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center border border-white/20">
                <Mail size={20} className="text-blue-300" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[9px] font-black uppercase tracking-widest bg-blue-500/30 text-blue-200 px-2 py-0.5 rounded-full border border-blue-400/30">
                    Notificação de Combinado
                  </span>
                  {auditInfo?.emailNotified || auditInfo?.emailDeliveryStatus === 'enviado' ? (
                    <span className="text-[9px] font-black uppercase tracking-widest bg-emerald-500/30 text-emerald-200 px-2 py-0.5 rounded-full border border-emerald-400/30 flex items-center gap-1">
                      <CheckCircle size={10} /> Enviado
                    </span>
                  ) : auditInfo?.emailDeliveryStatus === 'pendente_disparo' ? (
                    <span className="text-[9px] font-black uppercase tracking-widest bg-amber-500/30 text-amber-200 px-2 py-0.5 rounded-full border border-amber-400/30 flex items-center gap-1">
                      <AlertCircle size={10} /> Disparo Manual Disponível
                    </span>
                  ) : null}
                </div>
                <h3 className="text-base font-black tracking-tight text-white mt-0.5">
                  Visualização do E-mail para Estudante e Família
                </h3>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setConfigOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white transition-all border border-white/20"
                title="Configurar integração automática com Google Apps Script"
              >
                <Settings2 size={14} />
                <span className="hidden sm:inline">Configurar Envio</span>
              </button>
              <button
                onClick={onClose}
                className="rounded-xl p-2 text-blue-200 hover:bg-white/10 hover:text-white transition-all"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Info Header / Meta */}
          <div className="bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 px-6 py-3.5 space-y-2 text-xs">
            
            {/* Automatic vs Manual Notice */}
            {!autoConfigured && (
              <div className="bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800 p-2.5 rounded-xl flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <AlertCircle size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    O envio automático invisível requer configuração do <strong>Google Apps Script</strong>. Use o botão <strong>"Enviar Agora no Gmail"</strong> abaixo para disparar imediatamente com 1 clique!
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setConfigOpen(true)}
                  className="shrink-0 px-2.5 py-1 bg-amber-200 dark:bg-amber-900 hover:bg-amber-300 dark:hover:bg-amber-800 text-amber-950 dark:text-amber-100 rounded-lg font-bold text-[10px] transition-all"
                >
                  Configurar
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-400 dark:text-slate-500 uppercase text-[10px] tracking-wider">Para:</span>
                <div className="flex flex-wrap gap-1.5">
                  {payload.to.length > 0 ? (
                    payload.to.map(email => (
                      <span key={email} className="bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 font-bold px-2 py-0.5 rounded-md text-[11px]">
                        {email}
                      </span>
                    ))
                  ) : (
                    <span className="bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold px-2 py-0.5 rounded-md text-[11px] flex items-center gap-1">
                      <AlertCircle size={12} /> Nenhum e-mail de destino cadastrado
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-1">
                <button
                  onClick={() => setActiveTab('preview')}
                  className={`px-3 py-1 text-[10px] font-black uppercase rounded-md transition-all ${
                    activeTab === 'preview' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Visual (HTML)
                </button>
                <button
                  onClick={() => setActiveTab('text')}
                  className={`px-3 py-1 text-[10px] font-black uppercase rounded-md transition-all ${
                    activeTab === 'text' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Texto Puro
                </button>
              </div>
            </div>

            {/* Audit History Banner if available */}
            {auditInfo && (
              <div className="bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl p-2.5 text-[11px] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-black text-blue-900 dark:text-blue-200 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                    <CheckCircle size={12} className="text-blue-600 dark:text-blue-400" />
                    Histórico deste Combinado
                  </span>
                  <span className="font-bold text-blue-800 dark:text-blue-300 text-[10px]">
                    {auditInfo.emailSentAt ? `Registrado em ${new Date(auditInfo.emailSentAt).toLocaleString('pt-BR')}` : ''}
                  </span>
                </div>
                {auditInfo.emailDeliveryMessage && (
                  <p className="text-blue-800 dark:text-blue-300 font-semibold">{auditInfo.emailDeliveryMessage}</p>
                )}
                {auditInfo.emailRecipients && auditInfo.emailRecipients.length > 0 && (
                  <p className="text-blue-900 dark:text-blue-200 text-[10px]">
                    Destinatários registrados: <strong className="font-bold">{auditInfo.emailRecipients.join(', ')}</strong>
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-400 dark:text-slate-500 uppercase text-[10px] tracking-wider">Assunto:</span>
              <span className="font-bold text-slate-800 dark:text-slate-100 text-[12px]">{payload.subject}</span>
            </div>

            {payload.nextSchedule && (
              <div className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-400 font-bold text-[11px] pt-0.5">
                <Calendar size={12} />
                <span>Próxima sessão vinculada: {payload.nextSchedule.date} às {payload.nextSchedule.startTime} ({payload.nextSchedule.type})</span>
              </div>
            )}
          </div>

          {/* Content Viewport */}
          <div className="flex-1 overflow-y-auto p-6 bg-slate-100/60 dark:bg-slate-950/70">
            {activeTab === 'preview' ? (
              <div className="max-w-2xl mx-auto rounded-2xl overflow-hidden shadow-lg border border-slate-200 dark:border-slate-700 bg-white">
                <iframe
                  title="Email Preview"
                  srcDoc={payload.html}
                  className="w-full min-h-[480px] border-none"
                  style={{ width: '100%', height: '520px' }}
                />
              </div>
            ) : (
              <div className="max-w-2xl mx-auto bg-slate-900 text-slate-100 p-6 rounded-2xl font-mono text-xs whitespace-pre-wrap leading-relaxed shadow-inner border border-slate-800">
                {payload.text}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="border-t border-slate-200 dark:border-slate-800 px-6 py-4 bg-white dark:bg-slate-900 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {/* Send via Gmail Web (1-Click) */}
              <a
                href={gmailHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md shadow-rose-600/20 transition-all active:scale-95"
              >
                <Mail size={14} />
                <span>Enviar pelo Gmail</span>
              </a>

              {/* Send via Mailto */}
              <a
                href={mailtoHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all"
                title="Abrir no cliente de e-mail padrão do sistema (Outlook, Mail, etc.)"
              >
                <ExternalLink size={14} />
                <span>Outlook / Mail</span>
              </a>

              {/* Copy Text */}
              <button
                type="button"
                onClick={handleCopyText}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all"
              >
                {copied ? <Check size={14} className="text-green-600 dark:text-green-400" /> : <Copy size={14} />}
                <span>{copied ? 'Copiado!' : 'Copiar Texto'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              {onReSend && (
                <button
                  type="button"
                  onClick={autoConfigured ? onReSend : () => setConfigOpen(true)}
                  disabled={isSending}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:opacity-50"
                  title={autoConfigured ? "Disparar agora em segundo plano via Webhook" : "Configurar disparo automático em segundo plano"}
                >
                  <Send size={14} />
                  {isSending ? 'DISPARANDO...' : autoConfigured ? 'DISPARAR VIA APPS SCRIPT' : 'CONFIGURAR DISPARO AUTOMÁTICO'}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-5 py-2.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold transition-all"
              >
                Fechar
              </button>
            </div>
          </div>
        </motion.div>
      </div>

      {configOpen && (
        <EmailConfigModal
          isOpen={configOpen}
          onClose={() => setConfigOpen(false)}
        />
      )}
    </>
  );
};
