import React, { useCallback, useEffect, useState } from 'react';
import { collection, doc, orderBy, query } from 'firebase/firestore';
import { auth, db, normalizeEmail } from '../lib/firebase';
import {
  onSyncCompleted,
  safeDeleteDoc,
  safeGetDocs,
  safeSetDoc
} from '../lib/offlineSync';
import { CoordinatorRole, GlobalCoordinator } from '../types';
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  Plus,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X
} from 'lucide-react';
import { cn, safeFormatDate } from '../lib/utils';
import { useDeviceMode } from '../contexts/DeviceModeContext';

interface CoordinationAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpdated?: () => void;
}

const ROLE_LABELS: Record<CoordinatorRole, string> = {
  vice_diretor: 'Vice-Diretor(a)',
  coordenador: 'Coordenador(a)'
};

export const CoordinationAccessModal: React.FC<CoordinationAccessModalProps> = ({
  isOpen,
  onClose,
  onUpdated
}) => {
  const { isMobileLayout } = useDeviceMode();
  const [coordinators, setCoordinators] = useState<GlobalCoordinator[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [roleInput, setRoleInput] = useState<CoordinatorRole>('coordenador');

  const [confirmRemoveEmail, setConfirmRemoveEmail] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadCoordinators = useCallback(async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'global_coordinators'), orderBy('name', 'asc'));
      const snap = await safeGetDocs(q);
      const list: GlobalCoordinator[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<GlobalCoordinator, 'id'>)
      }));
      list.sort((a, b) => a.name.localeCompare(b.name));
      setCoordinators(list);
    } catch (err) {
      console.error('Erro ao carregar equipe gestora:', err);
      setFeedback({
        type: 'error',
        text: 'Não foi possível carregar a lista da Equipe Gestora.'
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setConfirmRemoveEmail(null);
    loadCoordinators();
  }, [isOpen, loadCoordinators]);

  useEffect(() => {
    if (!isOpen) return;
    return onSyncCompleted(() => {
      loadCoordinators();
    });
  }, [isOpen, loadCoordinators]);

  if (!isOpen) return null;

  const handleAddCoordinator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setFeedback(null);
    const cleanName = nameInput.trim();
    const cleanEmail = normalizeEmail(emailInput);

    if (cleanName.length < 2) {
      setFeedback({ type: 'error', text: 'Informe o nome completo do membro da gestão.' });
      return;
    }

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFeedback({ type: 'error', text: 'Informe um endereço de e-mail válido.' });
      return;
    }

    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      const payload: Omit<GlobalCoordinator, 'id'> = {
        email: cleanEmail,
        name: cleanName,
        role: roleInput,
        addedBy: normalizeEmail(auth.currentUser?.email) || 'master',
        createdAt: now
      };

      await safeSetDoc(
        doc(db, 'global_coordinators', cleanEmail),
        payload,
        undefined,
        `Acesso global (${cleanName})`
      );

      setCoordinators((prev) => {
        const filtered = prev.filter((item) => item.id !== cleanEmail);
        return [...filtered, { id: cleanEmail, ...payload }].sort((a, b) =>
          a.name.localeCompare(b.name)
        );
      });

      setNameInput('');
      setEmailInput('');
      setRoleInput('coordenador');
      setFeedback({
        type: 'success',
        text: `${cleanName} agora tem acesso global somente leitura a todos os tutorados.`
      });
      onUpdated?.();
    } catch (err) {
      console.error('Erro ao adicionar membro da Equipe Gestora:', err);
      setFeedback({
        type: 'error',
        text: 'Erro ao salvar acesso. Verifique sua permissão de administrador Master.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveCoordinator = async (coord: GlobalCoordinator) => {
    setFeedback(null);
    try {
      await safeDeleteDoc(
        doc(db, 'global_coordinators', coord.id),
        `Remoção de acesso global (${coord.name})`
      );
      setCoordinators((prev) => prev.filter((item) => item.id !== coord.id));
      setConfirmRemoveEmail(null);
      setFeedback({
        type: 'success',
        text: `Acesso global de ${coord.name} removido.`
      });
      onUpdated?.();
    } catch (err) {
      console.error('Erro ao remover membro da Equipe Gestora:', err);
      setFeedback({
        type: 'error',
        text: 'Erro ao remover acesso da Equipe Gestora.'
      });
    }
  };

  return (
    <div
      className={cn(
        'fixed inset-0 z-[195] flex justify-center bg-slate-900/50 dark:bg-slate-950/80 backdrop-blur-xs',
        isMobileLayout ? 'items-end p-0' : 'items-center p-4'
      )}
    >
      <div
        className={cn(
          'w-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl flex flex-col text-slate-900 dark:text-slate-100',
          isMobileLayout
            ? 'max-h-[94dvh] rounded-t-3xl pb-safe'
            : 'max-w-2xl rounded-2xl max-h-[90vh]'
        )}
      >
        {/* Cabeçalho */}
        <div
          className={cn(
            'flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0',
            isMobileLayout ? 'px-4 py-4' : 'px-6 py-5'
          )}
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800/60">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Acesso Global da Equipe Gestora
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                Cadastre o e-mail de vice-diretores e coordenadores para visualizar todos os tutorados da escola em modo somente leitura.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
            title="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className={cn('flex-1 overflow-y-auto touch-scroll space-y-5', isMobileLayout ? 'p-4' : 'p-6 space-y-6')}>
          {feedback && (
            <div
              className={cn(
                'flex items-start gap-2.5 rounded-xl border p-3.5 text-xs font-medium',
                feedback.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                  : 'border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
              )}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={16} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Formulário de Inclusão */}
          <form
            onSubmit={handleAddCoordinator}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-3.5"
          >
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Adicionar Vice-Diretor ou Coordenador</p>
            <div className={cn('grid gap-3', isMobileLayout ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-12')}>
              <div className={cn('space-y-1', !isMobileLayout && 'sm:col-span-5')}>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Nome Completo
                </label>
                <div className="relative">
                  <UserIcon
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  />
                  <input
                    type="text"
                    required
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Ex: Carlos Eduardo Souza"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className={cn('space-y-1', !isMobileLayout && 'sm:col-span-4')}>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">E-mail</label>
                <div className="relative">
                  <Mail
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  />
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="gestor@prof.educacao.sp.gov.br"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-base sm:text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className={cn('space-y-1', !isMobileLayout && 'sm:col-span-3')}>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">Cargo</label>
                <select
                  value={roleInput}
                  onChange={(e) => setRoleInput(e.target.value as CoordinatorRole)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 px-3 text-base sm:text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value="coordenador">Coordenador(a)</option>
                  <option value="vice_diretor">Vice-Diretor(a)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer',
                  isMobileLayout && 'w-full'
                )}
              >
                <Plus size={14} />
                <span>{submitting ? 'Salvando...' : 'Conceder Acesso Global'}</span>
              </button>
            </div>
          </form>

          {/* Lista de Membros Cadastrados */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                E-mails com Visão Global Ativa ({coordinators.length})
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Somente visualização de todos os alunos</span>
            </div>

            {loading ? (
              <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                Carregando membros da Equipe Gestora...
              </div>
            ) : coordinators.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 py-8 px-4 text-center">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nenhum vice-diretor ou coordenador cadastrado ainda.
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                  Adicione o e-mail acima para liberar o acompanhamento geral da escola sem precisar compartilhar ficha por ficha.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                {coordinators.map((coord) => (
                  <div
                    key={coord.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{coord.name}</p>
                        <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          · {ROLE_LABELS[coord.role] || 'Coordenação'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {coord.email}
                        {coord.createdAt ? ` · Desde ${safeFormatDate(coord.createdAt, 'dd/MM/yyyy')}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {confirmRemoveEmail === coord.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveEmail(null)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveCoordinator(coord)}
                            className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                          >
                            Confirmar Remoção
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveEmail(coord.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:border-rose-200 dark:hover:border-rose-800/70 transition-colors cursor-pointer"
                        >
                          <Trash2 size={12} />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Rodapé */}
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-6 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Integrado ao login Google e ao cadastro por e-mail/senha.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
};
