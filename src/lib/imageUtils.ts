/**
 * Utilitários para compressão e processamento de fotos de estudantes
 * Otimizado para geração de thumbnails ultraleves (< 30KB)
 * compatíveis com Firestore, IndexedDB (PWA offline) e exibição instantânea.
 */

export interface ResizeOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  cropSquare?: boolean;
}

/**
 * Lê um arquivo de imagem (da câmera ou da galeria) e redimensiona/comprime
 * gerando uma string Base64 Data URL (JPEG leve).
 */
export async function processImageFile(
  file: File,
  options: ResizeOptions = {}
): Promise<string> {
  const {
    maxWidth = 240,
    maxHeight = 240,
    quality = 0.82,
    cropSquare = true
  } = options;

  return new Promise((resolve, reject) => {
    // Validação básica do tipo
    if (!file.type.startsWith('image/')) {
      reject(new Error('O arquivo selecionado não é uma imagem válida.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Erro ao ler a imagem selecionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Erro ao carregar a imagem selecionada.'));
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          let targetWidth = img.width;
          let targetHeight = img.height;

          if (cropSquare) {
            // Recorte quadrado centralizado (ideal para fotos de perfil)
            const minDim = Math.min(img.width, img.height);
            const startX = (img.width - minDim) / 2;
            const startY = (img.height - minDim) / 2;

            const finalDim = Math.min(minDim, maxWidth);
            canvas.width = finalDim;
            canvas.height = finalDim;

            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Não foi possível inicializar o contexto gráfico.'));
              return;
            }

            // Suavização de imagem de alta qualidade
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            ctx.drawImage(
              img,
              startX,
              startY,
              minDim,
              minDim,
              0,
              0,
              finalDim,
              finalDim
            );
          } else {
            // Redimensionamento proporcional padrão
            if (targetWidth > maxWidth || targetHeight > maxHeight) {
              const ratio = Math.min(maxWidth / targetWidth, maxHeight / targetHeight);
              targetWidth = Math.round(targetWidth * ratio);
              targetHeight = Math.round(targetHeight * ratio);
            }

            canvas.width = targetWidth;
            canvas.height = targetHeight;

            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Não foi possível inicializar o contexto gráfico.'));
              return;
            }

            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          }

          const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(compressedDataUrl);
        } catch (err) {
          reject(err);
        }
      };

      img.src = reader.result as string;
    };

    reader.readAsDataURL(file);
  });
}

export type AttentionBorderColor = 'none' | 'red' | 'yellow' | 'blue' | 'purple' | 'emerald';

export const ATTENTION_BORDER_CONFIG: Record<
  AttentionBorderColor,
  {
    label: string;
    description: string;
    ringClass: string;
    haloClass: string;
    dotClass: string;
    borderClass: string;
    bgClass: string;
    badgeText: string;
  }
> = {
  none: {
    label: 'Sem destaque',
    description: 'Borda padrão neutra',
    ringClass: 'ring-1 ring-slate-200 dark:ring-slate-700',
    haloClass: 'ring-2 ring-slate-300 dark:ring-slate-700 shadow-none',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
    borderClass: 'border-slate-200 dark:border-slate-700',
    bgClass: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
    badgeText: 'Normal / Neutro'
  },
  red: {
    label: 'Vermelho',
    description: 'Urgente / Risco Crítico de Infrequência ou Notas',
    ringClass: 'ring-2 ring-rose-500 ring-offset-2 dark:ring-offset-slate-900',
    haloClass: 'ring-4 ring-rose-500 shadow-[0_0_24px_rgba(244,63,94,0.65)] ring-offset-2 ring-offset-white dark:ring-offset-slate-900',
    dotClass: 'bg-rose-500',
    borderClass: 'border-rose-400 dark:border-rose-600',
    bgClass: 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-800',
    badgeText: 'Alerta Crítico / Urgente'
  },
  yellow: {
    label: 'Amarelo',
    description: 'Ponto de Atenção / Acompanhamento Próximo',
    ringClass: 'ring-2 ring-amber-400 ring-offset-2 dark:ring-offset-slate-900',
    haloClass: 'ring-4 ring-amber-400 shadow-[0_0_24px_rgba(245,158,11,0.7)] ring-offset-2 ring-offset-white dark:ring-offset-slate-900',
    dotClass: 'bg-amber-400',
    borderClass: 'border-amber-400 dark:border-amber-500',
    bgClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-800',
    badgeText: 'Em Atenção / Pendência'
  },
  purple: {
    label: 'Roxo',
    description: 'Sócio-emocional / Comportamental / Convivência',
    ringClass: 'ring-2 ring-purple-500 ring-offset-2 dark:ring-offset-slate-900',
    haloClass: 'ring-4 ring-purple-500 shadow-[0_0_24px_rgba(168,85,247,0.65)] ring-offset-2 ring-offset-white dark:ring-offset-slate-900',
    dotClass: 'bg-purple-500',
    borderClass: 'border-purple-400 dark:border-purple-600',
    bgClass: 'bg-purple-50 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 border-purple-300 dark:border-purple-800',
    badgeText: 'Sócio-emocional'
  },
  blue: {
    label: 'Azul',
    description: 'Destaque Positivo / Projeto de Vida / Protagonismo',
    ringClass: 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-slate-900',
    haloClass: 'ring-4 ring-blue-500 shadow-[0_0_24px_rgba(59,130,246,0.65)] ring-offset-2 ring-offset-white dark:ring-offset-slate-900',
    dotClass: 'bg-blue-500',
    borderClass: 'border-blue-400 dark:border-blue-600',
    bgClass: 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border-blue-300 dark:border-blue-800',
    badgeText: 'Projeto de Vida / Protagonismo'
  },
  emerald: {
    label: 'Verde',
    description: 'Evolução Notável / Metas Alcançadas',
    ringClass: 'ring-2 ring-emerald-500 ring-offset-2 dark:ring-offset-slate-900',
    haloClass: 'ring-4 ring-emerald-500 shadow-[0_0_24px_rgba(16,185,129,0.65)] ring-offset-2 ring-offset-white dark:ring-offset-slate-900',
    dotClass: 'bg-emerald-500',
    borderClass: 'border-emerald-400 dark:border-emerald-600',
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800',
    badgeText: 'Evolução Notável / Concluído'
  }
};
