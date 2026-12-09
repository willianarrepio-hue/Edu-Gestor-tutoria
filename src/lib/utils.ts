import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format } from 'date-fns';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

// Safe date formatter to prevent crashes on invalid dates
export const safeFormatDate = (dateStr: string | undefined | null, formatStr: string, options?: any) => {
  if (!dateStr) return '-';
  try {
    const date = new Date(dateStr);
    // If it's a simple YYYY-MM-DD, add T12:00:00 to avoid timezone issues
    if (dateStr.length === 10 && dateStr.includes('-')) {
      const fixedDate = new Date(dateStr + 'T12:00:00');
      if (!isNaN(fixedDate.getTime())) {
        return format(fixedDate, formatStr, options);
      }
    }
    if (isNaN(date.getTime())) return '-';
    return format(date, formatStr, options);
  } catch (e) {
    console.error('Date formatting error:', e);
    return '-';
  }
};
