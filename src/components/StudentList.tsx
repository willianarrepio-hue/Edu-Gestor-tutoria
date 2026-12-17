import React from 'react';
import { collection, query, where, orderBy, or } from 'firebase/firestore';
import { useCollection } from 'react-firebase-hooks/firestore';
import { db, auth, isStudentAssociatedWithUser, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAccess } from '../contexts/AccessContext';
import {
  safeAddDoc,
  prepareOfflineCache,
  applyOutboxToCollectionDocs,
  useOutboxVersion
} from '../lib/offlineSync';
import { Student } from '../types';
import {
  ChevronRight,
  Plus,
  Search,
  X,
  Calendar,
  Filter,
  AlertTriangle,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  FileCheck2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { format } from 'date-fns';
import { UnifiedAttendanceModal } from './UnifiedAttendanceModal';
import { useDeviceMode } from '../contexts/DeviceModeContext';

interface StudentListProps {
  onSelectStudent: (student: Student) => void;
  onAddStudent: () => void;
  selectedId?: string;
}

export const StudentList: React.FC<StudentListProps> = ({ onSelectStudent, onAddStudent, selectedId }) => {
  const { isMobileLayout } = useDeviceMode();
  const currentYear = new Date().getFullYear();
  const [searchTerm, setSearchTerm] = React.useState('');
  const [selectedYear, setSelectedYear] = React.useState<number | 'all'>(currentYear);
  const [statusFilter, setStatusFilter] = React.useState<'active' | 'archived' | 'all'>('active');
  const [showUnifiedAttendanceModal, setShowUnifiedAttendanceModal] = React.useState(false);

  // Controles de rolagem otimizada para celulares (Fast Scroller e Voltar ao Topo)
  const listContainerRef = React.useRef<HTMLDivElement>(null);
  const [showScrollTop, setShowScrollTop] = React.useState(false);
  const [activeLetter, setActiveLetter] = React.useState<string | null>(null);
  const [isFiltersCollapsedMobile, setIsFiltersCollapsedMobile] = React.useState(false);

  const {
    isMaster,
    isGlobalCoordinator,
    hasGlobalReadAccess,
    userEmail,
    currentUid,
    canEditStudent
  } = useAccess();

  const isPureReadOnlyCoord = isGlobalCoordinator;
  const [listScope, setListScope] = React.useState<'my' | 'all'>(() =>
    isPureReadOnlyCoord ? 'all' : 'my'
  );

  React.useEffect(() => {
    if (isPureReadOnlyCoord) {
      setListScope('all');
    }
  }, [isPureReadOnlyCoord]);

  const studentsQuery = auth.currentUser
    ? hasGlobalReadAccess
      ? query(collection(db, 'students'), orderBy('name', 'asc'))
      : userEmail
      ? query(
          collection(db, 'students'),
          or(
            where('tutorId', '==', currentUid),
            where('createdBy', '==', userEmail),
            where('tutorContact', '==', userEmail),
            where('approvedProfessors', 'array-contains', userEmail)
          )
        )
      : query(collection(db, 'students'), where('tutorId', '==', currentUid))
    : null;

  const [value, loading, error] = useCollection(studentsQuery);

  React.useEffect(() => {
    if (error) {
      handleFirestoreError(error, OperationType.LIST, 'students');
    }
  }, [error]);

  const outboxVersion = useOutboxVersion();
  const students = React.useMemo(() => {
    const raw = value?.docs.map((doc) => ({ id: doc.id, ...doc.data() } as Student)) || [];
    const withOfflineEdits = applyOutboxToCollectionDocs('students', raw);
    return [...withOfflineEdits].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));
  }, [value, outboxVersion]);

  const visibleStudents = React.useMemo(() => {
    if (!auth.currentUser) return [];
    if (hasGlobalReadAccess && listScope === 'all') {
      return students;
    }
    return students.filter((student) => isStudentAssociatedWithUser(student, userEmail, currentUid));
  }, [students, userEmail, currentUid, hasGlobalReadAccess, listScope]);

  const activeVisibleStudents = React.useMemo(() => {
    return visibleStudents.filter((s) => s.isArchived !== true && s.isActive !== false);
  }, [visibleStudents]);

  const editableActiveStudents = React.useMemo(() => {
    return activeVisibleStudents.filter((s) => canEditStudent(s));
  }, [activeVisibleStudents, canEditStudent]);

  const prefetchedRef = React.useRef(false);
  React.useEffect(() => {
    if (prefetchedRef.current || visibleStudents.length === 0 || !currentUid) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    prefetchedRef.current = true;

    const timer = setTimeout(() => {
      prepareOfflineCache(visibleStudents, undefined, {
        currentUid,
        userEmail,
        hasGlobalReadAccess
      }).catch(() => {});
    }, 2500);

    return () => clearTimeout(timer);
  }, [visibleStudents, currentUid, userEmail, hasGlobalReadAccess]);

  const availableYears = React.useMemo(() => {
    const years = new Set<number>();
    years.add(currentYear);
    visibleStudents.forEach((s) => {
      if (s.academicYear) years.add(Number(s.academicYear));
      else if (s.updatedAt) years.add(new Date(s.updatedAt).getFullYear());
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [visibleStudents, currentYear]);

  const formatDisplayName = (fullName: string) => {
    if (!fullName) return '';
    const parts = fullName.trim().split(/\s+/);
    if (parts.length <= 1) return parts[0];
    const firstName = parts[0];
    const initials = parts.slice(1).map((p) => p.charAt(0).toUpperCase() + '.').join(' ');
    return `${firstName} ${initials}`;
  };

  const filteredStudents = visibleStudents.filter((s) => {
    const sYear = s.academicYear || new Date(s.updatedAt || Date.now()).getFullYear();
    const isArch = s.isArchived === true || s.isActive === false;

    if (selectedYear !== 'all' && sYear !== selectedYear) return false;
    if (statusFilter === 'active' && isArch) return false;
    if (statusFilter === 'archived' && !isArch) return false;

    const matchesSearch =
      searchTerm === '' ||
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.class.toLowerCase().includes(searchTerm.toLowerCase());

    return matchesSearch;
  });

  const activeCount = visibleStudents.filter((s) => {
    const sYear = s.academicYear || new Date(s.updatedAt || Date.now()).getFullYear();
    const isArch = s.isArchived === true || s.isActive === false;
    return (selectedYear === 'all' || sYear === selectedYear) && !isArch;
  }).length;

  const archivedCount = visibleStudents.filter((s) => {
    const sYear = s.academicYear || new Date(s.updatedAt || Date.now()).getFullYear();
    const isArch = s.isArchived === true || s.isActive === false;
    return (selectedYear === 'all' || sYear === selectedYear) && isArch;
  }).length;

  const { letters, studentFirstLetterMap } = React.useMemo(() => {
    const map = new Map<string, string>();
    const seen = new Set<string>();

    filteredStudents.forEach((student) => {
      const firstChar = (student.name || '').trim().charAt(0).toUpperCase();
      const letter =
        firstChar && /[A-ZÁÉÍÓÚÀÃÕÂÊÔ]/.test(firstChar)
          ? firstChar.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          : '#';
      if (!seen.has(letter)) {
        seen.add(letter);
        map.set(student.id, letter);
      }
    });

    return {
      letters: Array.from(seen).sort(),
      studentFirstLetterMap: map
    };
  }, [filteredStudents]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop;
    if (scrollTop > 90) {
      if (!showScrollTop) setShowScrollTop(true);
    } else {
      if (showScrollTop) setShowScrollTop(false);
    }
  };

  const scrollToTop = () => {
    listContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToLetter = (letter: string) => {
    setActiveLetter(letter);
    const element = document.getElementById(`student-letter-anchor-${letter}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setTimeout(() => setActiveLetter(null), 1200);
  };

  const isRecentAccess = (lastAccess?: string) => {
    if (!lastAccess) return false;
    const accessDate = new Date(lastAccess);
    const now = new Date();
    return now.getTime() - accessDate.getTime() < 24 * 60 * 60 * 1000;
  };

  const createMockData = async () => {
    if (!auth.currentUser) return;
    const names = ['Ana Silva', 'Bruno Carvalho', 'Clara Oliveira'];
    const classes = ['3º Ano A', '2º Ano B', '1º Ano C'];

    try {
      for (let i = 0; i < 3; i++) {
        await safeAddDoc(
          collection(db, 'students'),
          {
            name: names[i],
            class: classes[i],
            tutorId: auth.currentUser.uid,
            tutorName: auth.currentUser.displayName || 'Tutor Exemplo',
            tutorContact: userEmail || 'contato@exemplo.com',
            createdBy: userEmail,
            phone: '(11) 99999-9999',
            address: 'Rua Exemplo, 123',
            birthDate: '2010-01-01',
            updatedAt: new Date().toISOString(),
            visionOfFuture: { dreams: ['Concluir o ensino médio'], lifeProject: ['Engenharia'] },
            family: { fatherName: 'Pai Exemplo', motherName: 'Mãe Exemplo' }
          },
          `Exemplo (${names[i]})`
        );
      }
    } catch (e) {
      console.error('Erro ao gerar dados:', e);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 dark:border-blue-400 border-t-transparent" />
      </div>
    );
  }

  return (
    <div
      className="flex flex-1 flex-col overflow-hidden min-h-0 print:overflow-visible print:h-auto bg-white dark:bg-slate-900"
      id="student-list-container"
    >
      <div
        className={cn(
          'print:hidden shrink-0 border-b border-slate-100/80 dark:border-slate-800 bg-white dark:bg-slate-900',
          isMobileLayout ? 'p-3.5' : 'p-4'
        )}
      >
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest truncate">
              {hasGlobalReadAccess && listScope === 'all' ? 'Todos os Tutorados' : 'Meus Tutorados'}
            </h2>
            {isMobileLayout && (
              <button
                type="button"
                onClick={() => setIsFiltersCollapsedMobile(!isFiltersCollapsedMobile)}
                className="flex items-center gap-1 px-2.5 min-h-[34px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-[10px] font-black uppercase transition-all shrink-0 cursor-pointer"
                title={
                  isFiltersCollapsedMobile
                    ? 'Expandir filtros'
                    : 'Recolher filtros para mais espaço de rolagem'
                }
              >
                <Filter
                  size={11}
                  className={cn(
                    'text-blue-600 dark:text-blue-400',
                    !isFiltersCollapsedMobile && 'fill-blue-600 dark:fill-blue-400'
                  )}
                />
                <span>{isFiltersCollapsedMobile ? 'Filtros' : 'Recolher'}</span>
                {isFiltersCollapsedMobile ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(!isPureReadOnlyCoord || editableActiveStudents.length > 0) && (
              <button
                type="button"
                onClick={() => setShowUnifiedAttendanceModal(true)}
                className={cn(
                  'flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase transition-all active:scale-95 shadow-xs cursor-pointer',
                  isMobileLayout ? 'px-2.5 min-h-[38px]' : 'px-2.5 py-1.5'
                )}
                title="Lançamento rápido e unificado de frequência semanal de todos os alunos"
              >
                <FileCheck2 size={14} className="text-white" />
                <span className={isMobileLayout ? 'hidden' : 'hidden xs:inline'}>
                  Frequência da Turma
                </span>
                <span className={isMobileLayout ? 'inline' : 'xs:hidden'}>Frequência</span>
              </button>
            )}
          </div>
        </div>

        {/* Resumo compacto de filtros em celulares quando recolhido */}
        {isMobileLayout && isFiltersCollapsedMobile && (
          <div className="flex items-center justify-between px-3 py-2 mb-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-800/60 text-[11px] font-bold text-blue-900 dark:text-blue-200 shadow-2xs">
            <div className="flex items-center gap-1.5 truncate">
              <Calendar size={12} className="text-blue-600 dark:text-blue-400 shrink-0" />
              <span>
                Ano: <strong>{selectedYear === 'all' ? 'Todos' : selectedYear}</strong>
              </span>
              <span>•</span>
              <span>
                {statusFilter === 'active'
                  ? `Ativos (${activeCount})`
                  : statusFilter === 'archived'
                  ? `Arquivo (${archivedCount})`
                  : `Todos (${visibleStudents.length})`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsFiltersCollapsedMobile(false)}
              className="text-[10px] uppercase tracking-wider font-extrabold text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 underline shrink-0 ml-2 cursor-pointer"
            >
              Alterar
            </button>
          </div>
        )}

        {/* Year Selector & Status Filter Chips */}
        <div
          className={cn(
            'space-y-2 mb-2.5 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80 transition-all',
            isMobileLayout && isFiltersCollapsedMobile ? 'hidden' : 'block'
          )}
        >
          {hasGlobalReadAccess && (
            <div className="flex rounded-lg bg-slate-200/70 dark:bg-slate-900/70 p-0.5 border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setListScope('my')}
                className={cn(
                  'flex-1 text-[10px] font-black uppercase rounded-md transition-all cursor-pointer',
                  isMobileLayout ? 'min-h-[36px]' : 'py-1',
                  listScope === 'my'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                )}
              >
                Meus
              </button>
              <button
                type="button"
                onClick={() => setListScope('all')}
                className={cn(
                  'flex-1 text-[10px] font-black uppercase rounded-md transition-all cursor-pointer',
                  isMobileLayout ? 'min-h-[36px]' : 'py-1',
                  listScope === 'all'
                    ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                )}
              >
                Todos da Escola
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Calendar size={13} className="text-blue-600 dark:text-blue-400" />
              <span>Ano Letivo:</span>
            </div>
            <select
              value={selectedYear}
              onChange={(e) =>
                setSelectedYear(e.target.value === 'all' ? 'all' : parseInt(e.target.value, 10))
              }
              className={cn(
                'rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 font-black text-blue-700 dark:text-blue-400 outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 cursor-pointer shadow-xs',
                isMobileLayout ? 'min-h-[38px] text-sm' : 'py-1 text-xs'
              )}
            >
              <option value="all">Todos os Anos</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y} {y === currentYear ? '★ Atual' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Status Tabs (Ativos / Arquivados) */}
          <div className="flex rounded-lg bg-slate-200/70 dark:bg-slate-900/70 p-0.5 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={cn(
                'flex-1 text-[10px] font-black uppercase rounded-md transition-all flex items-center justify-center gap-1 cursor-pointer',
                isMobileLayout ? 'min-h-[36px]' : 'py-1',
                statusFilter === 'active'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              )}
            >
              <span>Ativos ({activeCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('archived')}
              className={cn(
                'flex-1 text-[10px] font-black uppercase rounded-md transition-all flex items-center justify-center gap-1 cursor-pointer',
                isMobileLayout ? 'min-h-[36px]' : 'py-1',
                statusFilter === 'archived'
                  ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              )}
            >
              <span>Arquivo ({archivedCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={cn(
                'px-2.5 text-[10px] font-black uppercase rounded-md transition-all cursor-pointer',
                isMobileLayout ? 'min-h-[36px]' : 'py-1',
                statusFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              )}
            >
              Todos
            </button>
          </div>
        </div>

        <div className="mb-2.5">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-blue-500 dark:text-blue-400" size={15} />
            <input
              type="text"
              placeholder="BUSCAR NOME OU TURMA..."
              className={cn(
                'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-9 uppercase font-bold text-slate-800 dark:text-slate-100 outline-none transition-all focus:border-blue-300 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 placeholder:text-slate-300 dark:placeholder:text-slate-500',
                isMobileLayout ? 'min-h-[44px] py-2.5 text-base' : 'py-2 text-[10px]'
              )}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                title="Limpar busca"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {!isPureReadOnlyCoord && (
          <button
            type="button"
            onClick={onAddStudent}
            className={cn(
              'w-full flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-xs font-black uppercase tracking-wider text-white shadow-xs transition-all hover:bg-blue-700 active:scale-[0.98] cursor-pointer',
              isMobileLayout ? 'min-h-[44px] py-2.5' : 'py-2.5'
            )}
          >
            <Plus size={15} />
            Novo ({selectedYear === 'all' ? currentYear : selectedYear})
          </button>
        )}
      </div>

      {/* Barra de Contagem e Status da Lista */}
      <div className="px-3 py-1 flex items-center justify-between text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider shrink-0 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
        <span>
          {filteredStudents.length} {filteredStudents.length === 1 ? 'estudante' : 'estudantes'}
        </span>
        {letters.length > 1 && (
          <span className="text-[8px] text-blue-600 dark:text-blue-400 font-extrabold flex items-center gap-1">
            Índice A-Z ({letters.length} letras)
          </span>
        )}
      </div>

      {/* Container Relativo para Lista com Scroll Otimizado e Fast Scroller */}
      <div className="flex-1 min-h-0 relative overflow-hidden flex flex-col">
        <div
          ref={listContainerRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto px-2 sm:px-3 pb-28 sm:pb-20 scroll-smooth overscroll-contain mobile-scrollbar touch-scroll relative min-h-0"
        >
          {filteredStudents.length === 0 ? (
            <div className="py-12 px-4 text-center">
              <p className="text-xs font-medium text-slate-400 dark:text-slate-500 mb-2">
                Nenhum aluno encontrado
              </p>
              {statusFilter === 'archived' ? (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Não há alunos arquivados no ano selecionado.
                </p>
              ) : (
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Verifique os filtros de ano ou cadastre um aluno.
                </p>
              )}
              {isMaster && (
                <button
                  onClick={createMockData}
                  className="inline-flex items-center gap-2 px-4 py-2 mt-4 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 rounded-lg text-xs font-bold hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors border border-blue-100 dark:border-blue-800/60"
                >
                  Gerar 3 Alunos de Exemplo para Teste
                </button>
              )}
            </div>
          ) : (
            filteredStudents.map((student) => {
              const sYear = student.academicYear || new Date(student.updatedAt || Date.now()).getFullYear();
              const isArch = student.isArchived === true || student.isActive === false;
              const sectionLetter = studentFirstLetterMap.get(student.id);

              return (
                <React.Fragment key={student.id}>
                  {sectionLetter && (
                    <div
                      id={`student-letter-anchor-${sectionLetter}`}
                      className="sticky top-0 z-10 my-1 py-1 px-2.5 rounded-lg bg-slate-100/95 dark:bg-slate-800/95 backdrop-blur-md border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between text-[9px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 shadow-2xs"
                    >
                      <span className="text-blue-700 dark:text-blue-400 font-extrabold text-[11px]">
                        {sectionLetter}
                      </span>
                      <span className="text-[8px] font-bold text-slate-400 dark:text-slate-500">
                        {
                          filteredStudents.filter((s) => {
                            const c = (s.name || '')
                              .trim()
                              .charAt(0)
                              .toUpperCase()
                              .normalize('NFD')
                              .replace(/[\u0300-\u036f]/g, '');
                            return (c || '#') === sectionLetter;
                          }).length
                        }{' '}
                        {filteredStudents.length === 1 ? 'aluno' : 'alunos'}
                      </span>
                    </div>
                  )}

                  <div
                    onClick={() => onSelectStudent(student)}
                    className={cn(
                      'group mb-1.5 flex cursor-pointer items-center gap-2.5 rounded-xl transition-all border',
                      isMobileLayout ? 'p-3 min-h-[62px]' : 'p-2.5',
                      selectedId === student.id
                        ? 'bg-blue-50/90 dark:bg-blue-950/60 border-blue-400 dark:border-blue-600 shadow-xs ring-1 ring-blue-200 dark:ring-blue-800'
                        : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700',
                      isArch ? 'bg-slate-50/70 dark:bg-slate-800/40 border-dashed' : ''
                    )}
                  >
                    <div
                      className={cn(
                        'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full overflow-hidden transition-all',
                        student.attentionBorderColor === 'red' && 'ring-2 ring-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.5)]',
                        student.attentionBorderColor === 'yellow' && 'ring-2 ring-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.5)]',
                        student.attentionBorderColor === 'purple' && 'ring-2 ring-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.5)]',
                        student.attentionBorderColor === 'blue' && 'ring-2 ring-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]',
                        student.attentionBorderColor === 'emerald' && 'ring-2 ring-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]',
                        !student.attentionBorderColor || student.attentionBorderColor === 'none' ? 'border border-slate-200 dark:border-slate-700' : ''
                      )}
                      title={
                        student.attentionBorderColor && student.attentionBorderColor !== 'none'
                          ? `Atenção: ${student.attentionBorderColor.toUpperCase()}`
                          : undefined
                      }
                    >
                      {student.photoUrl ? (
                        <img 
                          src={student.photoUrl} 
                          alt={student.name}
                          className="h-full w-full object-cover"
                          onError={(e) => {
                            // Fallback se a URL falhar
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                      ) : null}
                      {(!student.photoUrl || student.photoUrl.trim() === '') && (
                        <div
                          className={cn(
                            'flex h-full w-full items-center justify-center text-xs font-bold transition-colors',
                            selectedId === student.id
                              ? 'bg-blue-600 text-white'
                              : isArch
                              ? 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-slate-200 dark:group-hover:bg-slate-700'
                          )}
                        >
                          {student.name
                            .split(' ')
                            .map((n) => n[0])
                            .join('')
                            .slice(0, 2)
                            .toUpperCase()}
                        </div>
                      )}
                      {student.attentionBorderColor && student.attentionBorderColor !== 'none' && (
                        <span className={cn(
                          'absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 shadow-2xs',
                          student.attentionBorderColor === 'red' && 'bg-rose-500',
                          student.attentionBorderColor === 'yellow' && 'bg-amber-400',
                          student.attentionBorderColor === 'purple' && 'bg-purple-500',
                          student.attentionBorderColor === 'blue' && 'bg-blue-500',
                          student.attentionBorderColor === 'emerald' && 'bg-emerald-500'
                        )} />
                      )}
                    </div>
                    <div className="flex-1 overflow-hidden min-w-0 pr-5">
                      <div className="flex items-center gap-1.5">
                        <h3
                          className={cn(
                            'truncate text-xs font-bold',
                            selectedId === student.id
                              ? 'text-blue-900 dark:text-blue-200'
                              : 'text-slate-800 dark:text-slate-100'
                          )}
                        >
                          {formatDisplayName(student.name)}
                        </h3>
                        {isRecentAccess(student.lastFamilyAccess) && (
                          <div
                            className="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse shrink-0"
                            title="Acesso recente da família"
                          />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-0.5">
                        <div className="flex items-center gap-1 text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-tight flex-wrap">
                          <span>{student.class}</span>
                          {hasGlobalReadAccess && listScope === 'all' && student.tutorName && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">•</span>
                              <span className="text-[8.5px] font-semibold text-slate-500 dark:text-slate-400 normal-case truncate max-w-[95px]">
                                {student.tutorName.split(' ')[0]}
                              </span>
                            </>
                          )}
                          <span className="text-slate-300 dark:text-slate-600">•</span>
                          <span
                            className={cn(
                              'px-1 py-0.2 rounded font-black',
                              sYear === currentYear
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-slate-400 dark:text-slate-500'
                            )}
                          >
                            {sYear}
                          </span>
                          {isArch && (
                            <span className="px-1 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[8px] font-black">
                              ARQ
                            </span>
                          )}
                          {(((student as any).attendancePct !== undefined &&
                            (student as any).attendancePct < 80) ||
                            (student as any).isOverallCritical === true) && (
                            <span
                              className="px-1.5 py-0.2 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[8px] font-black uppercase flex items-center gap-0.5 border border-rose-200 dark:border-rose-800/70"
                              title={`Frequência geral abaixo de 80% (${(student as any).attendancePct ?? '< 80'}%)`}
                            >
                              <AlertTriangle size={8} />
                              <span>
                                {(student as any).attendancePct !== undefined
                                  ? `${(student as any).attendancePct}%`
                                  : '< 80%'}
                              </span>
                            </span>
                          )}
                          {((student as any).isWeeklyCritical === true ||
                            ((student as any).weeklyAttended !== undefined &&
                              (student as any).weeklyAttended < 3)) &&
                            !(((student as any).attendancePct !== undefined &&
                              (student as any).attendancePct < 80) ||
                              (student as any).isOverallCritical === true) && (
                              <span
                                className="px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[8px] font-black uppercase flex items-center gap-0.5 border border-amber-200 dark:border-amber-800/70"
                                title="Aluno foi visto menos de 3 dias na semana"
                              >
                                <AlertTriangle size={8} />
                                <span>&lt;3d/sem</span>
                              </span>
                            )}
                        </div>
                        {student.lastFamilyAccess && (
                          <p className="text-[8px] font-black text-blue-600/60 dark:text-blue-400/70 uppercase shrink-0">
                            {format(new Date(student.lastFamilyAccess), 'dd/MM')}
                          </p>
                        )}
                      </div>
                    </div>
                    <ChevronRight
                      className={cn(
                        'size-3.5 transition-colors shrink-0',
                        selectedId === student.id
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400'
                      )}
                    />
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Barra de Salto Rápido Alfabético */}
        {letters.length > 2 && (
          <div className="absolute right-0.5 top-2 bottom-10 z-20 flex flex-col justify-center items-center pointer-events-none select-none">
            <div className="bg-white/95 dark:bg-slate-800/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700 shadow-md rounded-full py-1.5 px-0.5 flex flex-col items-center gap-0.5 pointer-events-auto">
              {letters.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => scrollToLetter(l)}
                  className={cn(
                    'w-4 h-4 flex items-center justify-center text-[8.5px] font-black rounded-full transition-all active:scale-125 touch-manipulation',
                    activeLetter === l
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60'
                  )}
                  title={`Pular para letra ${l}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Botão Flutuante Voltar ao Topo */}
        <AnimatePresence>
          {showScrollTop && (
            <motion.button
              initial={{ opacity: 0, y: 15, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 15, scale: 0.9 }}
              onClick={scrollToTop}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-900/90 dark:bg-slate-800/95 hover:bg-slate-900 dark:hover:bg-slate-700 text-white text-[10px] font-black uppercase tracking-wider shadow-lg hover:shadow-xl transition-all active:scale-95 border border-slate-700 dark:border-slate-600 backdrop-blur-xs touch-manipulation"
              title="Voltar ao início da lista"
            >
              <ArrowUp size={12} className="text-blue-400" />
              <span>Voltar ao Topo</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Modal de Frequência Unificada */}
      <AnimatePresence>
        {showUnifiedAttendanceModal && editableActiveStudents.length > 0 && (
          <UnifiedAttendanceModal
            isOpen={showUnifiedAttendanceModal}
            onClose={() => setShowUnifiedAttendanceModal(false)}
            students={editableActiveStudents}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
