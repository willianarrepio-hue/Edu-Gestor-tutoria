import React, { useCallback, useEffect, useState } from 'react';
import { useAuthState } from 'react-firebase-hooks/auth';
import {
  auth,
  signInWithGoogle,
  signInWithEmail,
  registerWithEmail,
  resetPasswordWithEmail,
  normalizeEmail,
  isMasterUser,
  isProfessorDomain,
  db,
  handleFirestoreError,
  OperationType
} from '../lib/firebase';
import {
  GraduationCap,
  ShieldAlert,
  CheckCircle2,
  History,
  Mail,
  Lock,
  User as UserIcon,
  Eye,
  EyeOff,
  KeyRound,
  ArrowLeft,
  ShieldCheck,
  WifiOff
} from 'lucide-react';
import { motion } from 'motion/react';
import { doc, collection, query, orderBy } from 'firebase/firestore';
import { cn } from '../lib/utils';
import { FamilyView } from './FamilyView';
import { AccessProvider } from '../contexts/AccessContext';
import { GlobalCoordinator } from '../types';
import {
  safeGetDoc,
  safeGetDocs,
  safeSetDoc,
  safeAddDoc,
  saveLocalCache,
  loadLocalCache,
  onSyncCompleted,
  useOnlineStatus
} from '../lib/offlineSync';
import { OfflineSyncIndicator } from './OfflineSyncIndicator';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  children: React.ReactNode;
}

type AuthFormMode = 'login' | 'register' | 'reset';

function mapEmailAuthError(err: unknown): { message: string; isProviderDisabled: boolean } {
  const code = String((err as { code?: string })?.code || '');
  const msg = String((err as { message?: string })?.message || '');

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        message: 'E-mail ou senha incorretos. Confira seus dados ou clique em "Esqueci minha senha".',
        isProviderDisabled: false
      };
    case 'auth/email-already-in-use':
      return {
        message: 'Este e-mail já possui cadastro. Acesse pela aba "Entrar" ou redefina sua senha.',
        isProviderDisabled: false
      };
    case 'auth/weak-password':
      return {
        message: 'A senha precisa ter no mínimo 6 caracteres.',
        isProviderDisabled: false
      };
    case 'auth/invalid-email':
      return {
        message: 'Informe um endereço de e-mail válido.',
        isProviderDisabled: false
      };
    case 'auth/too-many-requests':
      return {
        message: 'Muitas tentativas seguidas. Aguarde alguns instantes antes de tentar novamente.',
        isProviderDisabled: false
      };
    case 'auth/network-request-failed':
      return {
        message: 'Sem conexão com a internet para autenticar agora. Conecte-se para fazer o primeiro login.',
        isProviderDisabled: false
      };
    case 'auth/operation-not-allowed':
      return {
        message:
          'O login por E-mail e Senha ainda precisa ser ativado no Firebase Console (Authentication → Sign-in method → E-mail/senha).',
        isProviderDisabled: true
      };
    default:
      return {
        message: msg || 'Não foi possível concluir a autenticação com e-mail e senha.',
        isProviderDisabled: false
      };
  }
}

