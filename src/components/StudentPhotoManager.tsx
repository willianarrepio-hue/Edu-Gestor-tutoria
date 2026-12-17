import React, { useRef, useState, useEffect } from 'react';
import { Camera, Image as ImageIcon, Trash2, Link as LinkIcon, AlertCircle, Check, X } from 'lucide-react';
import { cn } from '../lib/utils';
import {
  processImageFile,
  AttentionBorderColor,
  ATTENTION_BORDER_CONFIG
} from '../lib/imageUtils';

interface StudentPhotoManagerProps {
  photoUrl?: string;
  attentionBorderColor?: AttentionBorderColor;
  studentName?: string;
  onChangePhoto: (newPhotoUrl?: string) => void;
  onChangeBorderColor: (newColor: AttentionBorderColor) => void;
  isReadOnly?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showAttentionBadge?: boolean;
}

export const StudentPhotoManager: React.FC<StudentPhotoManagerProps> = ({
  photoUrl,
  attentionBorderColor = 'none',
  studentName = 'Estudante',
  onChangePhoto,
  onChangeBorderColor,
  isReadOnly = false,
  size = 'lg',
  showAttentionBadge = true
}) => {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [customUrl, setCustomUrl] = useState('');

  // Fecha o popover ao clicar fora
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setShowUrlInput(false);
        setErrorMsg(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setShowUrlInput(false);
        setErrorMsg(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const initials = studentName
    .trim()
    .split(/\s+/)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'AL';

  const activeBorderConfig = ATTENTION_BORDER_CONFIG[attentionBorderColor] || ATTENTION_BORDER_CONFIG.none;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setIsProcessing(true);
    try {
      // Processa, recorta em formato quadrado e comprime em JPEG leve (~15KB-25KB)
      const compressedDataUrl = await processImageFile(file, {
        maxWidth: 240,
        maxHeight: 240,
        quality: 0.82,
        cropSquare: true
      });
      onChangePhoto(compressedDataUrl);
      setIsOpen(false);
    } catch (err: any) {
      console.error('Erro ao processar imagem:', err);
      setErrorMsg(err.message || 'Não foi possível carregar a imagem.');
    } finally {
      setIsProcessing(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleApplyUrl = () => {
    const trimmed = customUrl.trim();
    if (!trimmed) {
      setErrorMsg('Informe uma URL de imagem válida.');
      return;
    }
    setErrorMsg(null);
    onChangePhoto(trimmed);
    setCustomUrl('');
    setShowUrlInput(false);
    setIsOpen(false);
  };

  const handleRemovePhoto = () => {
    onChangePhoto(undefined);
    setErrorMsg(null);
  };

  // Dimensões do Avatar circular
  const sizeClasses = {
    sm: {
      container: 'h-12 w-12',
      font: 'text-sm font-bold',
      badge: 'p-1 -bottom-0.5 -right-0.5',
      badgeIconSize: 11
    },
    md: {
      container: 'h-16 w-16 sm:h-20 sm:w-20',
      font: 'text-xl sm:text-2xl font-black',
      badge: 'p-1.5 bottom-0 right-0',
      badgeIconSize: 13
    },
    lg: {
      container: 'h-24 w-24 sm:h-28 sm:w-28',
      font: 'text-2xl sm:text-3xl font-black',
      badge: 'p-2 bottom-0 right-0',
      badgeIconSize: 16
    }
  }[size];

  return (
    <div className="relative inline-block text-left" ref={popoverRef}>
      {/* Inputs de arquivo ocultos (Câmera com capture="user" e Galeria padrão) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="user"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Avatar Circular com Borda de Atenção Halo e Botão de Câmera (Estilo Imagem 2) */}
      <div className="relative group">
        <button
          type="button"
          onClick={() => {
            if (!isReadOnly) setIsOpen(!isOpen);
          }}
          disabled={isReadOnly}
          className={cn(
            'relative rounded-full overflow-hidden flex items-center justify-center transition-all duration-200 outline-none select-none',
            sizeClasses.container,
            activeBorderConfig.haloClass,
            photoUrl ? 'bg-slate-900' : 'bg-slate-900 text-amber-300 dark:text-amber-400',
            !isReadOnly && 'cursor-pointer hover:scale-102 active:scale-98 focus-visible:ring-4 focus-visible:ring-blue-400'
          )}
          title={isReadOnly ? studentName : `Foto de ${studentName} - Clique para alterar`}
        >
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={studentName}
              className="h-full w-full object-cover rounded-full"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <span className={cn('tracking-wider font-extrabold', sizeClasses.font)}>
              {initials}
            </span>
          )}

          {/* Ícone sutil de câmera central no hover / sobreposição */}
          {!isReadOnly && !isProcessing && (
            <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity rounded-full text-white">
              <Camera size={size === 'sm' ? 14 : 20} className="drop-shadow-md" />
            </div>
          )}

          {/* Spinner de Processamento */}
          {isProcessing && (
            <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-xs flex flex-col items-center justify-center text-white gap-1 rounded-full z-10">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            </div>
          )}
        </button>

        {/* Botão Badge Azul no Canto Inferior Direito (Estilo Imagem 2) */}
        {!isReadOnly && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsOpen(!isOpen);
            }}
            className={cn(
              'absolute rounded-full bg-blue-600 hover:bg-blue-500 text-white shadow-lg ring-2 ring-white dark:ring-slate-900 transition-transform active:scale-90 cursor-pointer flex items-center justify-center z-10',
              sizeClasses.badge
            )}
            title="Alterar foto do estudante"
          >
            <Camera size={sizeClasses.badgeIconSize} strokeWidth={2.5} />
          </button>
        )}
      </div>

      {/* Badge de Ponto de Atenção Texto (Opcional, logo abaixo do Avatar) */}
      {showAttentionBadge && attentionBorderColor !== 'none' && (
        <div className="mt-2 flex items-center justify-center">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border shadow-xs',
              activeBorderConfig.bgClass
            )}
          >
            <span className={cn('h-2 w-2 rounded-full shrink-0', activeBorderConfig.dotClass)} />
            <span>{activeBorderConfig.badgeText}</span>
          </span>
        </div>
      )}

      {/* POPUP FLUTUANTE EXATO DA IMAGEM 2 */}
      {isOpen && !isReadOnly && (
        <div
          className={cn(
            'absolute top-full mt-3 left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 z-50',
            'w-[290px] sm:w-[320px] rounded-2xl p-4 bg-slate-900 border border-slate-700/90 shadow-2xl text-white backdrop-blur-md animate-in fade-in zoom-in-95 duration-150'
          )}
        >
          {/* Cabeçalho do Popover */}
          <div className="flex items-start justify-between pb-3 border-b border-slate-800">
            <div>
              <h4 className="text-sm font-bold text-white tracking-wide">
                Foto do Estudante
              </h4>
              <p className="text-xs text-slate-400 font-medium mt-0.5">
                {activeBorderConfig.badgeText}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setShowUrlInput(false);
                setErrorMsg(null);
              }}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Fechar"
            >
              <X size={16} />
            </button>
          </div>

          {/* Botões de Ação Principais (Estilo Imagem 2) */}
          <div className="space-y-2.5 pt-3">
            {/* Botão Azul Vibrante: Tirar Foto (Câmera) */}
            <button
              type="button"
              onClick={() => {
                cameraInputRef.current?.click();
              }}
              disabled={isProcessing}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
            >
              <Camera size={16} />
              <span>Tirar Foto (Câmera)</span>
            </button>

            {/* Botão Escuro: Escolher do Aparelho */}
            <button
              type="button"
              onClick={() => {
                galleryInputRef.current?.click();
              }}
              disabled={isProcessing}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs flex items-center justify-center gap-2 border border-slate-700 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
            >
              <ImageIcon size={16} />
              <span>Escolher do Aparelho</span>
            </button>
          </div>

          {/* Seletor de Borda de Atenção (Halo Color Dots) */}
          <div className="pt-4 mt-3 border-t border-slate-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Borda de Atenção:
              </span>
              <span className="text-[11px] font-semibold text-slate-300">
                {activeBorderConfig.label}
              </span>
            </div>

            <div className="flex items-center justify-between gap-1.5 p-2 rounded-xl bg-slate-950/60 border border-slate-800">
              {(Object.keys(ATTENTION_BORDER_CONFIG) as AttentionBorderColor[]).map((colorKey) => {
                const config = ATTENTION_BORDER_CONFIG[colorKey];
                const isSelected = attentionBorderColor === colorKey;

                return (
                  <button
                    key={colorKey}
                    type="button"
                    onClick={() => onChangeBorderColor(colorKey)}
                    className={cn(
                      'relative h-7 w-7 rounded-full flex items-center justify-center transition-all cursor-pointer',
                      config.dotClass,
                      isSelected
                        ? 'ring-2 ring-white scale-110 shadow-md'
                        : 'opacity-70 hover:opacity-100 hover:scale-105'
                    )}
                    title={`${config.label} - ${config.badgeText}`}
                  >
                    {isSelected && <Check size={13} className="text-white drop-shadow-sm" strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Opções Secundárias: Remover Foto ou Colar Link */}
          <div className="pt-3 mt-3 border-t border-slate-800 flex items-center justify-between gap-2">
            {photoUrl ? (
              <button
                type="button"
                onClick={handleRemovePhoto}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 px-2 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <Trash2 size={13} />
                <span>Remover Foto</span>
              </button>
            ) : (
              <span className="text-[11px] text-slate-500">Nenhuma foto enviada</span>
            )}

            <button
              type="button"
              onClick={() => setShowUrlInput(!showUrlInput)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-blue-400 hover:underline px-2 py-1.5 rounded-lg transition-colors cursor-pointer"
            >
              <LinkIcon size={12} />
              <span>{showUrlInput ? 'Fechar Link' : 'Link Web'}</span>
            </button>
          </div>

          {/* Campo expansível para colar URL */}
          {showUrlInput && (
            <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center gap-1.5">
              <input
                type="url"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://exemplo.com/foto.jpg"
                className="flex-1 min-h-[34px] text-xs font-medium rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-white outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={handleApplyUrl}
                className="px-2.5 min-h-[34px] rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                OK
              </button>
            </div>
          )}

          {/* Mensagem de Erro */}
          {errorMsg && (
            <div className="mt-2.5 p-2 rounded-lg bg-rose-950/60 border border-rose-800 text-rose-300 text-xs font-medium flex items-center gap-1.5">
              <AlertCircle size={14} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
