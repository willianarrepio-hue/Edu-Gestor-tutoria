import React from 'react';
import { collection, query, where } from 'firebase/firestore';
import { useCollection } from 'react-firebase-hooks/firestore';
import { AuthGate } from './components/AuthGate';
import { StudentList } from './components/StudentList';
import { StudentDetail } from './components/StudentDetail';
import { StudentForm } from './components/StudentForm';
import { Student } from './types';
import { auth, db, logout } from './lib/firebase';
import { LogOut, BookOpen, Users, Calendar, LayoutDashboard, Settings } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from './lib/utils';
import { FamilyView } from './components/FamilyView';
import { PrintView } from './components/PrintView';
import { CollectiveTutoring } from './components/CollectiveTutoring';
import { TutoringCalendar } from './components/TutoringCalendar';
import { CheckInManager } from './components/CheckInManager';
import { TutorDashboard } from './components/TutorDashboard';
import { SettingsHubModal, SettingsTab } from './components/SettingsHubModal';
import { useAccess } from './contexts/AccessContext';
import { useDeviceMode } from './contexts/DeviceModeContext';

interface SidebarUserFooterProps {
  onOpenSettings: () => void;
  pendingAccessCount: number;
}

const SidebarUserFooter: React.FC<SidebarUserFooterProps> = ({
  onOpenSettings,
  pendingAccessCount
}) => {
  const { displayName, userEmail, isGlobalCoordinator, isMaster, coordinatorProfile } = useAccess();
  const roleHint = isGlobalCoordinator
    ? coordinatorProfile?.role === 'vice_diretor'
      ? 'Vice-Direção · Leitura Global'
      : 'Coordenação · Leitura Global'
    : isMaster
    ? 'Admin · Equipe Gestora e Acessos'
    : null;

  return (
    <div className="flex items-center justify-between gap-2.5">
      <div className="overflow-hidden min-w-0 flex-1">
        <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
          {displayName || auth.currentUser?.displayName || auth.currentUser?.email}
        </p>
        <p className="truncate text-[10px] text-slate-400 dark:text-slate-500">
          {userEmail || auth.currentUser?.email}
        </p>
        {roleHint && (
          <p className="truncate text-[10px] font-semibold text-blue-700 dark:text-blue-400 mt-0.5">
            {roleHint}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenSettings}
          className="relative rounded-lg bg-slate-50 dark:bg-slate-800 p-2 text-slate-500 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-blue-700 dark:hover:text-blue-400 ring-1 ring-slate-200 dark:ring-slate-700 cursor-pointer"
          title="Configurações do sistema"
          aria-label="Abrir configurações"
        >
          <Settings size={16} />
          {isMaster && pendingAccessCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-black text-white shadow-xs">
              {pendingAccessCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => logout()}
          className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2 text-slate-500 dark:text-slate-300 transition-colors hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-white ring-1 ring-slate-200 dark:ring-slate-700 cursor-pointer"
          title="Sair"
          aria-label="Sair da conta"
        >
          <LogOut size={16} />
        </button>
      </div>
    </div>
  );
};

export default function App() {
  const { isMobileLayout, modePreference } = useDeviceMode();
  const { isMaster } = useAccess();
  const [selectedStudent, setSelectedStudent] = React.useState<Student | null>(null);
  const [showForm, setShowForm] = React.useState(false);
  const [activeSection, setActiveSection] = React.useState<'individual' | 'coletiva' | 'agenda'>('individual');
  const [studentDetailTab, setStudentDetailTab] = React.useState<'perfil' | 'tutoria' | 'academico'>('perfil');
  const [mobileIndividualView, setMobileIndividualView] = React.useState<'list' | 'dashboard'>('dashboard');
  const [checkInTrigger, setCheckInTrigger] = React.useState(0);
  const [calendarRefreshTrigger, setCalendarRefreshTrigger] = React.useState(0);
  const [dashboardRefreshTrigger, setDashboardRefreshTrigger] = React.useState(0);
  const [showSettingsModal, setShowSettingsModal] = React.useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = React.useState<SettingsTab>('aparencia');

  const pendingAccessQuery =
    isMaster && auth.currentUser
      ? query(collection(db, 'user_access'), where('status', '==', 'pending'))
      : null;
  const [pendingAccessSnap] = useCollection(pendingAccessQuery);
  const pendingAccessCount = pendingAccessSnap?.size || 0;

  const openSettings = React.useCallback((tab: SettingsTab = 'aparencia') => {
    setSettingsInitialTab(tab);
    setShowSettingsModal(true);
  }, []);

  // Redimensionamento da barra lateral esquerda (Desktop Sidebar Resizing)
  const DEFAULT_SIDEBAR_WIDTH = 320;
  const MIN_SIDEBAR_WIDTH = 260;
  const MAX_SIDEBAR_WIDTH = 640;

  const [sidebarWidth, setSidebarWidth] = React.useState<number>(() => {
    try {
      const saved = localStorage.getItem('edumanage_sidebar_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= MIN_SIDEBAR_WIDTH && val <= MAX_SIDEBAR_WIDTH) {
          return val;
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_SIDEBAR_WIDTH;
  });

  const [isResizingSidebar, setIsResizingSidebar] = React.useState(false);

  React.useEffect(() => {
    if (!isResizingSidebar) return;

    const handleMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      const newWidth = Math.min(
        Math.max(e.clientX, MIN_SIDEBAR_WIDTH),
        Math.min(MAX_SIDEBAR_WIDTH, window.innerWidth * 0.55)
      );
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try {
        localStorage.setItem('edumanage_sidebar_width', String(sidebarWidth));
      } catch {}
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!e.touches[0]) return;
      const clientX = e.touches[0].clientX;
      const newWidth = Math.min(
        Math.max(clientX, MIN_SIDEBAR_WIDTH),
        Math.min(MAX_SIDEBAR_WIDTH, window.innerWidth * 0.55)
      );
      setSidebarWidth(newWidth);
    };

    const handleTouchEnd = () => {
      setIsResizingSidebar(false);
      try {
        localStorage.setItem('edumanage_sidebar_width', String(sidebarWidth));
      } catch {}
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove);
    window.addEventListener('touchend', handleTouchEnd);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizingSidebar, sidebarWidth]);

  const handleResetSidebarWidth = () => {
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    try {
      localStorage.setItem('edumanage_sidebar_width', String(DEFAULT_SIDEBAR_WIDTH));
    } catch {}
  };

  // Check for specialized views
  const params = new URLSearchParams(window.location.search);
  const familyStudentId = params.get('family');
  const isPrintView = params.get('print') === 'true';

  const activeMobileTab: 'dashboard' | 'list' | 'coletiva' | 'agenda' =
    activeSection === 'coletiva'
      ? 'coletiva'
      : activeSection === 'agenda'
      ? 'agenda'
      : selectedStudent
      ? 'list'
      : mobileIndividualView;

  return (
    <AuthGate>
      <div
        className={cn(
          'flex min-h-screen h-screen h-[100dvh] w-full bg-slate-100 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 print:bg-white print:text-slate-900 print:h-auto print:overflow-visible print:block transition-colors duration-200',
          familyStudentId || isPrintView
            ? 'overflow-y-auto overflow-x-hidden'
            : !isMobileLayout && modePreference === 'desktop'
            ? 'overflow-y-hidden overflow-x-auto'
            : 'overflow-hidden'
        )}
        id="app-root"
      >
        {isPrintView ? (
          <PrintView />
        ) : familyStudentId ? (
          <FamilyView studentId={familyStudentId} />
        ) : (
          <>
            {!isMobileLayout ? (
              <>
                {/* Desktop Sidebar */}
                <aside
                  className={cn(
                    'flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 relative shrink-0',
                    !isResizingSidebar && 'transition-[width] duration-75'
                  )}
                  style={{ width: `${sidebarWidth}px` }}
                  id="app-sidebar"
                >
                  <div className="border-b border-slate-100 dark:border-slate-800 p-6 flex justify-between items-center shrink-0">
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSection('individual');
                          setSelectedStudent(null);
                        }}
                        className="text-left group cursor-pointer"
                        title="Voltar ao Painel Inicial"
                      >
                        <h1 className="mb-1 text-xl font-black leading-tight tracking-wider text-blue-700 dark:text-blue-400 uppercase group-hover:text-blue-800 dark:group-hover:text-blue-300 transition-colors">
                          EduManage
                        </h1>
                        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                          Gestão de Tutoria · Painel Geral
                        </p>
                      </button>
                    </div>
                    {selectedStudent && activeSection === 'individual' && (
                      <button
                        type="button"
                        onClick={() => setSelectedStudent(null)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-400 transition-colors cursor-pointer flex items-center gap-1"
                        title="Abrir Painel de Alertas"
                      >
                        <LayoutDashboard size={13} />
                        <span>Painel</span>
                      </button>
                    )}
                  </div>

                  {/* Navigation Section Toggles */}
                  <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex gap-2 shrink-0">
                    <button
                      onClick={() => {
                        setActiveSection('individual');
                        setSelectedStudent(null);
                      }}
                      className={cn(
                        'flex-1 py-2 text-[10px] font-black uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer',
                        activeSection === 'individual'
                          ? 'bg-blue-600 text-white shadow-lg shadow-blue-100 dark:shadow-none'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                      )}
                    >
                      <Users size={12} />
                      Individual
                    </button>
                    <button
                      onClick={() => {
                        setActiveSection('coletiva');
                        setSelectedStudent(null);
                      }}
                      className={cn(
                        'flex-1 py-2 text-[10px] font-black uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer',
                        activeSection === 'coletiva'
                          ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-100 dark:shadow-none'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                      )}
                    >
                      <BookOpen size={12} />
                      Coletiva
                    </button>
                    <button
                      onClick={() => {
                        setActiveSection('agenda');
                        setSelectedStudent(null);
                      }}
                      className={cn(
                        'flex-1 py-2 text-[10px] font-black uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer',
                        activeSection === 'agenda'
                          ? 'bg-amber-600 text-white shadow-lg shadow-amber-100 dark:shadow-none'
                          : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
                      )}
                    >
                      <Calendar size={12} />
                      Agenda
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                    {activeSection === 'individual' ? (
                      <StudentList
                        onSelectStudent={(s) => {
                          setSelectedStudent(s);
                          setStudentDetailTab('perfil');
                        }}
                        onAddStudent={() => setShowForm(true)}
                        selectedId={selectedStudent?.id}
                      />
                    ) : activeSection === 'coletiva' ? (
                      <div className="p-6 text-center text-slate-400 dark:text-slate-500 flex flex-col items-center justify-center h-full">
                        <BookOpen size={32} className="text-emerald-500/40 mb-3" />
                        <p className="text-xs font-bold uppercase">Painel Ativo:</p>
                        <p className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-800/60 px-3 py-1 mt-2 rounded-full">
                          Tutoria Coletiva
                        </p>
                      </div>
                    ) : (
                      <div className="p-6 text-center text-slate-400 dark:text-slate-500 flex flex-col items-center justify-center h-full">
                        <Calendar size={32} className="text-amber-500/40 mb-3" />
                        <p className="text-xs font-bold uppercase">Painel Ativo:</p>
                        <p className="text-[10px] uppercase font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border border-amber-100 dark:border-amber-800/60 px-3 py-1 mt-2 rounded-full">
                          Agenda de Atendimentos
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 dark:border-slate-800 p-4 shrink-0">
                    <SidebarUserFooter
                      onOpenSettings={() => openSettings('aparencia')}
                      pendingAccessCount={pendingAccessCount}
                    />
                  </div>

                  {/* Resizer Handle na borda direita da barra lateral */}
                  <div
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setIsResizingSidebar(true);
                    }}
                    onTouchStart={() => {
                      setIsResizingSidebar(true);
                    }}
                    onDoubleClick={handleResetSidebarWidth}
                    className={cn(
                      'absolute -right-2 top-0 bottom-0 w-4 z-40 cursor-col-resize flex items-center justify-center group select-none transition-colors',
                      isResizingSidebar ? 'bg-blue-500/20' : 'hover:bg-blue-500/10'
                    )}
                    title="Arraste para redimensionar a página lateral (Duplo clique para restaurar 320px)"
                  >
                    <div
                      className={cn(
                        'w-1 h-12 rounded-full transition-all flex flex-col items-center justify-center gap-0.5',
                        isResizingSidebar
                          ? 'bg-blue-600 h-20 shadow-md shadow-blue-200 dark:shadow-none'
                          : 'bg-slate-300 dark:bg-slate-700 group-hover:bg-blue-500 group-hover:h-16'
                      )}
                    >
                      <div className="w-0.5 h-0.5 rounded-full bg-white opacity-80" />
                      <div className="w-0.5 h-0.5 rounded-full bg-white opacity-80" />
                      <div className="w-0.5 h-0.5 rounded-full bg-white opacity-80" />
                    </div>
                  </div>
                </aside>

                {/* Desktop Main Content Area */}
                <main
                  className={cn(
                    'flex flex-1 flex-col overflow-y-auto overflow-x-hidden print:overflow-visible print:h-auto scroll-smooth bg-slate-50 dark:bg-slate-950 print:bg-white',
                    modePreference === 'desktop' && 'min-w-[680px]'
                  )}
                  id="app-main"
                >
                  {activeSection === 'coletiva' ? (
                    <div className="flex flex-1 flex-col">
                      <CollectiveTutoring />
                    </div>
                  ) : activeSection === 'agenda' ? (
                    <div className="flex flex-1 flex-col">
                      <TutoringCalendar
                        onSelectStudent={(s) => {
                          setSelectedStudent(s);
                          setActiveSection('individual');
                        }}
                        onOpenCheckIns={() => setCheckInTrigger((c) => c + 1)}
                        refreshTrigger={calendarRefreshTrigger}
                      />
                    </div>
                  ) : (
                    <AnimatePresence mode="wait">
                      {!selectedStudent ? (
                        <TutorDashboard
                          onSelectStudent={(s, tab) => {
                            setSelectedStudent(s);
                            setStudentDetailTab(tab || 'perfil');
                          }}
                          onAddStudent={() => setShowForm(true)}
                          onOpenAgenda={() => setActiveSection('agenda')}
                          onOpenSettings={(tab) => openSettings(tab)}
                          refreshTrigger={dashboardRefreshTrigger}
                        />
                      ) : (
                        <motion.div
                          key={selectedStudent.id}
                          initial={{ opacity: 0, x: 20 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -20 }}
                          className="flex flex-1 flex-col"
                        >
                          <StudentDetail
                            student={selectedStudent}
                            onBack={() => setSelectedStudent(null)}
                            initialTab={studentDetailTab}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  )}
                </main>
              </>
            ) : (
              /* Mobile Shell: Compact Top Header + Scrollable Content + Fixed Bottom Navigation Bar */
              <div className="flex flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 w-full">
                {/* Compact Top App Bar (~52px) */}
                <header className="h-[52px] px-3.5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex justify-between items-center shrink-0 gap-2 z-30 print:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSection('individual');
                      setMobileIndividualView('dashboard');
                      setSelectedStudent(null);
                    }}
                    className="text-left min-h-[40px] flex items-center shrink-0 cursor-pointer"
                  >
                    <h1 className="text-base font-black text-blue-700 dark:text-blue-400 uppercase tracking-wide whitespace-nowrap">
                      EduManage
                    </h1>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openSettings('aparencia')}
                      className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Configurações"
                      aria-label="Abrir configurações"
                    >
                      <Settings size={19} />
                      {isMaster && pendingAccessCount > 0 && (
                        <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-rose-600 ring-2 ring-white dark:ring-slate-900" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => logout()}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Sair da conta"
                      aria-label="Sair da conta"
                    >
                      <LogOut size={18} />
                    </button>
                  </div>
                </header>

                {/* Mobile Main Area with safe bottom clearance for fixed nav bar */}
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden pb-[calc(3.85rem+env(safe-area-inset-bottom))]">
                  {activeSection === 'coletiva' ? (
                    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col touch-scroll">
                      <CollectiveTutoring />
                    </div>
                  ) : activeSection === 'agenda' ? (
                    <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                      <TutoringCalendar
                        onSelectStudent={(s) => {
                          setSelectedStudent(s);
                          setActiveSection('individual');
                        }}
                        onOpenCheckIns={() => setCheckInTrigger((c) => c + 1)}
                        refreshTrigger={calendarRefreshTrigger}
                      />
                    </div>
                  ) : !selectedStudent ? (
                    mobileIndividualView === 'list' ? (
                      <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-white dark:bg-slate-900">
                        <StudentList
                          onSelectStudent={(s) => {
                            setSelectedStudent(s);
                            setStudentDetailTab('perfil');
                          }}
                          onAddStudent={() => setShowForm(true)}
                        />
                      </div>
                    ) : (
                      <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 dark:bg-slate-950 touch-scroll">
                        <TutorDashboard
                          onSelectStudent={(s, tab) => {
                            setSelectedStudent(s);
                            setStudentDetailTab(tab || 'perfil');
                          }}
                          onAddStudent={() => setShowForm(true)}
                          onOpenAgenda={() => setActiveSection('agenda')}
                          onOpenSettings={(tab) => openSettings(tab)}
                          refreshTrigger={dashboardRefreshTrigger}
                        />
                      </div>
                    )
                  ) : (
                    <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                      <StudentDetail
                        student={selectedStudent}
                        onBack={() => setSelectedStudent(null)}
                        initialTab={studentDetailTab}
                      />
                    </div>
                  )}
                </div>

                {/* Fixed Bottom Tab Bar (Thumb Zone) */}
                <nav
                  aria-label="Navegação principal"
                  className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pb-safe print:hidden"
                >
                  <div className="grid grid-cols-4 items-center h-14 max-w-xl mx-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('individual');
                        setMobileIndividualView('dashboard');
                        setSelectedStudent(null);
                      }}
                      className={cn(
                        'min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer',
                        activeMobileTab === 'dashboard'
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      )}
                    >
                      <LayoutDashboard size={20} strokeWidth={activeMobileTab === 'dashboard' ? 2.4 : 2} />
                      <span>Painel</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('individual');
                        setMobileIndividualView('list');
                        setSelectedStudent(null);
                      }}
                      className={cn(
                        'min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer',
                        activeMobileTab === 'list'
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      )}
                    >
                      <Users size={20} strokeWidth={activeMobileTab === 'list' ? 2.4 : 2} />
                      <span>Alunos</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('coletiva');
                        setSelectedStudent(null);
                      }}
                      className={cn(
                        'min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer',
                        activeMobileTab === 'coletiva'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      )}
                    >
                      <BookOpen size={20} strokeWidth={activeMobileTab === 'coletiva' ? 2.4 : 2} />
                      <span>Coletiva</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveSection('agenda');
                        setSelectedStudent(null);
                      }}
                      className={cn(
                        'min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer',
                        activeMobileTab === 'agenda'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      )}
                    >
                      <Calendar size={20} strokeWidth={activeMobileTab === 'agenda' ? 2.4 : 2} />
                      <span>Agenda</span>
                    </button>
                  </div>
                </nav>
              </div>
            )}

            {/* Modals */}
            <AnimatePresence>
              {showForm && <StudentForm onClose={() => setShowForm(false)} />}
            </AnimatePresence>

            <SettingsHubModal
              isOpen={showSettingsModal}
              initialTab={settingsInitialTab}
              onClose={() => setShowSettingsModal(false)}
              onSelectStudent={(student, tab) => {
                setSelectedStudent(student);
                setStudentDetailTab(tab || 'perfil');
                setActiveSection('individual');
              }}
              onDataUpdated={() => {
                setDashboardRefreshTrigger((k) => k + 1);
                setCalendarRefreshTrigger((k) => k + 1);
              }}
            />

            <CheckInManager
              forceOpenSignal={checkInTrigger}
              onSelectStudent={(student, tab) => {
                setSelectedStudent(student);
                setStudentDetailTab(tab);
                setActiveSection('individual');
              }}
              onRefresh={() => {
                setCalendarRefreshTrigger((k) => k + 1);
              }}
            />
          </>
        )}
      </div>
    </AuthGate>
  );
}
