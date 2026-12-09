import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, MonitorSmartphone, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { cn } from '../lib/utils';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }
  }, []);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={cn(
          'flex items-center justify-center gap-2 rounded-xl bg-blue-600 text-white font-black uppercase tracking-wider shadow-sm hover:bg-blue-700 transition-all active:scale-95 cursor-pointer',
          compact ? 'px-2.5 py-2 text-[10px]' : 'w-full min-h-[44px] px-3 py-2 text-[11px]',
          className
        )}
        title="Instalar aplicativo para acesso rápido e off-line"
      >
        <Download size={13} />
        <span>Instalar App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuideModal(true)}
        className={cn(
          'flex items-center justify-center gap-2 rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-black uppercase tracking-wider hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-all active:scale-95 cursor-pointer',
          compact ? 'px-2.5 py-2 text-[10px]' : 'w-full min-h-[44px] px-3 py-2 text-[11px]',
          className
        )}
        title={isIOS ? 'Como instalar no iPhone ou iPad' : 'Como instalar como aplicativo no aparelho'}
      >
        <Download size={13} />
        <span>{isIOS ? 'Instalar no iOS' : compact ? 'App Local' : 'Instalar no Aparelho'}</span>
      </button>

      {showGuideModal && (
        <div className="fixed inset-0 z-[215] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MonitorSmartphone size={18} className="text-blue-600 dark:text-blue-400" />
                <h3 className="text-base font-black text-slate-800 dark:text-slate-100 uppercase tracking-tight">
                  {isIOS ? 'Instalar no iPhone / iPad' : 'Instalar Aplicativo (PWA)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {isIOS ? (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                  Para abrir o EduManage como aplicativo na tela inicial e trabalhar offline no iPhone ou iPad:
                </p>
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-200 font-bold bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-100 dark:border-slate-700">
                  <li className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                      1
                    </span>
                    <span className="flex items-center gap-1 flex-wrap">
                      Toque no botão <Share size={13} className="inline text-blue-600 dark:text-blue-400" />{' '}
                      <strong>Compartilhar</strong> na barra do Safari.
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                      2
                    </span>
                    <span>
                      Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.
                    </span>
                  </li>
                </ol>
              </>
            ) : (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                  Instale o EduManage no Chrome, Edge ou navegador Android para abrir direto como aplicativo e usar todos os seus dados salvos mesmo sem internet:
                </p>
                <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-200 font-medium bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-100 dark:border-slate-700">
                  {isInIframe && (
                    <li className="flex items-start gap-2">
                      <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5">
                        1
                      </span>
                      <span>
                        Abra o aplicativo em uma <strong>nova aba</strong> (o instalador não aparece dentro de painéis incorporados).
                      </span>
                    </li>
                  )}
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5">
                      {isInIframe ? '2' : '1'}
                    </span>
                    <span>
                      No <strong>computador</strong> (Chrome/Edge), clique no ícone de instalação na barra de endereços ou em <strong>Menu (⋮) → Instalar EduManage</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5">
                      {isInIframe ? '3' : '2'}
                    </span>
                    <span>
                      No <strong>celular Android</strong>, abra o menu do navegador <strong>(⋮) → Adicionar à tela inicial / Instalar aplicativo</strong>.
                    </span>
                  </li>
                </ol>
                {isInIframe && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                  >
                    <ExternalLink size={14} />
                    <span>Abrir em Nova Aba</span>
                  </a>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-blue-600 py-2.5 text-xs font-black uppercase tracking-wider text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
};
