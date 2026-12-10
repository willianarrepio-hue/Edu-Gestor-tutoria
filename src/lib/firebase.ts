import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  signOut,
  setPersistence,
  browserLocalPersistence,
  onIdTokenChanged
} from 'firebase/auth';
import { 
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  memoryLocalCache,
  Firestore
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { saveAuthContextToOutboxMeta, clearAuthContextFromOutboxMeta } from './outbox';

const app = initializeApp(firebaseConfig);

function createPersistentFirestore(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager()
        })
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch (err) {
    console.warn('Multi-tab IndexedDB persistence unavailable, trying single-tab:', err);
    try {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    } catch {
      try {
        return initializeFirestore(
          app,
          {
            experimentalForceLongPolling: true,
            ignoreUndefinedProperties: true,
            localCache: persistentLocalCache({
              tabManager: persistentSingleTabManager(undefined)
            })
          },
          firebaseConfig.firestoreDatabaseId
        );
      } catch {
        return initializeFirestore(
          app,
          {
            experimentalForceLongPolling: true,
            ignoreUndefinedProperties: true,
            localCache: memoryLocalCache()
          },
          firebaseConfig.firestoreDatabaseId
        );
      }
    }
  }
}

export const db = createPersistentFirestore();
export const auth = getAuth(app);

// Garante persistência local do usuário autenticado mesmo offline
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Aviso: Não foi possível pré-configurar persistência local:', err);
});

// Mantém contexto de autenticação atualizado no IndexedDB para sync em segundo plano pelo Service Worker
if (typeof window !== 'undefined') {
  onIdTokenChanged(auth, async (user) => {
    if (!user) {
      await clearAuthContextFromOutboxMeta();
      return;
    }
    try {
      const tokenResult = await user.getIdTokenResult();
      const expiresAt = tokenResult.expirationTime
        ? new Date(tokenResult.expirationTime).getTime()
        : Date.now() + 50 * 60 * 1000;

      await saveAuthContextToOutboxMeta({
        key: 'firebaseAuth',
        token: tokenResult.token,
        expiresAt,
        uid: user.uid,
        email: user.email,
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId
      });
    } catch {
      // ignore offline token refresh failure
    }
  });
}

// Provedor Google configurado com seleção explícita de conta
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Autenticação disparada diretamente no gesto do usuário para evitar bloqueio/fechamento de pop-up
export const signInWithGoogle = () => {
  return signInWithPopup(auth, googleProvider);
};

export const normalizeEmail = (email: string | null | undefined): string => {
  return email?.trim().toLowerCase() || '';
};

export const signInWithEmail = (email: string, password: string) => {
  return signInWithEmailAndPassword(auth, email.trim(), password);
};

export const registerWithEmail = async (name: string, email: string, password: string) => {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const trimmedName = name.trim();
  if (trimmedName) {
    await updateProfile(credential.user, { displayName: trimmedName });
    try {
      await credential.user.reload();
      await credential.user.getIdToken(true);
    } catch {
      // ignore token refresh errors
    }
  }
  // Envia verificação em segundo plano sem bloquear o acesso imediato
  sendEmailVerification(credential.user).catch(() => {});
  return credential;
};

export const resetPasswordWithEmail = (email: string) => {
  return sendPasswordResetEmail(auth, email.trim());
};

export const logout = async () => {
  try {
    const email = auth.currentUser?.email?.trim().toLowerCase();
    const uid = auth.currentUser?.uid;
    if (email) localStorage.removeItem(`edumanage_global_coordinator_${email}`);
    if (uid) localStorage.removeItem(`edumanage_user_profile_${uid}`);
  } catch {
    // ignore storage cleanup errors
  }
  return signOut(auth);
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export const MASTER_EMAILS = [
  'williamsilva01@PROF.EDUCACAO.SP.GOV.BR',
  'willian.arrepio@gmail.com'
];

export const PROFESSOR_DOMAINS = [
  'prof.educacao.sp.gov.br',
  'professor.educacao.sp.gov.br',
  'educacao.sp.gov.br',
  'escola.sp.gov.br',
  'servidor.educacao.sp.gov.br'
];

export const GOOGLE_DOMAINS = [
  'gmail.com',
  'googlemail.com'
];

export const isMasterUser = (email: string | null | undefined) => {
  if (!email) return false;
  return MASTER_EMAILS.some(e => e.toLowerCase() === email.toLowerCase());
};

export const isProfessorDomain = (email: string | null | undefined) => {
  if (!email) return false;
  const domain = email.split('@')[1]?.toLowerCase();
  return PROFESSOR_DOMAINS.includes(domain);
};

export const isGoogleDomain = (email: string | null | undefined) => {
  if (!email) return false;
  const domain = normalizeEmail(email).split('@')[1] || '';
  return GOOGLE_DOMAINS.includes(domain);
};

export const isGoogleLinkedUser = (
  user: {
    email?: string | null;
    providerData?: Array<{ providerId?: string | null }> | null;
  } | null | undefined
): boolean => {
  if (!user) return false;
  const hasGoogleProvider = Boolean(
    user.providerData?.some((provider) => provider?.providerId === 'google.com')
  );
  return hasGoogleProvider || isGoogleDomain(user.email);
};

export const isStudentAssociatedWithUser = (
  student: {
    createdBy?: string;
    tutorContact?: string;
    tutorId?: string;
    approvedProfessors?: string[];
  },
  email?: string | null,
  uid?: string | null
): boolean => {
  const normalizedEmail = email?.trim().toLowerCase() || '';
  if (!normalizedEmail && !uid) return false;

  const isCreator =
    Boolean(normalizedEmail) &&
    Boolean(student.createdBy) &&
    student.createdBy!.trim().toLowerCase() === normalizedEmail;

  const isTutorContact =
    Boolean(normalizedEmail) &&
    Boolean(student.tutorContact) &&
    student.tutorContact!.trim().toLowerCase() === normalizedEmail;

  const isApproved =
    Boolean(normalizedEmail) &&
    Boolean(
      student.approvedProfessors?.some(
        (profEmail) => profEmail.trim().toLowerCase() === normalizedEmail
      )
    );

  const isTutorUid = Boolean(uid) && Boolean(student.tutorId) && student.tutorId === uid;

  return isCreator || isTutorContact || isApproved || isTutorUid;
};

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