export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [user, loading, error] = useAuthState(auth);
  const isOnline = useOnlineStatus();
  const normalizedUserEmail = normalizeEmail(user?.email);
  const isMaster = isMasterUser(normalizedUserEmail);
  const isProf = isProfessorDomain(normalizedUserEmail);

  const [familyStudentId, setFamilyStudentId] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [allStudents, setAllStudents] = useState<{ id: string; name: string; class: string }[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);

  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isFamilyAuthenticated, setIsFamilyAuthenticated] = useState(false);
  const [isSettingNewPassword, setIsSettingNewPassword] = useState(false);
  const [familyError, setFamilyError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  // Estados de login / cadastro / recuperação por e-mail
  const [authMode, setAuthMode] = useState<AuthFormMode>('login');
  const [fullNameInput, setFullNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [emailPasswordInput, setEmailPasswordInput] = useState('');
  const [showEmailPassword, setShowEmailPassword] = useState(false);
  const [emailAuthLoading, setEmailAuthLoading] = useState(false);
  const [emailAuthSuccess, setEmailAuthSuccess] = useState<string | null>(null);
  const [cachedDisplayName, setCachedDisplayName] = useState('');

  // Erros e avisos de autenticação Google e iframe
  const [authErrorMessage, setAuthErrorMessage] = useState<string | null>(null);
  const [authErrorIsGooglePopup, setAuthErrorIsGooglePopup] = useState(false);
  const [isInIframe, setIsInIframe] = useState<boolean>(false);

  // Estado da Equipe Gestora (acesso global somente leitura)
  const [coordinatorProfile, setCoordinatorProfile] = useState<GlobalCoordinator | null>(null);
  const [coordinatorLoading, setCoordinatorLoading] = useState(false);

  useEffect(() => {
    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }
  }, []);

  useEffect(() => {
    if (isLookingUp && allStudents.length === 0) {
      fetchAllStudents();
    }
  }, [isLookingUp]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const familyId = params.get('family');

    if (familyId) {
      setFamilyStudentId(familyId);
      try {
        const saved = localStorage.getItem(`family_auth_${familyId}`);
        if (saved === 'approved') {
          setIsFamilyAuthenticated(true);
          recordAccess(familyId);
        }
      } catch {
        console.warn('LocalStorage is not available for persistence.');
      }
    }
  }, []);

  useEffect(() => {
    if (isMaster && window.location.hostname.includes('-dev-')) {
      console.warn(
        'Aviso: Você está usando a URL de desenvolvimento. Para compartilhar o acesso com familiares, use a URL de PRODUÇÃO (Shared App).'
      );
    }
  }, [isMaster]);

  const checkCoordinatorAccess = useCallback(async () => {
    if (!user || !normalizedUserEmail) {
      setCoordinatorProfile(null);
      setCoordinatorLoading(false);
      return;
    }

    const cacheKey = `edumanage_global_coordinator_${normalizedUserEmail}`;
    const cached = loadLocalCache<GlobalCoordinator | null>(cacheKey);

    // Hidratação imediata via cache local para abertura instantânea mesmo offline ou em rede instável
    if (cached !== null) {
      setCoordinatorProfile(cached.data ?? null);
      setCoordinatorLoading(false);
    } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCoordinatorProfile(null);
      setCoordinatorLoading(false);
      return;
    } else {
      setCoordinatorLoading(true);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }

    try {
      const coordSnap = await safeGetDoc(doc(db, 'global_coordinators', normalizedUserEmail));
      if (coordSnap.exists()) {
        const coordData = {
          id: coordSnap.id,
          ...(coordSnap.data() as Omit<GlobalCoordinator, 'id'>)
        };
        setCoordinatorProfile(coordData);
        saveLocalCache(cacheKey, coordData);
      } else {
        setCoordinatorProfile(null);
        if (typeof navigator === 'undefined' || navigator.onLine) {
          saveLocalCache<GlobalCoordinator | null>(cacheKey, null);
        }
      }
    } catch {
      if (cached?.data) {
        setCoordinatorProfile(cached.data);
      } else {
        setCoordinatorProfile(null);
      }
    } finally {
      setCoordinatorLoading(false);
    }
  }, [user, normalizedUserEmail]);

  useEffect(() => {
    checkCoordinatorAccess();
  }, [checkCoordinatorAccess]);

  useEffect(() => {
    return onSyncCompleted(() => {
      checkCoordinatorAccess();
    });
  }, [checkCoordinatorAccess]);

  const recordAccess = async (studentId: string) => {
    try {
      const now = new Date().toISOString();
      await safeSetDoc(
        doc(db, 'students', studentId),
        { lastFamilyAccess: now },
        { merge: true },
        'Registro de acesso da família'
      );

      await safeAddDoc(
        collection(db, 'students', studentId, 'accessLogs'),
        {
          timestamp: now,
          userAgent: navigator.userAgent
        },
        'Log de acesso da família'
      );
    } catch (e) {
      console.warn('Não foi possível registrar log de acesso agora:', e);
    }
  };

  const handleFamilyLogin = async () => {
    if (!familyStudentId) return;
    setFamilyError(null);

    try {
      let data: any = null;
      try {
        const studentDoc = await safeGetDoc(doc(db, 'students', familyStudentId));
        if (studentDoc.exists()) {
          data = studentDoc.data();
          saveLocalCache(`edumanage_family_auth_meta_${familyStudentId}`, {
            familyPassword: data.familyPassword || '',
            familyAccessStatus: data.familyAccessStatus || 'approved'
          });
        }
      } catch {
        const cached = loadLocalCache<{ familyPassword?: string; familyAccessStatus?: string }>(
          `edumanage_family_auth_meta_${familyStudentId}`
        );
        if (cached?.data) {
          data = cached.data;
        }
      }

      if (!data) {
        setFamilyError(
          navigator.onLine
            ? 'Estudante não encontrado.'
            : 'Estudante ainda não disponível no cache off-line. Conecte-se à internet no primeiro acesso.'
        );
        return;
      }

      const correctPassword = data.familyPassword || '123456';

      if (password === correctPassword) {
        if (data.familyAccessStatus !== 'rejected') {
          if (data.familyAccessStatus === 'pending') {
            await safeSetDoc(
              doc(db, 'students', familyStudentId),
              { familyAccessStatus: 'approved' },
              { merge: true },
              'Aprovação de acesso da família'
            );
          }

          if (!data.familyPassword) {
            setIsSettingNewPassword(true);
          } else {
            setIsFamilyAuthenticated(true);
            try {
              localStorage.setItem(`family_auth_${familyStudentId}`, 'approved');
            } catch (e) {
              console.warn('LocalStorage error:', e);
            }
            recordAccess(familyStudentId);
          }
        } else {
          setFamilyError('Acesso negado. Entre em contato com a escola.');
        }
      } else {
        setFamilyError('Senha incorreta.');
      }
    } catch (e) {
      handleFirestoreError(e, OperationType.GET, `students/${familyStudentId}`);
    }
  };

  const handleSetNewPassword = async () => {
    if (!familyStudentId || !newPassword || newPassword !== confirmPassword) {
      setFamilyError('As senhas não coincidem ou são inválidas.');
      return;
    }

    if (newPassword.length < 6) {
      setFamilyError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }

    try {
      await safeSetDoc(
        doc(db, 'students', familyStudentId),
        {
          familyPassword: newPassword,
          familyAccessStatus: 'approved'
        },
        { merge: true },
        'Nova senha do Portal da Família'
      );

      saveLocalCache(`edumanage_family_auth_meta_${familyStudentId}`, {
        familyPassword: newPassword,
        familyAccessStatus: 'approved'
      });

      setIsFamilyAuthenticated(true);
      setIsSettingNewPassword(false);
      try {
        localStorage.setItem(`family_auth_${familyStudentId}`, 'approved');
      } catch (e) {
        console.warn('LocalStorage error:', e);
      }
      recordAccess(familyStudentId);
    } catch {
      setFamilyError('Erro ao salvar nova senha.');
    }
  };

  const handleRequestRecovery = async () => {
    if (!familyStudentId) return;
    try {
      await safeSetDoc(
        doc(db, 'students', familyStudentId),
        { passwordRecoveryRequested: true },
        { merge: true },
        'Solicitação de recuperação de senha'
      );
      setRecoveryNotice(
        navigator.onLine
          ? 'Solicitação de recuperação enviada ao tutor responsável com sucesso.'
          : 'Solicitação salva off-line e será enviada automaticamente quando a conexão retornar.'
      );
      setFamilyError(null);
    } catch {
      setFamilyError('Erro ao enviar solicitação de recuperação.');
    }
  };

  const fetchAllStudents = async () => {
    setLookupLoading(true);
    setFamilyError(null);
    try {
      const q = query(collection(db, 'students'), orderBy('name', 'asc'));
      const snap = await safeGetDocs(q);
      const results: { id: string; name: string; class: string }[] = [];
      snap.forEach((docItem) => {
        const data = docItem.data();
        results.push({
          id: docItem.id,
          name: data.name || '',
          class: data.class || ''
        });
      });
      setAllStudents(results);
      if (results.length > 0) {
        saveLocalCache('edumanage_family_lookup_students', results);
      }
    } catch (e) {
      console.error('Error fetching students:', e);
      const cached = loadLocalCache<{ id: string; name: string; class: string }[]>(
        'edumanage_family_lookup_students'
      );
      if (cached?.data && cached.data.length > 0) {
        setAllStudents(cached.data);
      } else {
        setFamilyError('Erro ao carregar lista de estudantes. Verifique sua conexão.');
      }
    } finally {
      setLookupLoading(false);
    }
  };

  const formatDisplayName = (fullName: string) => {
    const parts = fullName.trim().split(/\s+/);
    if (parts.length <= 1) return parts[0];
    const firstName = parts[0];
    const initials = parts
      .slice(1)
      .map((p) => p.charAt(0).toUpperCase() + '.')
      .join(' ');
    return `${firstName} ${initials}`;
  };

  const [userProfile, setUserProfile] = useState<{ status: 'pending' | 'approved' | 'rejected' } | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const checkUserProfile = useCallback(async () => {
    if (!user?.email) return;
    const cacheKey = `edumanage_user_profile_${user.uid}`;
    const cached = loadLocalCache<{ status: 'pending' | 'approved' | 'rejected' }>(cacheKey);

    if (cached?.data) {
      setUserProfile(cached.data);
      setProfileLoading(false);
    } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setUserProfile(null);
      setProfileLoading(false);
      return;
    } else {
      setProfileLoading(true);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }

    try {
      const profileSnap = await safeGetDoc(doc(db, 'user_access', user.uid));
      if (profileSnap.exists()) {
        const pData = profileSnap.data() as { status: 'pending' | 'approved' | 'rejected' };
        setUserProfile(pData);
        saveLocalCache(cacheKey, pData);
      } else {
        setUserProfile(null);
      }
    } catch (e) {
      if (cached?.data) {
        setUserProfile(cached.data);
      } else {
        handleFirestoreError(e, OperationType.GET, `user_access/${user.uid}`);
      }
    } finally {
      setProfileLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user && !coordinatorLoading && !isProf && !isMaster && !coordinatorProfile) {
      checkUserProfile();
    } else if (!user) {
      setUserProfile(null);
    }
  }, [user, coordinatorLoading, isProf, isMaster, coordinatorProfile, checkUserProfile]);

  const handleRequestAccess = async () => {
    if (!user) return;
    setProfileLoading(true);
    try {
      const payload = {
        email: user.email,
        name: user.displayName || cachedDisplayName || user.email?.split('@')[0] || 'Usuário',
        status: 'pending' as const,
        requestedAt: new Date().toISOString()
      };
      await safeSetDoc(doc(db, 'user_access', user.uid), payload, undefined, 'Solicitação de acesso');
      setUserProfile({ status: 'pending' });
      saveLocalCache(`edumanage_user_profile_${user.uid}`, { status: 'pending' });
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `user_access/${user.uid}`);
    } finally {
      setProfileLoading(false);
    }
  };

  const [isSigningIn, setIsSigningIn] = useState(false);

  const handleGoogleLogin = async () => {
    if (isSigningIn || emailAuthLoading) return;
    setIsSigningIn(true);
    setAuthErrorMessage(null);
    setAuthErrorIsGooglePopup(false);
    setEmailAuthSuccess(null);
    try {
      await signInWithGoogle();
    } catch (e: any) {
      const code = String(e?.code || '');
      const msg = String(e?.message || '');

      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthErrorIsGooglePopup(true);
        setAuthErrorMessage(
          isInIframe
            ? 'A janela de login do Google foi fechada antes da conclusão. Tente clicar novamente, use E-mail e Senha abaixo ou abra o aplicativo em uma nova aba.'
            : 'A janela de login do Google foi fechada antes de concluir o acesso. Clique em "Entrar com Google" para tentar novamente.'
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthErrorIsGooglePopup(true);
        setAuthErrorMessage(
          'O pop-up de login foi bloqueado pelo seu navegador. Autorize pop-ups para este site, entre com E-mail e Senha ou abra em uma nova aba.'
        );
      } else if (
        msg.includes('missing initial state') ||
        msg.includes('sessionStorage') ||
        msg.includes('storage-partitioned') ||
        code === 'auth/internal-error'
      ) {
        setAuthErrorIsGooglePopup(true);
        console.warn('Aviso de autenticação Google (particionamento/estado inicial):', code || msg);
        setAuthErrorMessage(
          'O navegador restringiu o sessionStorage na janela pop-up (comum em painéis incorporados). Você pode entrar com E-mail e Senha logo abaixo ou abrir o app diretamente em uma nova aba.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        console.warn('Domínio não autorizado no Firebase Auth:', window.location.hostname);
        setAuthErrorMessage(
          `Domínio não autorizado (${window.location.hostname}). É necessário incluir este domínio na lista de "Authorized Domains" nas configurações de Autenticação do Firebase Console.`
        );
      } else {
        console.error('Erro de autenticação Google:', e);
        setAuthErrorMessage(
          `Falha na autenticação (${code || 'erro'}): ${msg || 'Não foi possível completar o login com Google.'}`
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emailAuthLoading || isSigningIn) return;

    setAuthErrorMessage(null);
    setAuthErrorIsGooglePopup(false);
    setEmailAuthSuccess(null);

    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthErrorMessage('Por favor, informe um e-mail válido.');
      return;
    }

    if (authMode === 'reset') {
      setEmailAuthLoading(true);
      try {
        await resetPasswordWithEmail(trimmedEmail);
        setEmailAuthSuccess(
          `Enviamos um link de redefinição de senha para ${trimmedEmail}. Confira também a caixa de spam.`
        );
      } catch (err) {
        const mapped = mapEmailAuthError(err);
        setAuthErrorMessage(mapped.message);
      } finally {
        setEmailAuthLoading(false);
      }
      return;
    }

    if (authMode === 'register' && fullNameInput.trim().length < 2) {
      setAuthErrorMessage('Informe seu nome completo para criar a conta.');
      return;
    }

    if (emailPasswordInput.length < 6) {
      setAuthErrorMessage('A senha deve ter no mínimo 6 caracteres.');
      return;
    }

    setEmailAuthLoading(true);
    try {
      if (authMode === 'login') {
        await signInWithEmail(trimmedEmail, emailPasswordInput);
      } else {
        const cleanName = fullNameInput.trim();
        setCachedDisplayName(cleanName);
        const cred = await registerWithEmail(cleanName, trimmedEmail, emailPasswordInput);

        // Se o novo cadastro não pertencer aos domínios SP, registra solicitação pendente automática
        // caso não esteja pré-cadastrado como Master ou Equipe Gestora
        const lowerEmail = normalizeEmail(trimmedEmail);
        if (!isMasterUser(lowerEmail) && !isProfessorDomain(lowerEmail)) {
          let isPreRegisteredCoord = false;
          try {
            const coordDoc = await safeGetDoc(doc(db, 'global_coordinators', lowerEmail));
            isPreRegisteredCoord = coordDoc.exists();
          } catch {
            isPreRegisteredCoord = false;
          }
          if (!isPreRegisteredCoord) {
            try {
              const pendingPayload = {
                email: trimmedEmail,
                name: cleanName,
                status: 'pending' as const,
                requestedAt: new Date().toISOString()
              };
              await safeSetDoc(
                doc(db, 'user_access', cred.user.uid),
                pendingPayload,
                undefined,
                'Solicitação automática de novo cadastro'
              );
              setUserProfile({ status: 'pending' });
              saveLocalCache(`edumanage_user_profile_${cred.user.uid}`, { status: 'pending' });
            } catch {
              // Usuário poderá enviar manualmente pela tela de Acesso Restrito se falhar
            }
          }
        }
      }
    } catch (err) {
      const mapped = mapEmailAuthError(err);
      setAuthErrorMessage(mapped.message);
    } finally {
      setEmailAuthLoading(false);
    }
  };

  const hasAutoAccess = Boolean(user && (isMaster || isProf || coordinatorProfile));

  if (loading || (user && coordinatorLoading) || (profileLoading && !hasAutoAccess)) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-4">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          <p className="text-slate-400 dark:text-slate-500 font-bold uppercase tracking-widest text-[10px]">
            Iniciando ambiente...
          </p>
        </div>
      </div>
    );
  }

  // Handle Family Access Unified Screen
  if (isLookingUp && !isFamilyAuthenticated) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-8 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-10 shadow-2xl border border-slate-200 dark:border-slate-800"
        >
          {isSettingNewPassword ? (
            <>
              <div className="text-center mb-8">
                <div className="mx-auto w-16 h-16 bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center mb-4">
                  <CheckCircle2 size={32} />
                </div>
                <h2 className="text-2xl font-black text-slate-800 dark:text-slate-100 tracking-tight">Nova Senha</h2>
                <p className="text-slate-500 dark:text-slate-400 text-sm mt-2 font-medium">
                  Para sua segurança, defina uma senha definitiva para o primeiro acesso.
                </p>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
                    Nova Senha
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl font-bold focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 outline-none transition-all"
                    placeholder="Mínimo 6 caracteres"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
                    Confirmar Senha
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl font-bold focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 outline-none transition-all"
                    placeholder="Repita a nova senha"
                  />
                </div>

                {familyError && (
                  <p className="text-red-500 dark:text-red-400 text-[10px] font-bold uppercase tracking-wide text-center">
                    {familyError}
                  </p>
                )}

                <button
                  onClick={handleSetNewPassword}
                  className="w-full bg-blue-600 text-white rounded-xl py-4 font-black shadow-lg shadow-blue-100 dark:shadow-none hover:bg-blue-700 transition-all active:scale-95"
                >
                  SALVAR E ACESSAR
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-center mb-8">
                <GraduationCap size={44} className="mx-auto text-blue-600 dark:text-blue-400 mb-4" />
                <h2 className="text-2xl font-black text-slate-800 dark:text-slate-100 tracking-tight">Portal da Família</h2>
                <p className="text-slate-500 dark:text-slate-400 text-sm mt-1 uppercase text-[10px] font-bold tracking-widest leading-relaxed">
                  Selecione o estudante e informe a senha de acesso.
                </p>
              </div>

              <div className="space-y-5">
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
                    Selecione o Estudante
                  </label>
                  <select
                    value={familyStudentId || ''}
                    disabled={lookupLoading}
                    onChange={(e) => {
                      setFamilyStudentId(e.target.value);
                      setFamilyError(null);
                    }}
                    className={cn(
                      'w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-xl font-bold text-slate-700 dark:text-slate-200 focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 outline-none transition-all cursor-pointer appearance-none',
                      lookupLoading && 'opacity-50 cursor-wait'
                    )}
                  >
                    <option value="" disabled>
                      {lookupLoading ? 'Carregando lista de alunos...' : 'Escolha um aluno na lista...'}
                    </option>
                    {allStudents
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatDisplayName(s.name)} - {s.class}
                        </option>
                      ))}
                  </select>
                  {allStudents.length === 0 && !lookupLoading && (
                    <button
                      onClick={fetchAllStudents}
                      className="mt-2 text-[9px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest hover:underline px-1"
                    >
                      Não encontrou o aluno? Clique aqui para recarregar a lista.
                    </button>
                  )}
                </div>

                {familyStudentId && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-4"
                  >
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
                        Senha de Acesso
                      </label>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleFamilyLogin()}
                        className="w-full p-4 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl font-bold focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 outline-none transition-all"
                        placeholder="Padrão: 123456"
                      />
                      <div className="flex justify-between items-center px-1">
                        <button
                          onClick={handleRequestRecovery}
                          className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          Esqueci a senha
                        </button>
                      </div>
                    </div>

                    {recoveryNotice && (
                      <p className="text-emerald-600 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wide text-center bg-emerald-50 dark:bg-emerald-950/50 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800">
                        {recoveryNotice}
                      </p>
                    )}

                    {familyError && (
                      <p className="text-red-500 dark:text-red-300 text-[10px] font-bold uppercase tracking-wide text-center bg-red-50 dark:bg-red-950/50 p-2.5 rounded-xl border border-red-200 dark:border-red-800">
                        {familyError}
                      </p>
                    )}

                    <button
                      onClick={handleFamilyLogin}
                      className="w-full bg-blue-600 text-white rounded-xl py-4 font-black shadow-lg shadow-blue-100 dark:shadow-none hover:bg-blue-700 transition-all active:scale-95"
                    >
                      ACESSAR PORTAL
                    </button>
                  </motion.div>
                )}

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-center">
                  <button
                    onClick={() => {
                      setIsLookingUp(false);
                      setFamilyStudentId(null);
                      setFamilyError(null);
                      setPassword('');
                    }}
                    className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-widest hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
                  >
                    Voltar ao Login Profissional
                  </button>
                </div>
              </div>
            </>
          )}
        </motion.div>
      </div>
    );
  }

  if (!user && !isFamilyAuthenticated) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-slate-100 dark:bg-slate-950 px-3 sm:px-4 py-6 sm:py-8 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-5 sm:p-9 border border-slate-200 dark:border-slate-800 shadow-sm"
        >
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm">
              <GraduationCap size={36} strokeWidth={2.25} />
            </div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">EduManage</h1>
            <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              Gestão de Tutoria &amp; Acompanhamento Escolar
            </p>
          </div>

          {!isOnline && (
            <div className="mb-5 rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3.5 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5">
              <WifiOff size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="font-medium leading-relaxed">
                Você está sem internet agora. O primeiro login neste aparelho precisa de conexão; depois disso, o aplicativo permanece conectado mesmo offline até você clicar em Sair.
              </p>
            </div>
          )}

          {/* Alerta de erro de autenticação */}
          {authErrorMessage && (
            <div className="mb-5 rounded-xl bg-rose-50 dark:bg-rose-950/40 p-3.5 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200 space-y-2">
              <div className="flex items-start gap-2.5">
                <ShieldAlert size={16} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-rose-950 dark:text-rose-100 text-xs">
                    {authErrorIsGooglePopup ? 'Aviso de Autenticação Google' : 'Não foi possível entrar'}
                  </p>
                  <p className="text-xs font-medium text-rose-800 dark:text-rose-200 leading-relaxed mt-0.5">
                    {authErrorMessage}
                  </p>
                </div>
              </div>
              <div className="pt-1.5 border-t border-rose-200/60 dark:border-rose-800/60 flex flex-wrap gap-2">
                {authErrorIsGooglePopup && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-[11px] transition-colors inline-flex items-center gap-1 cursor-pointer"
                  >
                    Abrir em Nova Aba ↗
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAuthErrorMessage(null);
                    setAuthErrorIsGooglePopup(false);
                  }}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg font-semibold text-[11px] transition-colors cursor-pointer"
                >
                  Dispensar
                </button>
              </div>
            </div>
          )}

          {emailAuthSuccess && (
            <div className="mb-5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3.5 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="font-medium leading-relaxed">{emailAuthSuccess}</p>
            </div>
          )}

          {error && (
            <div className="mb-5 rounded-xl bg-red-50 dark:bg-red-950/40 p-3.5 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
              {error.message}
            </div>
          )}

          {/* Seção E-mail e Senha */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-4">
            {authMode !== 'reset' ? (
              <div className="grid grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthErrorMessage(null);
                    setEmailAuthSuccess(null);
                  }}
                  className={cn(
                    'py-2 rounded-md text-xs font-bold transition-colors cursor-pointer',
                    authMode === 'login'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  )}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthErrorMessage(null);
                    setEmailAuthSuccess(null);
                  }}
                  className={cn(
                    'py-2 rounded-md text-xs font-bold transition-colors cursor-pointer',
                    authMode === 'register'
                      ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  )}
                >
                  Criar Conta
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
                  <KeyRound size={15} className="text-blue-600 dark:text-blue-400" />
                  <span className="text-xs font-bold">Redefinir Senha</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthErrorMessage(null);
                    setEmailAuthSuccess(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <ArrowLeft size={12} />
                  Voltar
                </button>
              </div>
            )}

            <form onSubmit={handleEmailAuthSubmit} className="space-y-3">
              {authMode === 'register' && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Nome Completo</label>
                  <div className="relative">
                    <UserIcon
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                    />
                    <input
                      type="text"
                      required
                      value={fullNameInput}
                      onChange={(e) => setFullNameInput(e.target.value)}
                      placeholder="Ex: Maria Aparecida Silva"
                      autoComplete="name"
                      className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">E-mail</label>
                <div className="relative">
                  <Mail
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  />
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="nome@prof.educacao.sp.gov.br"
                    autoComplete="email"
                    className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"
                  />
                </div>
              </div>

              {authMode !== 'reset' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Senha</label>
                    {authMode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('reset');
                          setAuthErrorMessage(null);
                          setEmailAuthSuccess(null);
                        }}
                        className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer min-h-[32px]"
                      >
                        Esqueci minha senha
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                    />
                    <input
                      type={showEmailPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={emailPasswordInput}
                      onChange={(e) => setEmailPasswordInput(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                      className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-11 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEmailPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
                      title={showEmailPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showEmailPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              )}

              {authMode === 'register' && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Contas com domínio da rede SP têm liberação automática. Outros domínios são liberados após aprovação ou cadastro na Equipe Gestora.
                </p>
              )}

              {authMode === 'reset' && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Informe o e-mail cadastrado para receber um link seguro de redefinição de senha.
                </p>
              )}

              <button
                type="submit"
                disabled={emailAuthLoading || isSigningIn}
                className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {emailAuthLoading && (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                )}
                <span>
                  {emailAuthLoading
                    ? authMode === 'register'
                      ? 'Criando conta...'
                      : authMode === 'reset'
                      ? 'Enviando link...'
                      : 'Entrando...'
                    : authMode === 'register'
                    ? 'Criar Conta e Entrar'
                    : authMode === 'reset'
                    ? 'Enviar Link de Redefinição'
                    : 'Entrar com E-mail'}
                </span>
              </button>
            </form>
          </div>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span className="text-xs font-semibold text-slate-400 dark:text-slate-500">ou</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={isSigningIn || emailAuthLoading}
            className={cn(
              'flex w-full min-h-[44px] items-center justify-center gap-3 rounded-xl py-2.5 px-4 text-sm font-bold transition-all border',
              isSigningIn || emailAuthLoading
                ? 'bg-slate-50 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 cursor-not-allowed'
                : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer'
            )}
          >
            {isSigningIn ? (
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-slate-400 border-t-transparent" />
            ) : (
              <img
                src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
                className="w-4 h-4"
                alt="Google"
              />
            )}
            <span>{isSigningIn ? 'Autenticando...' : 'Entrar com Google'}</span>
          </button>

          {isInIframe && !authErrorMessage && (
            <div className="mt-3 p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-950 dark:text-blue-200 text-xs flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-blue-900 dark:text-blue-200">
                Usando login Google no painel incorporado?
              </span>
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-bold text-blue-700 dark:text-blue-400 hover:underline shrink-0"
              >
                Abrir em Nova Aba ↗
              </a>
            </div>
          )}

          <div className="mt-4 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => {
                setIsLookingUp(true);
                fetchAllStudents();
              }}
              className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-slate-800 py-2.5 px-4 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-slate-800 dark:hover:bg-slate-700 cursor-pointer"
            >
              Sou da Família (Consulta)
            </button>
            <PWAInstallButton />
          </div>

          <p className="mt-6 text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
            Corpo Docente &amp; Gestão Escolar
          </p>
        </motion.div>
        <OfflineSyncIndicator />
      </div>
    );
  }

  // Handle unknown domains (não é Professor SP, não é Master e não é membro da Equipe Gestora)
  if (user && !isProf && !isMaster && !coordinatorProfile && !isFamilyAuthenticated) {
    if (!userProfile) {
      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-8">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-10 shadow-xl border border-slate-200 dark:border-slate-800 text-center"
          >
            <ShieldAlert size={48} className="mx-auto text-amber-500 mb-6" />
            <h2 className="text-xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tight mb-2">
              Acesso Restrito
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mb-8 leading-relaxed">
              Seu e-mail (<span className="text-slate-800 dark:text-slate-100 font-bold">{user.email}</span>) não pertence aos domínios da rede SP e ainda não está cadastrado na Equipe Gestora. Solicite liberação ao administrador Master.
            </p>
            <button
              onClick={handleRequestAccess}
              className="w-full bg-blue-600 text-white rounded-xl py-4 font-black shadow-lg hover:bg-blue-700 transition-all active:scale-95 cursor-pointer"
            >
              SOLICITAR ACESSO
            </button>
            <button
              onClick={() => auth.signOut()}
              className="mt-6 text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest hover:text-red-500 transition-colors cursor-pointer"
            >
              Sair da Conta
            </button>
          </motion.div>
        </div>
      );
    }

    if (userProfile.status === 'pending') {
      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-8">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-10 shadow-xl border border-slate-200 dark:border-slate-800 text-center"
          >
            <div className="mx-auto w-16 h-16 bg-amber-50 dark:bg-amber-950/50 rounded-full flex items-center justify-center mb-6">
              <History size={32} className="text-amber-500 animate-pulse" />
            </div>
            <h2 className="text-xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tight mb-2">
              Acesso Pendente
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mb-8 leading-relaxed">
              Sua solicitação (<span className="font-bold text-slate-700 dark:text-slate-200">{user.email}</span>) está em análise pelo administrador Master. Caso você faça parte da Equipe Gestora, peça ao Master para cadastrá-la no painel inicial.
            </p>
            <button
              onClick={async () => {
                await checkCoordinatorAccess();
                await checkUserProfile();
              }}
              className="w-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl py-4 font-black hover:bg-slate-200 dark:hover:bg-slate-700 transition-all mb-4 cursor-pointer"
            >
              ATUALIZAR STATUS
            </button>
            <button
              onClick={() => auth.signOut()}
              className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest hover:text-red-500 transition-colors cursor-pointer"
            >
              Sair da Conta
            </button>
          </motion.div>
        </div>
      );
    }

    if (userProfile.status === 'rejected') {
      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-slate-50 dark:bg-slate-950 px-4 py-8">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-10 shadow-xl border border-slate-200 dark:border-slate-800 text-center"
          >
            <ShieldAlert size={48} className="mx-auto text-red-500 mb-6" />
            <h2 className="text-xl font-black text-slate-800 dark:text-slate-100 uppercase tracking-tight mb-2">
              Acesso Negado
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium mb-8 leading-relaxed">
              Sua solicitação de acesso foi recusada. Entre em contato com a gestão da escola.
            </p>
            <button
              onClick={() => auth.signOut()}
              className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest hover:text-red-500 transition-colors underline cursor-pointer"
            >
              Fazer logout
            </button>
          </motion.div>
        </div>
      );
    }
  }

  if (isFamilyAuthenticated && familyStudentId) {
    return (
      <>
        <FamilyView studentId={familyStudentId} />
        <OfflineSyncIndicator />
      </>
    );
  }

  const effectiveDisplayName =
    user?.displayName || cachedDisplayName || coordinatorProfile?.name || user?.email?.split('@')[0] || '';

  return (
    <AccessProvider
      userEmail={normalizedUserEmail}
      currentUid={user?.uid || ''}
      displayName={effectiveDisplayName}
      coordinatorProfile={coordinatorProfile}
      refreshCoordinatorAccess={checkCoordinatorAccess}
    >
      {children}
      <OfflineSyncIndicator />
    </AccessProvider>
  );
};

