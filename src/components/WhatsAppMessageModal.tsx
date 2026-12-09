import React, { useEffect, useMemo, useState } from 'react';
import { AgreementLog, Student, TutoringSchedule } from '../types';
import {
  buildWhatsAppTemplateMessage,
  buildWhatsAppUrl,
  getStudentPhoneRecipients,
  normalizeBrazilianWhatsAppPhone,
  WhatsAppTemplateType
} from '../lib/whatsappAndIcs';
import { Check, Copy, ExternalLink, MessageCircle, Phone, X } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';

interface WhatsAppMessageModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: Student;
  nextSchedule?: TutoringSchedule | null;
  attendancePct?: number;
  criticalSubjects?: string[];
  agreements?: AgreementLog[];
  defaultTemplate?: WhatsAppTemplateType;
}

const TEMPLATE_OPTIONS: { id: WhatsAppTemplateType; label: string }[] = [
  { id: 'lembrete', label: 'Lembrete de Sessão' },
  { id: 'alerta', label: 'Alerta de Frequência/Notas' },
  { id: 'resumo', label: 'Resumo de Combinados' },
  { id: 'portal', label: 'Link do Portal Familiar' }
];

export const WhatsAppMessageModal: React.FC<WhatsAppMessageModalProps> = ({
  isOpen,
  onClose,
  student,
  nextSchedule,
  attendancePct,
  criticalSubjects = [],
  agreements = [],
  defaultTemplate = 'lembrete'
}) => {
  const recipients = useMemo(() => getStudentPhoneRecipients(student), [student]);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>('');
  const [manualPhone, setManualPhone] = useState<string>('');
  const [template, setTemplate] = useState<WhatsAppTemplateType>(defaultTemplate);
  const [message, setMessage] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTemplate(defaultTemplate);
    if (recipients.length > 0) {
      setSelectedRecipientId(recipients[0].id);
      setManualPhone('');
    } else {
      setSelectedRecipientId('manual');
    }
  }, [isOpen, defaultTemplate, recipients]);

  useEffect(() => {
    if (!isOpen) return;
    setMessage(
      buildWhatsAppTemplateMessage({
        template,
        student,
        nextSchedule,
        attendancePct,
        criticalSubjects,
        agreements
      })
    );
  }, [isOpen, template, student, nextSchedule, attendancePct, criticalSubjects, agreements]);

  if (!isOpen) return null;

  const activePhone =
    selectedRecipientId === 'manual'
      ? normalizeBrazilianWhatsAppPhone(manualPhone)
      : recipients.find((r) => r.id === selectedRecipientId)?.normalizedPhone || '';

  const waUrl = buildWhatsAppUrl(activePhone, message);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 12 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl text-slate-900 dark:text-slate-100"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-6 py-4 bg-slate-50 dark:bg-slate-900/90">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <MessageCircle size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                Enviar Aviso por WhatsApp
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {student.name} · {student.class}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 dark:text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
            title="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Destinatário */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Destinatário (Responsável ou Estudante)
            </label>
            <div className="flex flex-wrap gap-2">
              {recipients.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => setSelectedRecipientId(rec.id)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    selectedRecipientId === rec.id
                      ? 'border-emerald-600 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/70'
                  )}
                >
                  <Phone size={12} />
                  <span>{rec.label}</span>
                  <span className="font-mono text-[11px] tabular-nums opacity-75">
                    {rec.rawPhone}
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelectedRecipientId('manual')}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                  selectedRecipientId === 'manual'
                    ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/70'
                )}
              >
                Outro número
              </button>
            </div>

            {selectedRecipientId === 'manual' && (
              <div className="pt-1">
                <input
                  type="tel"
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value)}
                  placeholder="Ex: (11) 99999-9999 (com DDD)"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 tabular-nums"
                />
                {manualPhone && !activePhone && (
                  <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    Informe DDD + número (mínimo 10 dígitos) para direcionar ao contato.
                  </p>
                )}
              </div>
            )}

            {recipients.length === 0 && selectedRecipientId !== 'manual' && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Nenhum telefone válido cadastrado na ficha. Digite um número acima ou copie a mensagem para enviar manualmente.
              </p>
            )}
          </div>

          {/* Modelo */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Modelo de Mensagem
            </label>
            <div className="grid grid-cols-2 gap-2">
              {TEMPLATE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTemplate(opt.id)}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer',
                    template === opt.id
                      ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/70'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Mensagem editável */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Texto da Mensagem (Editável)
              </label>
              <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                {message.length} caracteres
              </span>
            </div>
            <textarea
              rows={7}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 text-xs leading-relaxed text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 resize-y"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 px-6 py-4">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            {copied ? <Check size={14} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={14} />}
            <span>{copied ? 'Texto Copiado' : 'Copiar Mensagem'}</span>
          </button>

          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
          >
            <ExternalLink size={14} />
            <span>{activePhone ? 'Abrir no WhatsApp' : 'Escolher Contato no WhatsApp'}</span>
          </a>
        </div>
      </motion.div>
    </div>
  );
};
