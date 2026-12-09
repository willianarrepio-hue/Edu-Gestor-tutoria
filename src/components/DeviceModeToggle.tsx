import React from 'react';
import { Monitor, Smartphone, Sparkles } from 'lucide-react';
import { DeviceModePreference, useDeviceMode } from '../contexts/DeviceModeContext';
import { cn } from '../lib/utils';

interface DeviceModeToggleProps {
  compact?: boolean;
  className?: string;
}

export const DeviceModeToggle: React.FC<DeviceModeToggleProps> = ({ compact = false, className }) => {
  const { modePreference, detectedDevice, isMobileLayout, setModePreference } = useDeviceMode();

  const options: { id: DeviceModePreference; label: string; shortLabel: string; title: string }[] = [
    {
      id: 'auto',
      label: 'Auto',
      shortLabel: 'Auto',
      title: `Detecção automática (${detectedDevice === 'mobile' ? 'Celular' : detectedDevice === 'tablet' ? 'Tablet' : 'Computador'})`
    },
    {
      id: 'mobile',
      label: 'Celular',
      shortLabel: 'Cel',
      title: 'Forçar modo Celular (1 coluna e barra inferior)'
    },
    {
      id: 'desktop',
      label: 'Computador',
      shortLabel: 'PC',
      title: 'Forçar modo Computador (grade completa)'
    }
  ];

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 shrink-0',
        className
      )}
      role="group"
      aria-label="Modo de exibição do dispositivo"
    >
      {options.map((opt) => {
        const active = modePreference === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => setModePreference(opt.id)}
            title={opt.title}
            className={cn(
              'inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap',
              compact ? 'min-h-[32px] px-2' : 'min-h-[30px] px-2.5',
              active
                ? isMobileLayout && opt.id === 'auto'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-2xs'
                  : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            )}
          >
            {opt.id === 'mobile' && <Smartphone size={12} />}
            {opt.id === 'desktop' && <Monitor size={12} />}
            {opt.id === 'auto' && <Sparkles size={11} className="text-blue-600 dark:text-blue-400" />}
            <span>{compact ? opt.shortLabel : opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};
