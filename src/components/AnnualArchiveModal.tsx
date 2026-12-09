import React, { useState, useMemo } from 'react';
import { Student } from '../types';
import { 
  X, Archive, ArchiveRestore, Calendar, CheckSquare, Square, 
  Search, AlertCircle, ArrowRight, ShieldCheck, Filter, Users, ChevronRight, Check
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { doc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { safeUpdateDoc } from '../lib/offlineSync';
import { cn } from '../lib/utils';
import { format } from 'date-fns';

interface AnnualArchiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: Student[];
  onSelectStudent?: (student: Student) => void;
}

export const AnnualArchiveModal: React.FC<AnnualArchiveModalProps> = ({
  isOpen,
  onClose,
  students,
  onSelectStudent
}) => {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number | 'all'>(currentYear);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionType, setActionType] = useState<'archive' | 'unarchive' | 'migrate' | null>(null);
  const [archiveReason, setArchiveReason] = useState('Virada de Ano Letivo');
  const [targetYear, setTargetYear] = useState<number>(currentYear + 1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Group stats by year
  const yearStats = useMemo(() => {
    const map = new Map<number, { total: number; active: number; archived: number }>();
    
    // Ensure current year and surrounding years exist
    [currentYear + 1, currentYear, currentYear - 1, currentYear - 2].forEach(y => {
      map.set(y, { total: 0, active: 0, archived: 0 });
    });

    students.forEach(s => {
      const year = s.academicYear || new Date(s.updatedAt || Date.now()).getFullYear();
      const isArch = s.isArchived === true || s.isActive === false;
      const stats = map.get(year) || { total: 0, active: 0, archived: 0 };
      stats.total += 1;
      if (isArch) {
        stats.archived += 1;
      } else {
        stats.active += 1;
      }
      map.set(year, stats);
    });

    return Array.from(map.entries())
      .filter(([_, stats]) => stats.total > 0 || _ === currentYear || _ === currentYear - 1)
      .sort(([a], [b]) => b - a);
  }, [students, currentYear]);

  // Filtered list
  const filteredStudents = useMemo(() => {
    return students.filter(s => {
      const studentYear = s.academicYear || new Date(s.updatedAt || Date.now()).getFullYear();
      const isArch = s.isArchived === true || s.isActive === false;

      // Year match
      if (selectedYear !== 'all' && studentYear !== selectedYear) return false;

      // Status match
      if (statusFilter === 'active' && isArch) return false;
      if (statusFilter === 'archived' && !isArch) return false;

      // Search match
      if (search.trim() !== '') {
        const term = search.toLowerCase();
        const matchName = s.name.toLowerCase().includes(term);
        const matchClass = s.class.toLowerCase().includes(term);
        const matchTutor = (s.tutorName || '').toLowerCase().includes(term);
        if (!matchName && !matchClass && !matchTutor) return false;
      }

      return true;
    });
  }, [students, selectedYear, statusFilter, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredStudents.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredStudents.map(s => s.id));
    }
  };

  const handleBatchAction = async () => {
    if (selectedIds.length === 0) return;
    setIsProcessing(true);
    setSuccessMessage(null);

    try {
      for (const id of selectedIds) {
        const student = students.find(s => s.id === id);
        if (!student) continue;

        if (actionType === 'archive') {
          await safeUpdateDoc(
            doc(db, 'students', id),
            {
              isArchived: true,
              isActive: false,
              archivedAt: new Date().toISOString(),
              archivedReason: archiveReason,
              updatedAt: new Date().toISOString()
            },
            `Arquivamento em lote (${student.name})`
          );
        } else if (actionType === 'unarchive') {
          await safeUpdateDoc(
            doc(db, 'students', id),
            {
              isArchived: false,
              isActive: true,
              archivedAt: null,
              archivedReason: null,
              updatedAt: new Date().toISOString()
            },
            `Reativação em lote (${student.name})`
          );
        } else if (actionType === 'migrate') {
          await safeUpdateDoc(
            doc(db, 'students', id),
            {
              academicYear: targetYear,
              isArchived: false,
              isActive: true,
              updatedAt: new Date().toISOString()
            },
            `Migração de ano (${student.name})`
          );
        }
      }

      const count = selectedIds.length;
      let msg = '';
      if (actionType === 'archive') {
        msg = `${count} estudante(s) arquivado(s) com sucesso no histórico.`;
      } else if (actionType === 'unarchive') {
        msg = `${count} estudante(s) desarquivado(s) e reativado(s) com sucesso.`;
      } else if (actionType === 'migrate') {
        msg = `${count} estudante(s) migrado(s) para o Ano Letivo ${targetYear}.`;
      }

      setSuccessMessage(msg);
      setSelectedIds([]);
      setActionType(null);
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, 'students');
    } finally {
      setIsProcessing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[195] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/80 p-4 backdrop-blur-sm" id="archive-modal-container">
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 15 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 px-6 py-5 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-200 dark:shadow-blue-950/50">
              <Calendar size={22} />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight flex items-center gap-2">
                Sistema de Arquivamento & Histórico Anual
              </h2>
              <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                Consulta e organização de turmas por ano letivo
              </p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="rounded-xl p-2 text-slate-400 dark:text-slate-500 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 hover:shadow-sm border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-all cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Success Banner */}
        <AnimatePresence>
          {successMessage && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-100 dark:border-emerald-800/70 px-6 py-3 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center gap-2"
            >
              <Check size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{successMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Year Cards Overview */}
        <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/60 p-4 shrink-0 overflow-x-auto">
          <div className="flex gap-2 min-w-max">
            <button
              onClick={() => setSelectedYear('all')}
              className={cn(
                "flex flex-col items-start rounded-xl px-4 py-2.5 border transition-all text-left cursor-pointer",
                selectedYear === 'all'
                  ? "bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-100 dark:shadow-blue-950/50"
                  : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
              )}
            >
              <span className="text-[10px] font-black uppercase tracking-wider opacity-80">Todos os Anos</span>
              <span className="text-sm font-black mt-0.5 tabular-nums">{students.length} Estudantes</span>
            </button>

            {yearStats.map(([year, stats]) => (
              <button
                key={year}
                onClick={() => setSelectedYear(year)}
                className={cn(
                  "flex flex-col items-start rounded-xl px-4 py-2.5 border transition-all text-left min-w-[120px] cursor-pointer",
                  selectedYear === year
                    ? "bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-100 dark:shadow-blue-950/50"
                    : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black tabular-nums">{year}</span>
                  {year === currentYear && (
                    <span className={cn(
                      "px-1.5 py-0.2 text-[8px] font-black rounded-full uppercase",
                      selectedYear === year ? "bg-white/20 text-white" : "bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400"
                    )}>
                      Atual
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-1 text-[10px] font-bold opacity-80 tabular-nums">
                  <span>🟢 {stats.active} ativos</span>
                  <span>📁 {stats.archived} arq.</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Toolbar & Filters */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-3 items-center justify-between bg-white dark:bg-slate-900 shrink-0">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
            {/* Search */}
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={14} />
              <input
                type="text"
                placeholder="Buscar por aluno, turma ou tutor..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800 py-2 pl-9 pr-3 text-xs font-bold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-300 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-50 dark:focus:ring-blue-900/40"
              />
            </div>

            {/* Status Filter */}
            <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
              <button
                onClick={() => setStatusFilter('all')}
                className={cn(
                  "px-3 py-1.5 text-[10px] font-black uppercase rounded-lg transition-all cursor-pointer",
                  statusFilter === 'all' ? "bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                )}
              >
                Todos ({filteredStudents.length})
              </button>
              <button
                onClick={() => setStatusFilter('active')}
                className={cn(
                  "px-3 py-1.5 text-[10px] font-black uppercase rounded-lg transition-all cursor-pointer",
                  statusFilter === 'active' ? "bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                )}
              >
                🟢 Ativos
              </button>
              <button
                onClick={() => setStatusFilter('archived')}
                className={cn(
                  "px-3 py-1.5 text-[10px] font-black uppercase rounded-lg transition-all cursor-pointer",
                  statusFilter === 'archived' ? "bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                )}
              >
                📁 Arquivados
              </button>
            </div>
          </div>

          {/* Batch Actions Button */}
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setActionType('archive')}
                className="flex items-center gap-1.5 px-3 py-2 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 rounded-xl text-xs font-black transition-all active:scale-95 cursor-pointer"
              >
                <Archive size={14} /> Arquivar ({selectedIds.length})
              </button>
              <button
                onClick={() => setActionType('unarchive')}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-xs font-black transition-all active:scale-95 cursor-pointer"
              >
                <ArchiveRestore size={14} /> Desarquivar ({selectedIds.length})
              </button>
              <button
                onClick={() => setActionType('migrate')}
                className="flex items-center gap-1.5 px-3 py-2 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 rounded-xl text-xs font-black transition-all active:scale-95 cursor-pointer"
              >
                <ArrowRight size={14} /> Mudar Ano ({selectedIds.length})
              </button>
            </div>
          )}
        </div>

        {/* Action Confirmation Drawer */}
        <AnimatePresence>
          {actionType && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="bg-slate-900 dark:bg-slate-950 text-white p-5 border-b border-slate-800 shrink-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="text-sm font-black text-white flex items-center gap-2">
                    {actionType === 'archive' && <><Archive size={16} className="text-amber-400" /> Confirmar Arquivamento em Lote ({selectedIds.length} selecionados)</>}
                    {actionType === 'unarchive' && <><ArchiveRestore size={16} className="text-emerald-400" /> Confirmar Desarquivamento ({selectedIds.length} selecionados)</>}
                    {actionType === 'migrate' && <><ArrowRight size={16} className="text-blue-400" /> Migrar Estudantes para Outro Ano Letivo ({selectedIds.length} selecionados)</>}
                  </h4>
                  <p className="text-xs text-slate-300 font-medium">
                    {actionType === 'archive' && 'Os estudantes selecionados serão movidos para a pasta de histórico mantendo todos os registros acessíveis para consulta.'}
                    {actionType === 'unarchive' && 'Os estudantes voltarão a figurar como ativos no ano letivo correspondente.'}
                    {actionType === 'migrate' && 'Selecione o novo ano letivo para vincular a turma selecionada.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {actionType === 'archive' && (
                    <select
                      value={archiveReason}
                      onChange={e => setArchiveReason(e.target.value)}
                      className="bg-slate-800 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none"
                    >
                      <option value="Virada de Ano Letivo">Motivo: Virada de Ano Letivo</option>
                      <option value="Formatura / Conclusão">Motivo: Formatura / Conclusão</option>
                      <option value="Mudança de Turma/Tutor">Motivo: Mudança de Turma/Tutor</option>
                      <option value="Transferência de Escola">Motivo: Transferência de Escola</option>
                    </select>
                  )}

                  {actionType === 'migrate' && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-300">Novo Ano:</span>
                      <select
                        value={targetYear}
                        onChange={e => setTargetYear(parseInt(e.target.value, 10))}
                        className="bg-slate-800 border border-slate-700 text-white rounded-xl px-3 py-2 text-xs font-bold outline-none"
                      >
                        {[currentYear + 2, currentYear + 1, currentYear, currentYear - 1].map(y => (
                          <option key={y} value={y}>{y} {y === currentYear ? '(Atual)' : ''}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setActionType(null)}
                      disabled={isProcessing}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={handleBatchAction}
                      disabled={isProcessing}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black shadow-md transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      {isProcessing ? 'Processando...' : 'Confirmar Ação'}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Student Table / List */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="flex items-center justify-between mb-3 px-2">
            <button
              onClick={toggleSelectAll}
              className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              {selectedIds.length === filteredStudents.length && filteredStudents.length > 0 ? (
                <CheckSquare size={16} className="text-blue-600 dark:text-blue-400" />
              ) : (
                <Square size={16} className="text-slate-400 dark:text-slate-500" />
              )}
              <span>Selecionar Todos ({filteredStudents.length})</span>
            </button>

            <span className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider tabular-nums">
              Exibindo {filteredStudents.length} de {students.length}
            </span>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="py-16 text-center text-slate-400 dark:text-slate-500">
              <Users size={40} className="mx-auto mb-3 opacity-30" />
              <p className="text-sm font-bold">Nenhum estudante encontrado para os filtros selecionados.</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Tente alterar o ano letivo ou o termo de busca.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredStudents.map(student => {
                const isSelected = selectedIds.includes(student.id);
                const studentYear = student.academicYear || new Date(student.updatedAt || Date.now()).getFullYear();
                const isArch = student.isArchived === true || student.isActive === false;

                return (
                  <div
                    key={student.id}
                    className={cn(
                      "flex items-center gap-3 p-3.5 rounded-xl border transition-all",
                      isSelected
                        ? "bg-blue-50/70 dark:bg-blue-950/50 border-blue-300 dark:border-blue-600 shadow-sm"
                        : isArch
                        ? "bg-slate-50/50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 opacity-90"
                        : "bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                    )}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(student.id);
                      }}
                      className="p-1 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                    >
                      {isSelected ? (
                        <CheckSquare size={18} className="text-blue-600 dark:text-blue-400" />
                      ) : (
                        <Square size={18} />
                      )}
                    </button>

                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-xs">
                      {student.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">{student.name}</h4>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-black uppercase">
                          {student.class}
                        </span>
                        <span className={cn(
                          "px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-tight flex items-center gap-1 tabular-nums",
                          studentYear === currentYear ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                        )}>
                          <Calendar size={10} /> Ano {studentYear}
                        </span>
                        {isArch ? (
                          <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-black uppercase flex items-center gap-1">
                            <Archive size={10} /> Arquivado
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-black uppercase">
                            🟢 Ativo
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-[11px] text-slate-400 dark:text-slate-400 font-medium">
                        <span>Tutor: <strong className="text-slate-600 dark:text-slate-200">{student.tutorName || 'Não atribuído'}</strong></span>
                        {student.archivedAt && (
                          <span>Arquivado em: <strong className="text-slate-600 dark:text-slate-200">{format(new Date(student.archivedAt), "dd/MM/yyyy")}</strong> ({student.archivedReason || 'Histórico'})</span>
                        )}
                      </div>
                    </div>

                    {onSelectStudent && (
                      <button
                        onClick={() => {
                          onSelectStudent(student);
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 dark:hover:bg-blue-600 hover:text-white text-slate-700 dark:text-slate-200 text-xs font-bold transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <span>Consultar Ficha</span>
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">
            Dica: O arquivamento preserva todo o histórico do estudante para consultas futuras sem poluir a lista do ano letivo vigente.
          </p>
          <button
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-black shadow-sm transition-all cursor-pointer shrink-0"
          >
            FECHAR
          </button>
        </div>
      </motion.div>
    </div>
  );
};
