import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  X, Mail, CheckCircle2, AlertCircle, Copy, Check, ExternalLink, 
  Send, Settings2, Sparkles, ShieldCheck, Terminal, HelpCircle
} from 'lucide-react';
import { 
  getStoredWebhookUrl, 
  setStoredWebhookUrl, 
  syncWebhookConfigFromFirestore,
  testWebhook, 
  getAutoOpenGmailPref, 
  setAutoOpenGmailPref 
} from '../lib/notificationService';
import { auth } from '../lib/firebase';

interface EmailConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

const GOOGLE_APPS_SCRIPT_SAMPLE = `function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var toList = Array.isArray(data.to) ? data.to.join(',') : data.to;
    
    MailApp.sendEmail({
      to: toList,
      subject: data.subject,
      htmlBody: data.html,
      body: data.text
    });
    
    return ContentService
      .createTextOutput(JSON.stringify({ status: "success", recipients: toList }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: "error", error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

export const EmailConfigModal: React.FC<EmailConfigModalProps> = ({
  isOpen,
  onClose,
  onSaved
}) => {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [testEmail, setTestEmail] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [autoOpenGmail, setAutoOpenGmail] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [showCode, setShowCode] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setWebhookUrl(getStoredWebhookUrl());
      setAutoOpenGmail(getAutoOpenGmailPref());
      setTestEmail(auth.currentUser?.email || '');
      setTestFeedback(null);
      // Also sync from Firestore in background
      syncWebhookConfigFromFirestore().then(remoteUrl => {
        if (remoteUrl) setWebhookUrl(remoteUrl);
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_SAMPLE);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2500);
  };

  const handleSave = async () => {
    await setStoredWebhookUrl(webhookUrl);
    setAutoOpenGmailPref(autoOpenGmail);
    if (onSaved) onSaved();
    onClose();
  };

  const handleRunTest = async () => {
    if (!webhookUrl.trim() || !webhookUrl.startsWith('http')) {
      setTestFeedback({
        success: false,
        message: 'Insira uma URL de Webhook válida iniciando com https://'
      });
      return;
    }
    if (!testEmail.trim() || !testEmail.includes('@')) {
      setTestFeedback({
        success: false,
        message: 'Insira um e-mail válido para receber o teste.'
      });
      return;
    }

    setIsTesting(true);
    setTestFeedback(null);

    const res = await testWebhook(webhookUrl.trim(), testEmail.trim());
    setIsTesting(false);
    setTestFeedback(res);
  };

  const isConfigured = Boolean(webhookUrl && webhookUrl.startsWith('http'));

  return (
    <div className="fixed inset-0 z-[195] flex items-center justify-center bg-slate-900/75 dark:bg-slate-950/85 p-4 backdrop-blur-sm overflow-y-auto">
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 15 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 15 }}
        className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 my-auto text-slate-900 dark:text-slate-100"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-6 py-5 bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300">
              <Settings2 size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-black uppercase tracking-widest bg-blue-500/30 text-blue-200 px-2 py-0.5 rounded-full border border-blue-400/30">
                  Notificações de Tutoria
                </span>
                {isConfigured ? (
                  <span className="text-[9px] font-black uppercase tracking-widest bg-emerald-500/30 text-emerald-200 px-2 py-0.5 rounded-full border border-emerald-400/30 flex items-center gap-1">
                    <CheckCircle2 size={10} /> Disparo Automático Ativo
                  </span>
                ) : (
                  <span className="text-[9px] font-black uppercase tracking-widest bg-amber-500/30 text-amber-200 px-2 py-0.5 rounded-full border border-amber-400/30">
                    Modo Manual (Gmail 1-Clique)
                  </span>
                )}
              </div>
              <h3 className="text-base font-black tracking-tight text-white mt-0.5">
                Configurar Envio de E-mails aos Responsáveis
              </h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white transition-all cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-slate-700 dark:text-slate-300 text-sm">
          
          {/* Status Explanation Card */}
          <div className="p-4 rounded-2xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60 text-xs leading-relaxed space-y-2">
            <div className="flex items-center gap-2 text-blue-900 dark:text-blue-200 font-black text-sm">
              <Sparkles size={16} className="text-blue-600 dark:text-blue-400 shrink-0" />
              Como funciona o envio de e-mails?
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              Por padrão, você pode disparar os combinados com <strong>1 clique pelo Gmail Web</strong> (já preenche destinatários, assunto e corpo formatado).
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              Para que os e-mails sejam enviados <strong>100% de forma invisível em segundo plano</strong> diretamente pela sua conta do Google institucional ou pessoal, basta criar um micro-serviço gratuito no <strong>Google Apps Script</strong> seguindo os 3 passos abaixo.
            </p>
          </div>

          {/* Quick Steps Guide */}
          <div className="space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 flex-wrap">
              <span>Passo a Passo: Ativar Envio 100% Automático via Google Apps Script (Gratuito)</span>
              <a
                href="https://script.google.com/home/start"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-bold lowercase text-[11px]"
              >
                abrir script.google.com <ExternalLink size={12} />
              </a>
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-1">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-black text-[10px] flex items-center justify-center">1</span>
                <p className="font-bold text-slate-800 dark:text-slate-100">Criar Projeto</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">No Google Apps Script, crie um <strong>Novo Projeto</strong> e cole o código abaixo.</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-1">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-black text-[10px] flex items-center justify-center">2</span>
                <p className="font-bold text-slate-800 dark:text-slate-100">Implantar Web App</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Clique em <strong>Implantar &gt; Nova implantação &gt; Aplicativo da Web</strong> (Acesso: "Qualquer pessoa").</p>
              </div>

              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-1">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-black text-[10px] flex items-center justify-center">3</span>
                <p className="font-bold text-slate-800 dark:text-slate-100">Colar URL Aqui</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Copie a URL do Web App gerada e cole no campo abaixo para conectar.</p>
              </div>
            </div>

            {/* Code Snippet Box */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-900 text-slate-100 overflow-hidden shadow-sm">
              <div className="flex items-center justify-between px-4 py-2.5 bg-slate-950/80 border-b border-slate-800 text-xs font-mono">
                <span className="flex items-center gap-1.5 text-slate-400">
                  <Terminal size={14} className="text-blue-400" /> Código Google Apps Script (Código.gs)
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
                >
                  {codeCopied ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} />}
                  {codeCopied ? 'Código Copiado!' : 'Copiar Código'}
                </button>
              </div>
              <pre className="p-4 text-[11px] font-mono leading-relaxed overflow-x-auto text-slate-300">
                {GOOGLE_APPS_SCRIPT_SAMPLE}
              </pre>
            </div>
          </div>

          {/* Webhook URL Input */}
          <div className="space-y-2">
            <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 block">
              URL do Aplicativo da Web (Webhook do Google Apps Script)
            </label>
            <input
              type="url"
              value={webhookUrl}
              onChange={e => setWebhookUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-3 text-xs font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-500 transition-all"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Deixe em branco se preferir utilizar o disparo direto via Gmail Web (1 clique) ao salvar os combinados.
            </p>
          </div>

          {/* Test Dispatch Box */}
          {webhookUrl && webhookUrl.startsWith('http') && (
            <div className="p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/35 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-indigo-950 dark:text-indigo-200 uppercase tracking-wider flex items-center gap-1.5">
                  <Send size={13} className="text-indigo-600 dark:text-indigo-400" /> Testar Disparo de E-mail
                </label>
                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-300">Verifique a entrega real</span>
              </div>
              
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="email"
                  value={testEmail}
                  onChange={e => setTestEmail(e.target.value)}
                  placeholder="Seu e-mail (ex: seu.email@gmail.com)"
                  className="flex-1 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800/60 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-400"
                />
                <button
                  type="button"
                  onClick={handleRunTest}
                  disabled={isTesting}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  {isTesting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Testando...
                    </>
                  ) : (
                    <>
                      <Send size={12} />
                      Enviar E-mail de Teste
                    </>
                  )}
                </button>
              </div>

              {testFeedback && (
                <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                  testFeedback.success 
                    ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800/70' 
                    : 'bg-rose-100 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 border border-rose-300 dark:border-rose-800/70'
                }`}>
                  {testFeedback.success ? <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> : <AlertCircle size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />}
                  <span>{testFeedback.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Preferences */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-800 transition-all select-none">
              <input
                type="checkbox"
                checked={autoOpenGmail}
                onChange={e => setAutoOpenGmail(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600"
              />
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                  Sempre abrir o Gmail Web automaticamente ao cadastrar um novo combinado
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-normal block mt-0.5">
                  Ideal se você não quiser configurar o Google Apps Script e preferir que a aba do Gmail se abra imediatamente pronta para envio.
                </span>
              </div>
            </label>
          </div>

        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 dark:border-slate-800 px-6 py-4 bg-slate-50 dark:bg-slate-900 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-lg shadow-blue-500/20 transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
          >
            <Check size={14} />
            Salvar Configurações
          </button>
        </div>
      </motion.div>
    </div>
  );
};
