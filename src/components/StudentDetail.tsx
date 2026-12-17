import React, { useState, useEffect, useMemo } from 'react';
import { Student, TutoringEvolution, AcademicTracking, SubjectGrade, AgreementLog, AccessLog, AcademicAchievement, TutoringSchedule, WeeklyAttendanceRecord } from '../types';
import { WeeklyAttendanceModal } from './WeeklyAttendanceModal';
import { calculateAttendanceMetrics, getSPWeekSummary } from '../lib/spSchoolCalendar';
import { 
  User, 
  Target, 
  GraduationCap, 
  ArrowLeft, 
  Plus, 
  Edit2, 
  Save, 
  AlertTriangle,
  AlertCircle,
  History,
  Users,
  Zap,
  TrendingDown,
  Phone,
  Calendar,
  Home,
  Share2,
  Copy,
  Check,
  X,
  Printer,
  Trash2,
  Download,
  FileText,
  ChevronRight,
  Mail,
  BarChart2,
  Table,
  Lock,
  ShieldAlert,
  Trophy,
  Award,
  Star,
  Medal,
  Clock,
  Archive,
  ArchiveRestore,
  Settings2,
  ExternalLink,
  Send,
  MessageCircle,
  FileSpreadsheet,
  CheckCircle2,
  Eye
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer,
  Cell
} from 'recharts';
import { doc, collection, query, orderBy, limit, where, or } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, auth, isStudentAssociatedWithUser } from '../lib/firebase';
import { useAccess } from '../contexts/AccessContext';
import {
  safeGetDocs,
  safeSetDoc,
  safeDeleteDoc,
  applyOutboxToDocumentData,
  useOutboxVersion
} from '../lib/offlineSync';
import { useDocument, useCollection } from 'react-firebase-hooks/firestore';
import { cn, safeFormatDate } from '../lib/utils';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { EmailPreviewModal } from './EmailPreviewModal';
import { EmailConfigModal } from './EmailConfigModal';
import { UnifiedAttendanceModal } from './UnifiedAttendanceModal';
import { WhatsAppMessageModal } from './WhatsAppMessageModal';
import { BatchCsvImportModal } from './BatchCsvImportModal';
import { WhatsAppTemplateType } from '../lib/whatsappAndIcs';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import { useTheme } from '../contexts/ThemeContext';
import { 
  sendTutoringFollowupNotification, 
  fetchNextTutoringSchedule, 
  isAutoDispatchConfigured, 
  syncWebhookConfigFromFirestore,
  getAutoOpenGmailPref, 
  createGmailComposeLink, 
  createMailtoLink, 
  extractValidEmails 
} from '../lib/notificationService';
import { generateTutoringEmailTemplate, EmailNotificationPayload } from '../lib/emailTemplate';
import { StudentPhotoManager } from './StudentPhotoManager';
import { ATTENTION_BORDER_CONFIG, AttentionBorderColor } from '../lib/imageUtils';

interface StudentDetailProps {
  student: Student;
  onBack: () => void;
  initialTab?: TabType;
  allStudents?: Student[];
}

type TabType = 'perfil' | 'tutoria' | 'academico' | 'seguranca';

const getAchievementIcon = (type: string) => {
  switch (type) {
    case 'destaque': return <Star className="text-amber-500" size={18} />;
    case 'certificacao': return <Award className="text-blue-500" size={18} />;
    case 'olimpiada': return <Medal className="text-emerald-500" size={18} />;
    case 'evolucao': return <TrendingDown className="rotate-180 text-blue-600" size={18} />;
    case 'socioemocional': return <Zap className="text-purple-500" size={18} />;
    default: return <Trophy className="text-slate-400" size={18} />;
  }
};

export const StudentDetail: React.FC<StudentDetailProps> = ({ student, onBack, initialTab, allStudents }) => {
  const {
    isGlobalCoordinator,
    hasGlobalReadAccess,
    userEmail: ctxUserEmail,
    currentUid
  } = useAccess();
  const { isMobileLayout } = useDeviceMode();
  const [activeTab, setActiveTab] = React.useState<TabType>(initialTab || 'perfil');
  const [allStudentsList, setAllStudentsList] = React.useState<Student[]>(allStudents || []);

  React.useEffect(() => {
    if (!auth.currentUser) return;
    const currentEmail = auth.currentUser.email?.trim().toLowerCase() || '';
    const activeUid = currentUid || auth.currentUser.uid;

    if (allStudents && allStudents.length > 0) {
      const scoped = allStudents.filter(
        s =>
          isStudentAssociatedWithUser(s, currentEmail, activeUid) &&
          ((s.isArchived !== true && s.isActive !== false) || s.id === student.id)
      );
      setAllStudentsList(scoped);
      return;
    }

    const q = hasGlobalReadAccess
      ? query(collection(db, 'students'), orderBy('name', 'asc'))
      : currentEmail
        ? query(
            collection(db, 'students'),
            or(
              where('tutorId', '==', activeUid),
              where('createdBy', '==', currentEmail),
              where('tutorContact', '==', currentEmail),
              where('approvedProfessors', 'array-contains', currentEmail)
            )
          )
        : query(
            collection(db, 'students'),
            where('tutorId', '==', activeUid)
          );
    safeGetDocs(q).then(snap => {
      const list = snap.docs
        .map(d => ({ id: d.id, ...d.data() } as Student))
        .filter(
          s =>
            isStudentAssociatedWithUser(s, currentEmail, activeUid) &&
            ((s.isArchived !== true && s.isActive !== false) || s.id === student.id)
        )
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));

      if (list.length > 0) {
        setAllStudentsList(list);
      } else if (isStudentAssociatedWithUser(student, currentEmail, activeUid)) {
        setAllStudentsList([student]);
      } else {
        setAllStudentsList([]);
      }
    }).catch(e => {
      console.warn("Could not fetch students for unified modal:", e);
      setAllStudentsList(
        isStudentAssociatedWithUser(student, currentEmail, activeUid) ? [student] : []
      );
    });
  }, [allStudents, auth.currentUser?.uid, auth.currentUser?.email, currentUid, hasGlobalReadAccess, student]);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [showShareModal, setShowShareModal] = React.useState(false);
  const [schedules, setSchedules] = useState<TutoringSchedule[]>([]);

  useEffect(() => {
    const schedulesRef = collection(db, 'schedules');
    const activeUid = currentUid || auth.currentUser?.uid || '';
    const q = hasGlobalReadAccess
      ? query(schedulesRef, where('studentId', '==', student.id))
      : activeUid
        ? query(
            schedulesRef,
            where('studentId', '==', student.id),
            where('tutorId', '==', activeUid)
          )
        : null;
    if (!q) {
      setSchedules([]);
      return;
    }
    safeGetDocs(q).then(snap => {
      const list = snap.docs.map(d => d.data() as TutoringSchedule);
      setSchedules(list.sort((a, b) => {
        const dComp = a.date.localeCompare(b.date);
        if (dComp !== 0) return dComp;
        return a.startTime.localeCompare(b.startTime);
      }));
    }).catch(e => console.error("Error fetching student schedules:", e));
  }, [student.id, hasGlobalReadAccess, currentUid]);

  // Firestore Docs
  const [studentDoc, studentLoading, studentError] = useDocument(doc(db, 'students', student.id));
  const [evolutionDoc, evolutionLoading, evolutionError] = useDocument(doc(db, `students/${student.id}/evolution/current`));
  const [academicDoc, academicLoading, academicError] = useDocument(doc(db, `students/${student.id}/academic/current`));
  const [agreementsDoc, agreementsLoading, agreementsError] = useDocument(doc(db, `students/${student.id}/agreements/history`));
  const [accessLogsCol, accessLogsLoading, accessLogsError] = useCollection(
    query(collection(db, 'students', student.id, 'accessLogs'), orderBy('timestamp', 'desc'), limit(30))
  );

  React.useEffect(() => {
    if (studentError) handleFirestoreError(studentError, OperationType.GET, `students/${student.id}`);
    if (evolutionError) handleFirestoreError(evolutionError, OperationType.GET, `students/${student.id}/evolution/current`);
    if (academicError) handleFirestoreError(academicError, OperationType.GET, `students/${student.id}/academic/current`);
    if (agreementsError) handleFirestoreError(agreementsError, OperationType.GET, `students/${student.id}/agreements/history`);
    if (accessLogsError) handleFirestoreError(accessLogsError, OperationType.LIST, `students/${student.id}/accessLogs`);
  }, [studentError, evolutionError, academicError, agreementsError, accessLogsError]);

  const outboxVersion = useOutboxVersion();

  const currentStudent = React.useMemo(() => {
    const base = studentDoc?.data() ? ({ id: student.id, ...studentDoc.data() } as Student) : student;
    const overlaid = applyOutboxToDocumentData<Student>(`students/${student.id}`, base);
    return overlaid ? ({ ...overlaid, id: student.id } as Student) : base;
  }, [studentDoc, student, outboxVersion]);

  const evolution = React.useMemo(() => {
    const base = evolutionDoc?.data() as TutoringEvolution | undefined;
    return applyOutboxToDocumentData<TutoringEvolution>(`students/${student.id}/evolution/current`, base);
  }, [evolutionDoc, student.id, outboxVersion]);

  const academic = React.useMemo(() => {
    const base = academicDoc?.data() as AcademicTracking | undefined;
    return applyOutboxToDocumentData<AcademicTracking>(`students/${student.id}/academic/current`, base);
  }, [academicDoc, student.id, outboxVersion]);

  const rawAgreements = React.useMemo(() => {
    const base = agreementsDoc?.data() as { list?: AgreementLog[] } | undefined;
    const overlaid = applyOutboxToDocumentData<{ list?: AgreementLog[] }>(
      `students/${student.id}/agreements/history`,
      base
    );
    return (overlaid?.list || []) as AgreementLog[];
  }, [agreementsDoc, student.id, outboxVersion]);

  const [optimisticAgreements, setOptimisticAgreements] = React.useState<AgreementLog[] | null>(null);
  const agreements = optimisticAgreements ?? rawAgreements;

  React.useEffect(() => {
    setOptimisticAgreements(null);
  }, [agreementsDoc, outboxVersion]);
  const accessLogs = (accessLogsCol?.docs.map(d => ({ id: d.id, ...d.data() } as AccessLog)) || [])
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const userEmail = ctxUserEmail || auth.currentUser?.email?.trim().toLowerCase() || '';
  const isCreator = (currentStudent.createdBy && currentStudent.createdBy.trim().toLowerCase() === userEmail) ||
                    (currentStudent.tutorContact && currentStudent.tutorContact.trim().toLowerCase() === userEmail) ||
                    (currentStudent.tutorId === (currentUid || auth.currentUser?.uid));
  const isApprovedProfessor = currentStudent.approvedProfessors?.some(
    email => email.trim().toLowerCase() === userEmail
  ) || false;
  const isDirectlyAuthorized = isCreator || isApprovedProfessor;
  const hasFullAccess = isDirectlyAuthorized && !isGlobalCoordinator;
  const isReadOnly = !hasFullAccess;

  const nextSchedule = React.useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const active = schedules.filter(s => 
      (s.status === 'Agendado' || s.status === 'Reagendado') && 
      s.date >= todayStr
    );
    return active[0] || null;
  }, [schedules]);

  const [isEditingProfile, setIsEditingProfile] = React.useState(false);
  const [showArchiveModal, setShowArchiveModal] = React.useState(false);
  const [archiveReasonInput, setArchiveReasonInput] = React.useState('Virada de Ano Letivo');
  const [whatsAppConfig, setWhatsAppConfig] = useState<{ open: boolean; template: WhatsAppTemplateType }>({
    open: false,
    template: 'lembrete'
  });
  const [showGradesCsvModal, setShowGradesCsvModal] = useState(false);

  const latestFamilyAck = React.useMemo(
    () => accessLogs.find((log) => log.type === 'ciencia_familia') || null,
    [accessLogs]
  );

  const criticalSubjects = useMemo(() => {
    const gMap = academic?.grades || {};
    return (Object.entries(gMap) as [string, SubjectGrade][])
      .filter(
        ([, g]) =>
          (g.final !== undefined && g.final < 5) ||
          [g.q1, g.q2, g.q3, g.q4].some((v) => v !== undefined && v < 5)
      )
      .map(([sub]) => sub);
  }, [academic?.grades]);

  // Controle de Presença Semanal (Pop-up e Alertas)
  const [showWeeklyAttendanceModal, setShowWeeklyAttendanceModal] = useState(false);
  const [hasAutoCheckedAttendance, setHasAutoCheckedAttendance] = useState(false);

  const attendanceMetrics = useMemo(() => {
    return calculateAttendanceMetrics(
      academic?.weeklyRecords || {},
      academic?.attendance
    );
  }, [academic]);

  // Checagem automática ao abrir a ficha do aluno (se a semana atual ainda não foi preenchida)
  useEffect(() => {
    if (hasFullAccess && !academicLoading && academicDoc && !hasAutoCheckedAttendance) {
      setHasAutoCheckedAttendance(true);
      const currentWeekInfo = getSPWeekSummary(new Date());
      const isAlreadyRecorded = Boolean(academic?.weeklyRecords?.[currentWeekInfo.weekKey]);
      if (!isAlreadyRecorded) {
        setShowWeeklyAttendanceModal(true);
      }
    }
  }, [hasFullAccess, academicLoading, academicDoc, hasAutoCheckedAttendance, academic]);

  const [profileForm, setProfileForm] = React.useState({
    name: student.name,
    class: student.class,
    academicYear: student.academicYear || new Date().getFullYear(),
    isArchived: student.isArchived || false,
    archivedReason: student.archivedReason || '',
    birthDate: student.birthDate || '',
    phone: student.phone || '',
    address: student.address || '',
    tutorName: student.tutorName || '',
    tutorContact: student.tutorContact || '',
    family: student.family || {
      fatherName: '',
      fatherPhone: '',
      motherName: '',
      motherPhone: '',
      history: ''
    },
    dreams: Array.from({ length: 3 }, (_, i) => student.visionOfFuture?.dreams?.[i] || ''),
    lifeProject: Array.from({ length: 3 }, (_, i) => student.visionOfFuture?.lifeProject?.[i] || ''),
    studentEmail: student.studentEmail || student.email || '',
    email: student.email || student.studentEmail || '',
    parentEmails: student.parentEmails || [],
    parentEmailsInput: (student.parentEmails || []).join(', '),
    familyPassword: student.familyPassword || '',
    familyAccessStatus: student.familyAccessStatus || 'approved',
    photoUrl: student.photoUrl || '',
    attentionBorderColor: (student.attentionBorderColor || 'none') as AttentionBorderColor
  });

  const resetProfileForm = () => {
    setProfileForm({
      name: currentStudent.name,
      class: currentStudent.class,
      academicYear: currentStudent.academicYear || new Date().getFullYear(),
      isArchived: currentStudent.isArchived || false,
      archivedReason: currentStudent.archivedReason || '',
      birthDate: currentStudent.birthDate || '',
      phone: currentStudent.phone || '',
      address: currentStudent.address || '',
      tutorName: currentStudent.tutorName || '',
      tutorContact: currentStudent.tutorContact || '',
      family: currentStudent.family || {
        fatherName: '',
        fatherPhone: '',
        motherName: '',
        motherPhone: '',
        history: ''
      },
      dreams: Array.from({ length: 3 }, (_, i) => currentStudent.visionOfFuture?.dreams?.[i] || ''),
      lifeProject: Array.from({ length: 3 }, (_, i) => currentStudent.visionOfFuture?.lifeProject?.[i] || ''),
      studentEmail: currentStudent.studentEmail || currentStudent.email || '',
      email: currentStudent.email || currentStudent.studentEmail || '',
      parentEmails: currentStudent.parentEmails || [],
      parentEmailsInput: (currentStudent.parentEmails || []).join(', '),
      familyPassword: currentStudent.familyPassword || '',
      familyAccessStatus: currentStudent.familyAccessStatus || 'approved',
      photoUrl: currentStudent.photoUrl || '',
      attentionBorderColor: (currentStudent.attentionBorderColor || 'none') as AttentionBorderColor
    });
  };

  const handleToggleArchive = async (willArchive: boolean, reason?: string) => {
    try {
      const payload = {
        ...currentStudent,
        isArchived: willArchive,
        isActive: !willArchive,
        archivedAt: willArchive ? new Date().toISOString() : null,
        archivedReason: willArchive ? (reason || archiveReasonInput || 'Arquivado pelo tutor') : null,
        updatedAt: new Date().toISOString()
      };
      await safeSetDoc(
        doc(db, 'students', currentStudent.id),
        JSON.parse(JSON.stringify(payload)),
        undefined,
        `Arquivamento (${currentStudent.name})`
      );
      setShowArchiveModal(false);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `students/${currentStudent.id}`);
    }
  };

  const isBirthdayToday = () => {
    if (!currentStudent.birthDate) return false;
    const today = new Date();
    const [year, month, day] = currentStudent.birthDate.split('-').map(Number);
    return today.getMonth() + 1 === month && today.getDate() === day;
  };

  const sendBirthdayReminder = () => {
    if (!currentStudent.tutorContact) {
      alert("Tutor não possui contato registrado.");
      return;
    }
    const subject = encodeURIComponent(`Lembrete: Aniversário de ${currentStudent.name}`);
    const body = encodeURIComponent(`Olá ${currentStudent.tutorName},\n\nGostaria de lembrar que hoje é o aniversário do estudante ${currentStudent.name}.\n\nSeria um ótimo momento para uma mensagem de incentivo ou parabéns!\n\nAtenciosamente,\nSistema EduManage`);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  const [profileErrors, setProfileErrors] = React.useState<Record<string, string>>({});
  const [showDeleteConfirm, setShowDeleteConfirm] = React.useState(false);

  const validateProfile = () => {
    const errors: Record<string, string> = {};
    if (!profileForm.name.trim()) errors.name = 'Nome obrigatório';
    if (!profileForm.class.trim()) errors.class = 'Turma obrigatória';
    setProfileErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const saveProfile = async () => {
    if (!validateProfile()) return;
    try {
      const rawTutorContact = profileForm.tutorContact?.trim() || '';
      const normalizedTutorContact = rawTutorContact.includes('@')
        ? rawTutorContact.toLowerCase()
        : rawTutorContact;
      const normalizedStudentEmail = (profileForm.studentEmail || profileForm.email || '').trim().toLowerCase();
      const normalizedParentEmails = extractValidEmails(
        profileForm.parentEmailsInput !== undefined
          ? profileForm.parentEmailsInput
          : profileForm.parentEmails
      );

      const { parentEmailsInput: _ignoredParentInput, ...profileWithoutTemp } = profileForm;

      const payload = JSON.parse(JSON.stringify({
        ...currentStudent,
        ...profileWithoutTemp,
        studentEmail: normalizedStudentEmail || undefined,
        email: normalizedStudentEmail || undefined,
        parentEmails: normalizedParentEmails,
        tutorContact: normalizedTutorContact,
        visionOfFuture: {
          dreams: profileForm.dreams.filter(d => d.trim() !== ''),
          lifeProject: profileForm.lifeProject.filter(p => p.trim() !== '')
        },
        familyPassword: profileForm.familyPassword,
        familyAccessStatus: profileForm.familyAccessStatus,
        photoUrl: profileForm.photoUrl?.trim() ? profileForm.photoUrl : null,
        attentionBorderColor: profileForm.attentionBorderColor || 'none',
        updatedAt: new Date().toISOString(),
      }));
      await safeSetDoc(
        doc(db, 'students', currentStudent.id),
        payload,
        undefined,
        `Ficha cadastral (${currentStudent.name})`
      );
      setIsEditingProfile(false);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `students/${currentStudent.id}`);
    }
  };

  const updateStudentContactEmails = async (updates: { parentEmails?: string[]; studentEmail?: string }) => {
    const nextPayload: Record<string, any> = {
      updatedAt: new Date().toISOString()
    };
    if (updates.parentEmails !== undefined) {
      nextPayload.parentEmails = extractValidEmails(updates.parentEmails);
    }
    if (updates.studentEmail !== undefined) {
      const cleanStudentEmail = updates.studentEmail.trim().toLowerCase();
      nextPayload.studentEmail = cleanStudentEmail || null;
      nextPayload.email = cleanStudentEmail || null;
    }
    await safeSetDoc(
      doc(db, 'students', currentStudent.id),
      JSON.parse(JSON.stringify(nextPayload)),
      { merge: true },
      `E-mails de contato (${currentStudent.name})`
    );
  };

  const deleteStudent = async () => {
    try {
      await safeDeleteDoc(doc(db, 'students', student.id), `Exclusão (${student.name})`);
      onBack();
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, `students/${student.id}`);
    }
  };

  const handlePrint = () => {
    // Open a new tab with the print view
    const printUrl = `${window.location.origin}${window.location.pathname}?print=true&id=${currentStudent.id}`;
    window.open(printUrl, '_blank');
  };


  const saveEvolution = async (data: Partial<TutoringEvolution>) => {
    try {
      const payload = JSON.parse(JSON.stringify({
        ...evolution,
        ...data,
        updatedAt: new Date().toISOString(),
      }));
      await safeSetDoc(
        doc(db, `students/${student.id}/evolution/current`),
        payload,
        { merge: true },
        `Evolução (${student.name})`
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `students/${student.id}/evolution/current`);
    }
  };

  // Auto-sync schoolOccurrences with the 3 most recent agreements from Caminho da Tutoria
  React.useEffect(() => {
    if (!evolutionDoc?.exists() || agreementsLoading || evolutionLoading) return;

    const latestThree = [...agreements]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 3);

    const formattedOccurrences = latestThree.map(item => {
      const dateStr = item.date ? format(new Date(item.date), "dd/MM/yyyy") : '';
      const typeMap = {
        registro: '📘 Registro',
        ocorrencia: '🛡️ Reg. Tutoria',
        fazer: '✅ Fazer',
        'nao-fazer': '❌ Não Fazer'
      };
      const typeLabel = typeMap[item.type] || 'Tutoria';
      const truncatedContent = item.content.length > 85 ? item.content.slice(0, 85) + '...' : item.content;
      return `[${dateStr}] ${typeLabel}: ${truncatedContent}`;
    });

    while (formattedOccurrences.length < 3) {
      formattedOccurrences.push('');
    }

    const currentOccurrences = evolution?.schoolOccurrences || ['', '', ''];
    const currentOccurrencesArray = Array.isArray(currentOccurrences) ? currentOccurrences : [currentOccurrences];
    const paddedCurrent = [...currentOccurrencesArray, '', '', ''].slice(0, 3);

    const hasChanged = JSON.stringify(formattedOccurrences) !== JSON.stringify(paddedCurrent);
    if (hasChanged) {
      saveEvolution({ schoolOccurrences: formattedOccurrences });
    }
  }, [agreements, evolution, agreementsLoading, evolutionLoading, evolutionDoc]);

  const saveAcademic = async (data: Partial<AcademicTracking>) => {
    try {
      const payload = JSON.parse(JSON.stringify({
        ...academic,
        ...data,
        updatedAt: new Date().toISOString(),
      }));
      await safeSetDoc(
        doc(db, `students/${student.id}/academic/current`),
        payload,
        { merge: true },
        `Acadêmico (${student.name})`
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `students/${student.id}/academic/current`);
    }
  };

  const handleSaveWeeklyAttendance = async (record: WeeklyAttendanceRecord, newAttendancePct: number) => {
    const currentRecords = academic?.weeklyRecords || {};
    const updatedRecords = {
      ...currentRecords,
      [record.weekKey]: record
    };

    const payload: Partial<AcademicTracking> = {
      attendance: newAttendancePct,
      weeklyRecords: updatedRecords,
      lastWeeklyCheckIn: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await saveAcademic(payload);

    // Also update student document with latest attendance metrics for instant list view filtering and badges
    try {
      await safeSetDoc(
        doc(db, 'students', currentStudent.id),
        {
          attendancePct: newAttendancePct,
          weeklyAttended: record.attendedDaysCount,
          weeklySchoolDays: record.schoolDaysCount,
          isWeeklyCritical: record.attendedDaysCount < 3,
          isOverallCritical: newAttendancePct < 80,
          updatedAt: new Date().toISOString()
        },
        { merge: true },
        `Frequência (${currentStudent.name})`
      );
    } catch (e) {
      console.warn("Could not sync attendance to student doc:", e);
    }
  };

  const addAgreement = async (log: Omit<AgreementLog, 'id'>) => {
    try {
      // Defensive cleaning to avoid "Unsupported field value: undefined" in Firestore
      const cleanLog = JSON.parse(JSON.stringify(log));
      const generatedId = (typeof crypto !== 'undefined' && crypto.randomUUID) 
        ? crypto.randomUUID() 
        : (Date.now().toString(36) + '-' + Math.random().toString(36).substr(2, 9));
      
      const newLog: AgreementLog = { 
        ...cleanLog, 
        id: cleanLog.id || generatedId,
        studentId: student.id,
        createdAt: cleanLog.createdAt || new Date().toISOString()
      };
      
      const payload = JSON.parse(JSON.stringify({
        list: [newLog, ...agreements]
      }));

      await safeSetDoc(
        doc(db, `students/${student.id}/agreements/history`),
        payload,
        undefined,
        `Novo combinado (${student.name})`
      );

      // Link to evolution based on type
      const updates: Partial<TutoringEvolution> = {};
      
      if (newLog.type === 'fazer') {
        const deadlineFormatted = newLog.deadline ? safeFormatDate(newLog.deadline + 'T12:00:00', "dd/MM/yyyy") : '';
        const whenText = deadlineFormatted ? ` (Prazo: ${deadlineFormatted})` : '';
        const textToAdd = `${newLog.content}${whenText}`;

        const existingClean = (evolution?.agreementsToDo || []).filter(item => item && typeof item === 'string' && item.trim() !== '');
        const filtered = existingClean.filter(item => item !== textToAdd);
        updates.agreementsToDo = [textToAdd, ...filtered].slice(0, 3);
      } else if (newLog.type === 'nao-fazer') {
        const existingClean = (evolution?.agreementsNotToDo || []).filter(item => item && typeof item === 'string' && item.trim() !== '');
        const filtered = existingClean.filter(item => item !== newLog.content);
        updates.agreementsNotToDo = [newLog.content, ...filtered].slice(0, 3);
      } else if (newLog.type === 'ocorrencia') {
        if (newLog.linkedToDo) {
          const deadlineFormatted = newLog.deadline ? safeFormatDate(newLog.deadline + 'T12:00:00', "dd/MM/yyyy") : '';
          const whenText = deadlineFormatted ? ` (Prazo: ${deadlineFormatted})` : '';
          const textToAdd = `${newLog.linkedToDo}${whenText}`;

          const existingClean = (evolution?.agreementsToDo || []).filter(item => item && typeof item === 'string' && item.trim() !== '');
          const filtered = existingClean.filter(item => item !== textToAdd);
          updates.agreementsToDo = [textToAdd, ...filtered].slice(0, 3);
        }
        if (newLog.linkedNotToDo) {
          const existingClean = (evolution?.agreementsNotToDo || []).filter(item => item && typeof item === 'string' && item.trim() !== '');
          const filtered = existingClean.filter(item => item !== newLog.linkedNotToDo);
          updates.agreementsNotToDo = [newLog.linkedNotToDo, ...filtered].slice(0, 3);
        }
      }

      if (Object.keys(updates).length > 0) {
        await saveEvolution(updates);
      }
      return newLog;
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `students/${student.id}/agreements/history`);
      throw e;
    }
  };

  const deleteAgreement = async (id: string) => {
    try {
      const payload = JSON.parse(JSON.stringify({
        list: agreements.filter(a => a.id !== id)
      }));
      await safeSetDoc(
        doc(db, `students/${student.id}/agreements/history`),
        payload,
        undefined,
        `Exclusão de combinado (${student.name})`
      );
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `students/${student.id}/agreements/history`);
    }
  };

  const updateAgreement = async (id: string, updates: Partial<AgreementLog>) => {
    try {
      const baseList = optimisticAgreements ?? rawAgreements;
      const updatedList = baseList.map(a => a.id === id ? { ...a, ...updates } : a);
      setOptimisticAgreements(updatedList);
      const payload = JSON.parse(JSON.stringify({
        list: updatedList
      }));
      await safeSetDoc(
        doc(db, `students/${student.id}/agreements/history`),
        payload,
        undefined,
        `Edição de combinado (${student.name})`
      );
    } catch (e) {
      setOptimisticAgreements(null);
      handleFirestoreError(e, OperationType.WRITE, `students/${student.id}/agreements/history`);
    }
  };

  if (!studentLoading && !isGlobalCoordinator && !isDirectlyAuthorized) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 text-center">
        <div className="max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
            <Lock size={22} />
          </div>
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">Acesso Restrito</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            As informações deste tutorado são restritas ao tutor responsável e à equipe gestora autorizada.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-2 inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
          >
            Voltar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950 print:bg-white print:block print:h-auto print:overflow-visible" id="student-detail-root">
      {/* Global Coordinator Read-Only Banner */}
      {isReadOnly && isGlobalCoordinator && (
        <div className="bg-blue-50 dark:bg-blue-950/50 border-b border-blue-200 dark:border-blue-900 px-6 py-2.5 flex items-center justify-between gap-3 text-blue-950 dark:text-blue-200 print:hidden shrink-0">
          <div className="flex items-center gap-2.5 text-xs">
            <Eye size={15} className="text-blue-700 dark:text-blue-400 shrink-0" />
            <span className="font-semibold">
              Visualização da Equipe Gestora (Somente Leitura) — Consulta global habilitada sem permissão de edição nesta ficha.
            </span>
          </div>
        </div>
      )}

      {/* Archive Status Banner */}
      {(currentStudent.isArchived || currentStudent.isActive === false) && (
        <div className="bg-amber-500/10 dark:bg-amber-950/40 border-b border-amber-300 dark:border-amber-800 px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-amber-950 dark:text-amber-200 print:hidden">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-500 text-white rounded-xl shadow-xs">
              <Archive size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-300">
                  Aluno em Histórico Arquivado • Ano Letivo {currentStudent.academicYear || new Date(currentStudent.updatedAt || Date.now()).getFullYear()}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-200 dark:bg-amber-900/80 text-amber-900 dark:text-amber-200 text-[9px] font-black uppercase">
                  Arquivado
                </span>
              </div>
              <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300/90 mt-0.5">
                {currentStudent.archivedAt ? `Data de arquivamento: ${format(new Date(currentStudent.archivedAt), "dd/MM/yyyy")}` : 'Registro preservado para consulta e histórico escolar.'}
                {currentStudent.archivedReason ? ` — Motivo: ${currentStudent.archivedReason}` : ''}
              </p>
            </div>
          </div>
          {hasFullAccess && (
            <button
              onClick={() => handleToggleArchive(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase shadow-xs transition-all active:scale-95"
            >
              <ArchiveRestore size={14} />
              <span>Desarquivar Aluno</span>
            </button>
          )}
        </div>
      )}

      {/* Header Detail */}
      <header
        className={cn(
          "bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex justify-between print:hidden shrink-0",
          isMobileLayout ? "flex-col items-start gap-3 p-3.5" : "flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-4 p-3.5 sm:p-6"
        )}
        id="student-detail-header"
      >
        <div className="flex items-center space-x-3 sm:space-x-4 w-full sm:w-auto">
          <button
            onClick={onBack}
            className={cn(
              "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors font-bold flex items-center justify-center shrink-0 cursor-pointer",
              isMobileLayout ? "min-h-[44px] min-w-[44px] -ml-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" : "md:hidden p-2 -ml-1"
            )}
            title="Voltar à lista"
          >
            <ArrowLeft size={20} />
          </button>
          {/* Avatar Interativo com Halo de Atenção e Botão de Câmera (Estilo Imagem 2) */}
          <div className="shrink-0">
            <StudentPhotoManager
              photoUrl={isEditingProfile ? profileForm.photoUrl : currentStudent.photoUrl}
              attentionBorderColor={((isEditingProfile ? profileForm.attentionBorderColor : currentStudent.attentionBorderColor) || 'none') as AttentionBorderColor}
              studentName={isEditingProfile ? profileForm.name : currentStudent.name}
              isReadOnly={!hasFullAccess}
              size={isMobileLayout ? 'sm' : 'md'}
              showAttentionBadge={false}
              onChangePhoto={async (newPhotoUrl) => {
                if (isEditingProfile) {
                  setProfileForm((prev) => ({ ...prev, photoUrl: newPhotoUrl }));
                } else if (hasFullAccess) {
                  try {
                    await safeSetDoc(
                      doc(db, 'students', currentStudent.id),
                      { photoUrl: newPhotoUrl || null, updatedAt: new Date().toISOString() },
                      { merge: true },
                      `Foto (${currentStudent.name})`
                    );
                  } catch (e) {
                    handleFirestoreError(e, OperationType.WRITE, `students/${currentStudent.id}`);
                  }
                }
              }}
              onChangeBorderColor={async (newColor) => {
                if (isEditingProfile) {
                  setProfileForm((prev) => ({ ...prev, attentionBorderColor: newColor }));
                } else if (hasFullAccess) {
                  try {
                    await safeSetDoc(
                      doc(db, 'students', currentStudent.id),
                      { attentionBorderColor: newColor, updatedAt: new Date().toISOString() },
                      { merge: true },
                      `Borda de Atenção (${currentStudent.name})`
                    );
                  } catch (e) {
                    handleFirestoreError(e, OperationType.WRITE, `students/${currentStudent.id}`);
                  }
                }
              }}
            />
          </div>
          <div className="flex-1 min-w-0">
            {isEditingProfile ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <input 
                    value={profileForm.name} 
                    onChange={e => setProfileForm({...profileForm, name: e.target.value})}
                    className={cn(
                      "font-bold text-slate-800 dark:text-slate-100 leading-tight bg-white dark:bg-slate-800 border rounded-xl px-3 outline-none flex-1 min-w-[160px] max-w-md focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 transition-all",
                      isMobileLayout ? "min-h-[44px] text-base py-2" : "text-lg sm:text-2xl py-1",
                      profileErrors.name ? "border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40" : "border-blue-200 dark:border-slate-700 focus:border-blue-500"
                    )}
                    placeholder="Nome do Aluno"
                  />
                  <input 
                    value={profileForm.class} 
                    onChange={e => setProfileForm({...profileForm, class: e.target.value})}
                    className={cn(
                      "font-bold text-slate-500 dark:text-slate-200 leading-tight bg-white dark:bg-slate-800 border rounded-xl px-3 outline-none focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 transition-all",
                      isMobileLayout ? "min-h-[44px] text-base w-28 py-2" : "text-xs sm:text-sm w-24 sm:w-28 py-1",
                      profileErrors.class ? "border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40" : "border-blue-200 dark:border-slate-700 focus:border-blue-500"
                    )}
                    placeholder="Turma"
                  />
                  <div className={cn(
                    "flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5",
                    isMobileLayout ? "min-h-[44px]" : "py-1"
                  )}>
                    <span className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500">Ano:</span>
                    <select
                      value={profileForm.academicYear}
                      onChange={e => setProfileForm({...profileForm, academicYear: parseInt(e.target.value, 10)})}
                      className="bg-transparent text-sm sm:text-xs font-black text-blue-700 dark:text-blue-400 outline-none cursor-pointer"
                    >
                      {[2028, 2027, 2026, 2025, 2024, 2023].map(y => (
                        <option key={y} value={y} className="dark:bg-slate-900 dark:text-slate-100">{y}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg sm:text-2xl font-bold text-slate-800 dark:text-slate-100 leading-tight truncate">{currentStudent.name}</h2>
                  {(currentStudent.isArchived || currentStudent.isActive === false) && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[9px] sm:text-[10px] font-black uppercase flex items-center gap-1 border border-amber-200 dark:border-amber-800">
                      <Archive size={10} /> Arquivado
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5 sm:mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium">
                   <p>Turma: {currentStudent.class}</p>
                   <span className="w-1 h-1 rounded-full bg-slate-300 dark:bg-slate-600" />
                   <p className="hidden sm:inline">Tutor: {currentStudent.tutorName}</p>
                   <span className="hidden sm:inline w-1 h-1 rounded-full bg-slate-300 dark:bg-slate-600" />
                   <p className="flex items-center gap-1 text-[11px] sm:text-sm">
                     <Calendar size={12} className="text-blue-600 dark:text-blue-400" />
                     Ano: <strong className="text-slate-700 dark:text-slate-200 font-bold">{currentStudent.academicYear || new Date(currentStudent.updatedAt || Date.now()).getFullYear()}</strong>
                   </p>
                   {isReadOnly && (
                     <div className="flex items-center gap-1 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider">
                       <Lock size={9} /> Leitura
                     </div>
                   )}
                   {isBirthdayToday() && (
                     <div className="flex items-center gap-1.5 bg-pink-100 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 px-2 py-0.5 rounded-full text-[9px] font-black animate-pulse">
                       🎂 Aniversário Hoje!
                     </div>
                   )}
                </div>
              </>
            )}
          </div>
        </div>

        <div className={cn(
          "flex items-center gap-1.5 sm:gap-2.5 shrink-0",
          isMobileLayout ? "w-full overflow-x-auto no-scrollbar pb-0.5" : "w-full sm:w-auto overflow-x-auto no-scrollbar"
        )}>
          {isEditingProfile ? (
            <>
              <button 
                onClick={saveProfile}
                className={cn(
                  "flex-1 sm:flex-none flex items-center justify-center gap-1.5 rounded-xl bg-green-600 px-4 text-xs font-black text-white transition-all hover:bg-green-700 active:scale-95 shadow-sm cursor-pointer",
                  isMobileLayout ? "min-h-[44px]" : "py-2"
                )}
              >
                <Check size={15} /> SALVAR
              </button>
              <button 
                onClick={() => setIsEditingProfile(false)}
                className={cn(
                  "flex-1 sm:flex-none flex items-center justify-center gap-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 px-4 text-xs font-black text-slate-700 dark:text-slate-200 transition-all hover:bg-slate-300 dark:hover:bg-slate-700 active:scale-95 cursor-pointer",
                  isMobileLayout ? "min-h-[44px]" : "py-2"
                )}
              >
                <X size={15} /> CANCELAR
              </button>
            </>
          ) : (
            <>
              {hasFullAccess && (
                <>
                  <button
                    onClick={() => {
                      if (currentStudent.isArchived || currentStudent.isActive === false) {
                        handleToggleArchive(false);
                      } else {
                        setShowArchiveModal(true);
                      }
                    }}
                    className={cn(
                      "rounded-xl transition-all active:scale-95 border flex items-center gap-1 text-xs font-bold shrink-0 cursor-pointer",
                      isMobileLayout ? "min-h-[42px] px-3" : "p-2 sm:p-2.5",
                      currentStudent.isArchived || currentStudent.isActive === false
                        ? "bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-200 dark:hover:bg-amber-900/60"
                        : "bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-300 border-slate-200 dark:border-slate-700 hover:border-amber-200 dark:hover:border-amber-800"
                    )}
                    title={currentStudent.isArchived || currentStudent.isActive === false ? "Desarquivar Aluno" : "Arquivar Aluno no Histórico"}
                  >
                    {currentStudent.isArchived || currentStudent.isActive === false ? (
                      <>
                        <ArchiveRestore size={15} />
                        <span className="text-[11px]">Desarquivar</span>
                      </>
                    ) : (
                      <>
                        <Archive size={15} />
                        <span className={cn("text-[11px]", isMobileLayout ? "hidden" : "hidden sm:inline")}>Arquivar</span>
                      </>
                    )}
                  </button>
                  <button 
                    onClick={() => {
                      resetProfileForm();
                      setIsEditingProfile(true);
                    }}
                    className={cn(
                      "bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 border border-slate-200 dark:border-slate-700 hover:border-blue-200 dark:hover:border-blue-800 rounded-xl transition-all active:scale-95 shrink-0 flex items-center gap-1.5 cursor-pointer font-bold",
                      isMobileLayout ? "min-h-[42px] px-3" : "p-2 sm:p-2.5"
                    )}
                    title="Editar Aluno"
                  >
                    <Edit2 size={15} />
                    <span className={cn("text-[11px]", isMobileLayout ? "inline" : "hidden sm:inline")}>Editar</span>
                  </button>
                  <button 
                    onClick={() => setShowDeleteConfirm(true)}
                    className={cn(
                      "text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl transition-all active:scale-95 border border-transparent hover:border-red-100 dark:hover:border-red-900 shrink-0 cursor-pointer",
                      isMobileLayout ? "min-h-[42px] min-w-[42px] flex items-center justify-center bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700" : "p-2 sm:p-2.5"
                    )}
                    title="Excluir Aluno Definitivamente"
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              )}
              <button 
                id="btn-print-student"
                type="button"
                onClick={handlePrint}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all border shadow-xs print:hidden group bg-slate-100 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer",
                  isMobileLayout ? "min-h-[42px] px-3" : "px-2.5 sm:px-3.5 py-1.5 sm:py-2"
                )}
              >
                <Printer size={15} className="transition-transform group-hover:scale-110" />
                <span className={cn("text-xs", isMobileLayout ? "hidden" : "hidden sm:inline")}>Imprimir</span>
              </button>
              {hasFullAccess && (
                <button
                  type="button"
                  onClick={() =>
                    setWhatsAppConfig({
                      open: true,
                      template:
                        attendanceMetrics.isOverallCritical || criticalSubjects.length > 0
                          ? 'alerta'
                          : 'resumo'
                    })
                  }
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-xs font-bold text-emerald-700 dark:text-emerald-300 transition-all hover:bg-emerald-100 dark:hover:bg-emerald-900/60 active:scale-95 border border-emerald-200/70 dark:border-emerald-800 shadow-xs shrink-0 cursor-pointer",
                    isMobileLayout ? "min-h-[42px] px-3" : "px-2.5 sm:px-3.5 py-1.5 sm:py-2"
                  )}
                  title="Enviar resumo, alerta ou lembrete pelo WhatsApp"
                >
                  <MessageCircle size={15} />
                  <span className="text-[11px]">WhatsApp</span>
                </button>
              )}
              <button 
                onClick={() => setShowShareModal(true)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-xs font-bold text-blue-700 dark:text-blue-300 transition-all hover:bg-blue-100 dark:hover:bg-blue-900/60 active:scale-95 border border-blue-200/50 dark:border-blue-800 shadow-xs shrink-0 cursor-pointer",
                  isMobileLayout ? "min-h-[42px] px-3" : "px-2.5 sm:px-3.5 py-1.5 sm:py-2"
                )}
              >
                <Share2 size={15} />
                <span className="text-[11px]">Portal Familiar</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Modais de Confirmação e Ação */}
      <AnimatePresence>
        {/* Single Student Archive Modal */}
        {showArchiveModal && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/75 p-4 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-md w-full shadow-2xl border border-slate-200 dark:border-slate-800 text-left"
            >
              <div className="w-12 h-12 bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 rounded-2xl flex items-center justify-center mb-4">
                <Archive size={24} />
              </div>
              <h3 className="text-lg font-black text-slate-800 dark:text-slate-100 mb-1">Arquivar Estudante no Histórico?</h3>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-4 leading-relaxed">
                Ao arquivar <strong className="text-slate-800 dark:text-slate-100">{currentStudent.name}</strong>, a ficha continuará 100% preservada para consultas e relatórios passados, mas não poluirá a lista ativa do dia a dia.
              </p>

              <div className="space-y-3 mb-6">
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-wider block mb-1">
                    Motivo do Arquivamento
                  </label>
                  <select
                    value={archiveReasonInput}
                    onChange={(e) => setArchiveReasonInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-amber-200 dark:focus:ring-amber-900/50"
                  >
                    <option value="Virada de Ano Letivo">Virada de Ano Letivo</option>
                    <option value="Conclusão do Ensino Médio/Fundamental">Conclusão do Ciclo / Formatura</option>
                    <option value="Transferência Escolar">Transferência Escolar</option>
                    <option value="Troca de Tutor">Troca de Tutor</option>
                    <option value="Outro">Outro Motivo</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-3">
                <button 
                  onClick={() => setShowArchiveModal(false)}
                  className="flex-1 py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-black transition-all"
                >
                  CANCELAR
                </button>
                <button 
                  onClick={() => handleToggleArchive(true, archiveReasonInput)}
                  className="flex-1 py-2.5 px-4 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shadow-lg shadow-amber-200 dark:shadow-none transition-all flex items-center justify-center gap-1.5"
                >
                  <Archive size={14} /> CONFIRMAR
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {showDeleteConfirm && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/75 p-4 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-slate-900 rounded-2xl p-8 max-w-sm w-full shadow-2xl border border-slate-200 dark:border-slate-800 text-center"
            >
              <div className="w-16 h-16 bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={32} />
              </div>
              <h3 className="text-xl font-black text-slate-800 dark:text-slate-100 mb-2">Excluir Aluno?</h3>
              <p className="text-sm font-bold text-slate-500 dark:text-slate-400 mb-6">
                Esta ação é <span className="text-red-600 dark:text-red-400 underline">irrevogável</span>. Todos os registros de tutoria e acadêmicos de <span className="text-slate-800 dark:text-slate-100 font-bold">{currentStudent.name}</span> serão perdidos para sempre.
              </p>
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowDeleteConfirm(false)}
                  className="flex-1 py-3 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-black transition-all"
                >
                  CANCELAR
                </button>
                <button 
                  onClick={deleteStudent}
                  className="flex-1 py-3 px-4 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black shadow-lg shadow-red-100 dark:shadow-none transition-all flex items-center justify-center gap-2"
                >
                  <Trash2 size={14} /> EXCLUIR AGORA
                </button>
              </div>
            </motion.div>
          </div>
        )}
        
        {showShareModal && (
          <ShareModal 
            studentId={currentStudent.id} 
            studentName={currentStudent.name} 
            tutorName={currentStudent.tutorName}
            parentEmails={currentStudent.parentEmails}
            onSendWhatsApp={() => {
              setShowShareModal(false);
              setWhatsAppConfig({ open: true, template: 'portal' });
            }}
            onClose={() => setShowShareModal(false)} 
          />
        )}

        {showWeeklyAttendanceModal && (
          <UnifiedAttendanceModal 
            isOpen={showWeeklyAttendanceModal}
            students={allStudentsList}
            initialStudentId={currentStudent.id}
            onClose={() => setShowWeeklyAttendanceModal(false)}
            isReadOnly={isReadOnly}
          />
        )}

        {whatsAppConfig.open && (
          <WhatsAppMessageModal
            isOpen={whatsAppConfig.open}
            onClose={() => setWhatsAppConfig((prev) => ({ ...prev, open: false }))}
            student={currentStudent}
            nextSchedule={nextSchedule}
            attendancePct={academic?.attendance}
            criticalSubjects={criticalSubjects}
            agreements={agreements}
            defaultTemplate={whatsAppConfig.template}
          />
        )}

        {showGradesCsvModal && (
          <BatchCsvImportModal
            isOpen={showGradesCsvModal}
            onClose={() => setShowGradesCsvModal(false)}
            existingStudents={allStudentsList.length > 0 ? allStudentsList : [currentStudent]}
            initialMode="grades"
          />
        )}
      </AnimatePresence>

      {/* Tabs Navigation */}
      <nav className="bg-white dark:bg-slate-900 px-3 sm:px-6 border-b border-slate-200 dark:border-slate-800 flex space-x-1 overflow-x-auto print:hidden no-scrollbar shrink-0">
        {(['perfil', 'tutoria', 'academico', 'seguranca'] as TabType[]).filter(t => t !== 'seguranca' || hasFullAccess).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={cn(
              "relative px-3.5 sm:px-4 text-[11px] sm:text-xs font-black uppercase tracking-wider sm:tracking-widest transition-all whitespace-nowrap outline-none cursor-pointer",
              isMobileLayout ? "min-h-[46px] py-3" : "py-3 sm:py-4",
              activeTab === tab 
                ? "text-blue-600 dark:text-blue-400" 
                : "text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60"
            )}
          >
            {tab === 'perfil' ? 'Dados Pessoais' : tab === 'tutoria' ? 'Evolução da Tutoria' : tab === 'academico' ? 'Acadêmico' : 'Segurança'}
            {activeTab === tab && (
              <motion.div 
                layoutId="activeTabIndicator"
                className="absolute bottom-0 left-0 right-0 h-1 bg-blue-600 dark:bg-blue-400 rounded-t-full"
                initial={false}
              />
            )}
          </button>
        ))}
      </nav>

      {/* Content Viewport */}
      <section className={cn(
        "flex-1 print:hidden overflow-y-auto scroll-smooth overscroll-contain space-y-5 sm:space-y-6",
        isMobileLayout ? "p-3.5 pb-28" : "p-6 md:p-8 pb-20"
      )}>
        {/* Banner de Aniversário */}
        <AnimatePresence>
          {isBirthdayToday() && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="bg-gradient-to-r from-pink-500 via-purple-500 to-indigo-500 p-0.5 rounded-2xl relative z-10 print:hidden overflow-hidden shadow-md"
            >
              <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-4 sm:p-6 rounded-[14px] flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 text-center sm:text-left">
                  <motion.div 
                    animate={{ 
                      rotate: [0, -10, 10, -10, 10, 0],
                      scale: [1, 1.15, 1.05, 1.15, 1]
                    }}
                    transition={{ 
                      duration: 2, 
                      repeat: Infinity,
                      repeatType: "loop"
                    }}
                    className="text-4xl sm:text-5xl shrink-0"
                  >
                    🎉
                  </motion.div>
                  <div>
                    <h3 className="text-base sm:text-xl font-black text-slate-800 dark:text-slate-100 tracking-tight">HOJE É O ANIVERSÁRIO DE {currentStudent.name.toUpperCase()}! 🎂</h3>
                    <p className="text-xs sm:text-sm font-bold text-slate-500 dark:text-slate-400 mt-0.5 max-w-lg">Que este ciclo seja repleto de protagonismo e grandes aprendizados!</p>
                  </div>
                </div>
                <button
                  onClick={sendBirthdayReminder}
                  className="w-full sm:w-auto bg-pink-600 hover:bg-pink-700 text-white px-6 py-2.5 rounded-xl text-xs font-black shadow-lg shadow-pink-200 dark:shadow-none transition-all active:scale-95 flex items-center justify-center gap-2 group"
                >
                  <Mail size={16} className="group-hover:translate-x-1 group-hover:-translate-y-1 transition-transform" /> 
                  ENVIAR LEMBRETE AO TUTOR
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Alerta de Próxima Consulta (Pop-up/Banner na Ficha) */}
        <AnimatePresence>
          {nextSchedule && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="print:hidden overflow-hidden"
            >
              <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-4 sm:p-5 rounded-2xl text-white shadow-md shadow-blue-100 dark:shadow-none flex flex-col md:flex-row md:items-center justify-between gap-4 border border-blue-500 dark:border-blue-700">
                <div className="flex items-start gap-3.5">
                  <div className="bg-white/15 p-2.5 rounded-xl border border-white/15 text-white shrink-0 mt-0.5">
                    <Calendar size={20} className="text-amber-300" />
                  </div>
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-[0.2em] text-blue-200">Próximo Atendimento de Tutoria</p>
                    <h4 className="text-sm sm:text-base font-black tracking-tight mt-0.5">Compromisso Agendado</h4>
                    <p className="text-[11px] sm:text-xs text-blue-100/90 mt-0.5 font-semibold leading-relaxed">
                      Aviso: O próximo atendimento de tutoria individual para este tutorado está confirmado para a data e horário abaixo:
                    </p>
                    
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 mt-2.5 text-[10px] font-black uppercase">
                      <span className="bg-white/10 px-2.5 py-1 rounded-xl border border-white/10 flex items-center gap-1.5">
                        <Calendar size={11} className="text-amber-300" />
                        {safeFormatDate(nextSchedule.date, "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}
                      </span>
                      <span className="bg-white/10 px-2.5 py-1 rounded-xl border border-white/10 flex items-center gap-1.5">
                        <Clock size={11} className="text-amber-300" />
                        {nextSchedule.startTime}h - {nextSchedule.endTime}h
                      </span>
                      <span className="bg-amber-400 text-slate-900 px-2 py-0.5 rounded-lg text-[9px]">
                        {nextSchedule.type}
                      </span>
                    </div>

                    {nextSchedule.agenda && (
                      <div className="mt-2.5 bg-white/5 border border-white/10 p-2.5 rounded-xl text-xs text-blue-100 max-w-2xl">
                        <p className="text-[9px] font-black uppercase tracking-wider text-blue-200 mb-0.5">Pauta / Objetivo do Atendimento</p>
                        <p className="font-medium italic leading-relaxed text-[11px]">"{nextSchedule.agenda}"</p>
                      </div>
                    )}

                    {latestFamilyAck && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-emerald-100 font-semibold">
                        <CheckCircle2 size={14} className="text-emerald-300 shrink-0" />
                        <span className="tabular-nums">
                          Família confirmou ciência em {safeFormatDate(latestFamilyAck.timestamp, "dd/MM 'às' HH:mm", { locale: ptBR })}
                        </span>
                        {latestFamilyAck.ackMessage && (
                          <span className="text-blue-100/90 italic">
                            — "{latestFamilyAck.ackMessage}"
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {hasFullAccess && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setWhatsAppConfig({ open: true, template: 'lembrete' })}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <MessageCircle size={14} />
                      <span>Lembrete WhatsApp</span>
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Ciência da Família quando não há próximo atendimento agendado */}
        {!nextSchedule && latestFamilyAck && (
          <div className="print:hidden flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-bold tabular-nums">
                Família confirmou ciência do acompanhamento em {safeFormatDate(latestFamilyAck.timestamp, "dd/MM 'às' HH:mm", { locale: ptBR })}
              </span>
              {latestFamilyAck.ackMessage && (
                <span className="text-emerald-800 dark:text-emerald-300 italic">
                  — "{latestFamilyAck.ackMessage}"
                </span>
              )}
            </div>
          </div>
        )}

        {/* Alerta de Infrequência Escolar (Semanal < 3 dias e/ou Geral < 80%) */}
        <AnimatePresence>
          {(attendanceMetrics.isWeeklyCritical || attendanceMetrics.isOverallCritical) && (
            <motion.div 
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="print:hidden overflow-hidden"
            >
              <div className={cn(
                "p-4 sm:p-5 rounded-2xl shadow-sm border flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all",
                attendanceMetrics.isOverallCritical
                  ? "bg-rose-50/90 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-950 dark:text-rose-200"
                  : "bg-amber-50/90 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200"
              )}>
                <div className="flex items-start gap-3.5">
                  <div className={cn(
                    "p-2.5 rounded-xl shrink-0 mt-0.5",
                    attendanceMetrics.isOverallCritical ? "bg-rose-600 text-white shadow-sm" : "bg-amber-500 text-white shadow-sm"
                  )}>
                    <AlertTriangle size={22} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn(
                        "text-[9px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border",
                        attendanceMetrics.isOverallCritical
                          ? "bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800"
                          : "bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800"
                      )}>
                        {attendanceMetrics.isOverallCritical ? 'Frequência Geral Abaixo de 80%' : 'Alerta de Infrequência Semanal'}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        • Calendário SP (Seg-Sex)
                      </span>
                    </div>

                    <h4 className="text-sm sm:text-base font-black tracking-tight mt-1 text-slate-900 dark:text-slate-100">
                      Atenção: Indicador de Frequência Crítica
                    </h4>

                    <p className="text-xs mt-1 text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                      {attendanceMetrics.isWeeklyCritical && (
                        <span>
                          O estudante foi visto apenas <strong>{attendanceMetrics.currentWeekAttendedDays} de {attendanceMetrics.currentWeekSchoolDays} dias letivos</strong> nesta semana (&lt; 3 dias).{' '}
                        </span>
                      )}
                      {attendanceMetrics.isOverallCritical && (
                        <span>
                          Frequência acumulada em <strong>{attendanceMetrics.cumulativePercentage}%</strong> (abaixo do limiar institucional de 80%).
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowWeeklyAttendanceModal(true)}
                    className={cn(
                      "w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer",
                      attendanceMetrics.isOverallCritical
                        ? "bg-rose-600 hover:bg-rose-700 text-white shadow-rose-200 dark:shadow-none"
                        : "bg-amber-600 hover:bg-amber-700 text-white shadow-amber-200 dark:shadow-none"
                    )}
                  >
                    <Calendar size={14} />
                    <span>Verificar / Registrar Presença</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
            className={cn(
              "grid gap-5",
              isMobileLayout ? "grid-cols-1" : "grid-cols-1 md:grid-cols-12 md:gap-8"
            )}
          >
            {activeTab === 'perfil' && (
              <>
                <div className={cn("space-y-6", !isMobileLayout && "md:col-span-4")}>
                  <PerfilBasic 
                    student={currentStudent} 
                    isEditing={isEditingProfile} 
                    form={profileForm} 
                    onChange={setProfileForm} 
                  />
                  <AttendanceMetricCard schedules={schedules} />
                </div>
                <div className={cn("space-y-6", !isMobileLayout && "md:col-span-8")}>
                  <VisaoFuturoSection 
                    student={currentStudent} 
                    isEditing={isEditingProfile}
                    form={profileForm}
                    onChange={setProfileForm}
                  />
                </div>
              </>
            )}
            {activeTab === 'tutoria' && (
              <div className={cn("space-y-6 sm:space-y-8", !isMobileLayout && "md:col-span-12")}>
                <AgreementsTracking 
                  agreements={agreements} 
                  student={currentStudent}
                  nextSchedule={nextSchedule}
                  onAdd={addAgreement} 
                  onDelete={deleteAgreement}
                  onUpdateAgreement={updateAgreement}
                  onUpdateStudentEmails={updateStudentContactEmails}
                  loading={agreementsLoading} 
                  isReadOnly={isReadOnly}
                />
                
                <TutoringTimeline agreements={agreements} achievements={academic?.achievements} />

                <EvolutionSection 
                  evolution={evolution || { updatedAt: '' }} 
                  agreements={agreements}
                  onUpdate={saveEvolution} 
                  loading={evolutionLoading}
                  isReadOnly={isReadOnly}
                />
              </div>
            )}
            {activeTab === 'academico' && (
              <div className={cn(!isMobileLayout && "md:col-span-12")}>
                <AcademicSection 
                  academic={academic || { updatedAt: '' }} 
                  onUpdate={saveAcademic} 
                  loading={academicLoading}
                  isReadOnly={isReadOnly}
                  onOpenWeeklyModal={() => setShowWeeklyAttendanceModal(true)}
                  onOpenGradesCsvModal={() => setShowGradesCsvModal(true)}
                />
              </div>
            )}
            {activeTab === 'seguranca' && hasFullAccess && (
              <div className={cn(!isMobileLayout && "md:col-span-12")}>
                <SecuritySection 
                  student={currentStudent}
                  accessLogs={accessLogs}
                  onUpdate={async (data) => {
                    const payload = JSON.parse(JSON.stringify({ ...currentStudent, ...data }));
                    await safeSetDoc(
                      doc(db, 'students', currentStudent.id),
                      payload,
                      { merge: true },
                      `Configurações de acesso (${currentStudent.name})`
                    );
                  }}
                />
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </section>

      {/* Print report is now handled in a separate dedicated view via window.open */}
    </div>
  );
};

const AttendanceMetricCard: React.FC<{ schedules: TutoringSchedule[] }> = ({ schedules }) => {
  const evaluatedSchedules = React.useMemo(() => {
    return schedules.filter(s => s.status === 'Realizado' || s.status === 'Falta Justificada' || s.status === 'Falta Injustificada');
  }, [schedules]);

  const pCount = React.useMemo(() => evaluatedSchedules.filter(s => s.status === 'Realizado').length, [evaluatedSchedules]);
  const aJustified = React.useMemo(() => evaluatedSchedules.filter(s => s.status === 'Falta Justificada').length, [evaluatedSchedules]);
  const aUnjustified = React.useMemo(() => evaluatedSchedules.filter(s => s.status === 'Falta Injustificada').length, [evaluatedSchedules]);
  const aCount = aJustified + aUnjustified;
  const tCount = pCount + aCount;

  const rate = tCount > 0 ? Math.round((pCount / tCount) * 100) : null;

  const unrealizedCount = React.useMemo(() => schedules.filter(s => s.status === 'Não Realizada por Imprevisto').length, [schedules]);

  if (rate === null) {
    return (
      <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <h3 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-3">Frequência e Assiduidade</h3>
        <p className="text-xs text-slate-400 dark:text-slate-500 italic">Sem registros de atendimentos realizados ou faltas.</p>
      </div>
    );
  }

  // Determine status color and text
  const statusLabel = rate >= 90 ? 'Excelente' : rate >= 75 ? 'Atenção' : 'Alto Risco';
  const statusColor = rate >= 90
    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
    : rate >= 75
    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
    : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';

  return (
    <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">Assiduidade nas Tutorias</h3>
        <span className={`text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full border ${statusColor}`}>
          {statusLabel}
        </span>
      </div>

      <div className="flex items-center gap-4">
        {/* Progress Bar Display */}
        <div className="relative flex items-center justify-center shrink-0">
          <svg className="w-16 h-16 transform -rotate-90">
            <circle cx="32" cy="32" r="28" className="stroke-slate-100 dark:stroke-slate-800" strokeWidth="5" fill="transparent" />
            <circle 
              cx="32" 
              cy="32" 
              r="28" 
              className={rate >= 90 ? "stroke-emerald-500" : rate >= 75 ? "stroke-amber-500" : "stroke-rose-500"} 
              strokeWidth="5" 
              fill="transparent" 
              strokeDasharray={2 * Math.PI * 28}
              strokeDashoffset={2 * Math.PI * 28 * (1 - rate / 100)}
              strokeLinecap="round"
            />
          </svg>
          <span className="absolute text-xs font-black text-slate-800 dark:text-slate-100">{rate}%</span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-xs font-black text-slate-700 dark:text-slate-200">Taxa de Presença: {rate}%</p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 font-semibold leading-relaxed">
            Calculado com base em {tCount} agendamentos avaliados neste período.
          </p>
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
        <div className="flex justify-between items-center">
          <span className="text-slate-500 dark:text-slate-400 font-bold">Comparecimento:</span>
          <span className="font-extrabold text-slate-800 dark:text-slate-100">{pCount} sessões ({rate}%)</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="text-slate-500 dark:text-slate-400 font-bold">Faltas Totais:</span>
          <span className={`font-extrabold ${aCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-100'}`}>
            {aCount} faltas
          </span>
        </div>
        {aCount > 0 && (
          <div className="bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 grid grid-cols-2 text-[10px] text-slate-500 dark:text-slate-400 font-bold mt-1">
            <div>Justificadas: <span className="font-extrabold text-slate-700 dark:text-slate-200">{aJustified}</span></div>
            <div>Injustificadas: <span className="font-extrabold text-slate-700 dark:text-slate-200">{aUnjustified}</span></div>
          </div>
        )}
        {unrealizedCount > 0 && (
          <div className="flex justify-between items-center text-[10px] text-slate-400 dark:text-slate-500 font-bold italic pt-1">
            <span>Não realizadas por imprevisto:</span>
            <span>{unrealizedCount}</span>
          </div>
        )}
      </div>
    </div>
  );
};

const PerfilBasic: React.FC<{ 
  student: Student; 
  isEditing: boolean; 
  form: any; 
  onChange: (form: any) => void;
}> = ({ student, isEditing, form, onChange }) => (
  <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
    <div>
      <h3 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-4">Informações de Contato</h3>
      <div className="space-y-4">
        <EditableField 
          label="Nascimento" 
          value={student.birthDate} 
          isEditing={isEditing} 
          formValue={form.birthDate} 
          onUpdate={v => onChange({...form, birthDate: v})} 
        />
        <EditableField 
          label="Celular" 
          value={student.phone} 
          isEditing={isEditing} 
          formValue={form.phone} 
          onUpdate={v => onChange({...form, phone: v})} 
        />
        <EditableField 
          label="Endereço" 
          value={student.address} 
          isEditing={isEditing} 
          formValue={form.address} 
          onUpdate={v => onChange({...form, address: v})} 
        />
        <EditableField 
          label="E-mail do Estudante" 
          value={student.studentEmail || student.email} 
          isEditing={isEditing} 
          formValue={form.studentEmail || form.email} 
          onUpdate={v => onChange({...form, studentEmail: v.trim().toLowerCase(), email: v.trim().toLowerCase()})} 
        />
        <EditableField 
          label="E-mails dos Responsáveis (separe por vírgula)" 
          value={student.parentEmails?.join(', ')} 
          isEditing={isEditing} 
          formValue={form.parentEmailsInput ?? (form.parentEmails?.join(', ') || '')} 
          onUpdate={v => onChange({
            ...form,
            parentEmailsInput: v,
            parentEmails: extractValidEmails(v)
          })} 
        />
        <div className="pt-2 flex flex-col items-center sm:items-start">
          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 mb-2">
            Foto do Estudante e Ponto de Atenção
          </label>
          <StudentPhotoManager
            photoUrl={isEditing ? form.photoUrl : student.photoUrl}
            attentionBorderColor={(isEditing ? form.attentionBorderColor : student.attentionBorderColor) || 'none'}
            studentName={isEditing ? form.name : student.name}
            isReadOnly={!isEditing}
            size="lg"
            showAttentionBadge={true}
            onChangePhoto={url => onChange({ ...form, photoUrl: url })}
            onChangeBorderColor={col => onChange({ ...form, attentionBorderColor: col })}
          />
        </div>
      </div>
    </div>
    <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
      <h3 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-4">Informações da Tutoria</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <EditableField 
          label="Nome do Tutor" 
          value={student.tutorName} 
          isEditing={isEditing} 
          formValue={form.tutorName} 
          onUpdate={v => onChange({...form, tutorName: v})} 
        />
        <EditableField 
          label="Contato do Tutor" 
          value={student.tutorContact} 
          isEditing={isEditing} 
          formValue={form.tutorContact} 
          onUpdate={v => onChange({...form, tutorContact: v})} 
        />
      </div>
    </div>
    <div className="pt-6 border-t border-slate-100 dark:border-slate-800">
      <h3 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-4">Histórico Familiar</h3>
      <div className="space-y-4">
        <EditableField 
          label="Nome do Pai" 
          value={student.family?.fatherName} 
          isEditing={isEditing} 
          formValue={form.family?.fatherName} 
          onUpdate={v => onChange({...form, family: {...form.family, fatherName: v}})} 
        />
        <EditableField 
          label="Telefone do Pai" 
          value={student.family?.fatherPhone} 
          isEditing={isEditing} 
          formValue={form.family?.fatherPhone} 
          onUpdate={v => onChange({...form, family: {...form.family, fatherPhone: v}})} 
        />
        <EditableField 
          label="Nome da Mãe" 
          value={student.family?.motherName} 
          isEditing={isEditing} 
          formValue={form.family?.motherName} 
          onUpdate={v => onChange({...form, family: {...form.family, motherName: v}})} 
        />
        <EditableField 
          label="Telefone da Mãe" 
          value={student.family?.motherPhone} 
          isEditing={isEditing} 
          formValue={form.family?.motherPhone} 
          onUpdate={v => onChange({...form, family: {...form.family, motherPhone: v}})} 
        />
        <div className="pt-4 border-t border-slate-50 dark:border-slate-800">
          {isEditing ? (
             <div>
               <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500 mb-2 block">Contexto Familiar</label>
               <textarea 
                  value={form.family?.history || ''}
                  onChange={e => onChange({...form, family: {...form.family, history: e.target.value}})}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl p-3 text-base sm:text-sm focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 outline-none transition-all"
                  rows={4}
               />
             </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-300 italic leading-relaxed">{student.family?.history || 'Nenhum histórico detalhado registrado.'}</p>
          )}
        </div>
      </div>
    </div>
  </div>
);

const EditableField: React.FC<{ 
  label: string; 
  value?: string; 
  isEditing: boolean; 
  formValue: string; 
  onUpdate: (v: string) => void;
}> = ({ label, value, isEditing, formValue, onUpdate }) => (
  <div>
    <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500 leading-none mb-1.5">{label}</dt>
    {isEditing ? (
      <input 
        type="text"
        value={formValue || ''}
        onChange={e => onUpdate(e.target.value)}
        className="min-h-[44px] text-base sm:text-sm font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 outline-none focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 transition-all w-full"
      />
    ) : (
      <dd className="text-sm font-bold text-slate-800 dark:text-slate-100 break-words">{value || '-'}</dd>
    )}
  </div>
);

const InfoItem: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div>
    <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500 leading-none mb-1.5">{label}</dt>
    <dd className="text-sm font-bold text-slate-800 dark:text-slate-100">{value}</dd>
  </div>
);

const VisaoFuturoSection: React.FC<{ 
  student: Student; 
  isEditing: boolean;
  form: any;
  onChange: (form: any) => void;
}> = ({ student, isEditing, form, onChange }) => {
  const { isMobileLayout } = useDeviceMode();
  const updateArr = (field: 'dreams' | 'lifeProject', index: number, val: string) => {
    const newArr = [...form[field]];
    newArr[index] = val;
    onChange({ ...form, [field]: newArr });
  };

  return (
    <div className={cn("grid gap-5", isMobileLayout ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2 gap-6")}>
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <h3 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-4">Sonhos e Aspirações</h3>
        <div className="space-y-3">
          {isEditing ? (
            form.dreams.map((d: string, i: number) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-blue-600 dark:text-blue-400 font-black text-xs">{i + 1}</span>
                <input 
                  value={d}
                  onChange={e => updateArr('dreams', i, e.target.value)}
                  className="flex-1 min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl px-3.5 py-2 text-base sm:text-sm outline-none focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 transition-all font-bold"
                  placeholder="Seu sonho..."
                />
              </div>
            ))
          ) : (
            student.visionOfFuture?.dreams?.length ? (
              student.visionOfFuture.dreams.map((d, i) => (
                <div key={i} className="flex items-center space-x-3 text-sm text-slate-700 dark:text-slate-200 bg-blue-50/50 dark:bg-blue-950/30 p-3 rounded-lg border border-blue-100/50 dark:border-blue-900/60">
                  <span className="text-blue-600 dark:text-blue-400 font-black">{i + 1}.</span> <span>{d}</span>
                </div>
              ))
            ) : <p className="text-sm text-slate-400 dark:text-slate-500 italic">Nenhum sonho registrado.</p>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <h3 className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-4">Projeto de Vida</h3>
        <div className="space-y-3">
          {isEditing ? (
            form.lifeProject.map((p: string, i: number) => (
              <div key={i} className="flex items-center gap-2">
                <div className="h-1.5 w-1.5 rounded-full bg-purple-400 shrink-0" />
                <input 
                  value={p}
                  onChange={e => updateArr('lifeProject', i, e.target.value)}
                  className="flex-1 min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl px-3.5 py-2 text-base sm:text-sm outline-none focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-purple-100 dark:focus:ring-purple-900/40 transition-all font-bold"
                  placeholder="Seu objetivo..."
                />
              </div>
            ))
          ) : (
            student.visionOfFuture?.lifeProject?.length ? (
              student.visionOfFuture.lifeProject.map((p, i) => (
                <div key={i} className="flex items-baseline space-x-3 text-sm text-slate-700 dark:text-slate-200 bg-purple-50/50 dark:bg-purple-950/30 p-3 rounded-lg border border-purple-100/50 dark:border-purple-900/60">
                  <div className="h-1.5 w-1.5 rounded-full bg-purple-400 shrink-0" />
                  <span>{p}</span>
                </div>
              ))
            ) : <p className="text-sm text-slate-400 dark:text-slate-500 italic">Nenhum projeto de vida registrado.</p>
          )}
        </div>
      </div>
    </div>
  );
};

const RecentTutoringRecords: React.FC<{
  agreements: AgreementLog[];
}> = ({ agreements }) => {
  // Sort agreements by date desc and take last 3
  const latestThree = [...agreements]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 3);

  const scrollToTimelineItem = (id: string) => {
    const element = document.getElementById(`timeline-item-${id}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      
      // Flash/Pulse the element
      element.classList.add('ring-8', 'ring-indigo-500/35', 'scale-[1.03]');
      setTimeout(() => {
        element.classList.remove('ring-8', 'ring-indigo-500/35', 'scale-[1.03]');
      }, 2000);
    } else {
      const timelineRoot = document.getElementById('tutoring-timeline-root');
      if (timelineRoot) {
        timelineRoot.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  return (
    <div className="w-full">
      <h4 className="text-[10px] font-black uppercase tracking-widest mb-4 text-slate-400 dark:text-slate-500">
        18. Registros de Tutoria Recentes
      </h4>
      <div className="space-y-3">
        {latestThree.length === 0 ? (
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-150 dark:border-slate-800 rounded-2xl p-6 text-center text-xs text-slate-400 dark:text-slate-500 font-medium italic">
            Nenhum registro encontrado no Caminho da Tutoria.
          </div>
        ) : (
          latestThree.map((item, i) => {
            const dateStr = item.date ? format(new Date(item.date), "dd/MM/yyyy") : '';
            const typeMap = {
              registro: '📘 Registro',
              ocorrencia: '🛡️ Reg. Tutoria',
              fazer: '✅ Fazer',
              'nao-fazer': '❌ Não Fazer'
            };
            const typeLabel = typeMap[item.type] || 'Tutoria';
            const isTruncated = item.content.length > 90;
            const truncatedContent = isTruncated ? item.content.slice(0, 90) + '...' : item.content;

            return (
              <div 
                key={item.id} 
                className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 hover:border-indigo-250 dark:hover:border-indigo-700 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 group"
              >
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black text-slate-300 dark:text-slate-600">#{i + 1}</span>
                    <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-extrabold text-[9px] uppercase px-2 py-0.5 rounded-md">
                      {dateStr}
                    </span>
                    <span className="bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-extrabold text-[9px] uppercase px-2 py-0.5 rounded-md">
                      {typeLabel}
                    </span>
                    {item.category && (
                      <span className="bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold text-[9px] uppercase px-2 py-0.5 rounded-md">
                        {item.category}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 font-semibold leading-relaxed break-words">
                    {truncatedContent}
                  </p>
                </div>
                
                <button
                  onClick={() => scrollToTimelineItem(item.id)}
                  className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-600 text-blue-600 dark:text-blue-400 hover:text-white font-extrabold text-[9px] uppercase tracking-wider rounded-xl transition-all border border-blue-100 dark:border-blue-800 hover:border-blue-600 active:scale-95 cursor-pointer shadow-sm hover:shadow-indigo-100 dark:shadow-none"
                  title="Ir para o balão no Caminho da Tutoria"
                >
                  <History size={11} className="group-hover:rotate-12 transition-transform duration-300" />
                  Ir para balão
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

const EvolutionSection: React.FC<{ 
  evolution: TutoringEvolution; 
  agreements: AgreementLog[];
  onUpdate: (data: Partial<TutoringEvolution>) => void;
  loading: boolean;
  isReadOnly?: boolean;
}> = ({ evolution, agreements, onUpdate, loading, isReadOnly }) => {
  if (loading) return <div className="py-12 text-center text-slate-400 dark:text-slate-500">Carregando evolução...</div>;

  return (
    <div className="space-y-8">
      {/* 7, 8, 9 - Perfil Inicial */}
      <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <h3 className="text-xs font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-8 border-l-4 border-blue-600 pl-4">I. Perfil e Potencialidades</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <TripleInput 
            title="7. Gostos e Preferências" 
            values={evolution.preferences} 
            onUpdate={vals => onUpdate({ preferences: vals })} 
            isReadOnly={isReadOnly}
          />
          <TripleInput 
            title="8. Virtudes / Características" 
            values={evolution.virtues} 
            onUpdate={vals => onUpdate({ virtues: vals })} 
            isReadOnly={isReadOnly}
          />
          <TripleInput 
            title="9. Habilidades" 
            values={evolution.skills} 
            onUpdate={vals => onUpdate({ skills: vals })} 
            isReadOnly={isReadOnly}
          />
        </div>
      </div>

      {/* 10, 11 - Pontos Positivos */}
      <div className="bg-blue-50/50 dark:bg-blue-950/20 p-8 rounded-2xl border border-blue-100 dark:border-blue-900/60">
        <h3 className="text-xs font-black text-blue-700 dark:text-blue-400 uppercase tracking-[0.2em] mb-8 border-l-4 border-blue-400 pl-4">II. Desenvolvimento e Fortalezas</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <TripleInput 
            title="10. Três Principais Pontos Positivos Atuais" 
            values={evolution.positivePoints} 
            onUpdate={vals => onUpdate({ positivePoints: vals })} 
            color="blue"
            isReadOnly={isReadOnly}
          />
          <TripleInput 
            title="11. O que fazer sobre os pontos positivos" 
            values={evolution.positiveActions} 
            onUpdate={vals => onUpdate({ positiveActions: vals })} 
            color="blue"
            isReadOnly={isReadOnly}
          />
        </div>
      </div>

      {/* 12, 13, 14, 15 - Fragilidades e Atenção */}
      <div className="bg-orange-50/50 dark:bg-orange-950/20 p-8 rounded-2xl border border-orange-100 dark:border-orange-900/60">
        <h3 className="text-xs font-black text-orange-700 dark:text-orange-400 uppercase tracking-[0.2em] mb-8 border-l-4 border-orange-400 pl-4">III. Pontos de Atenção e Vulnerabilidades</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <TripleInput 
            title="12. Principais Fragilidades / Vulnerabilidades" 
            values={evolution.fragilities} 
            onUpdate={vals => onUpdate({ fragilities: vals })} 
            color="orange"
            isReadOnly={isReadOnly}
          />
          <TripleInput 
            title="13. Os Três Principais Pontos de Atenção" 
            values={evolution.attentionPoints} 
            onUpdate={vals => onUpdate({ attentionPoints: vals })} 
            color="orange"
            isReadOnly={isReadOnly}
          />
          <TripleInput 
            title="14. O que fazer sobre os pontos de atenção" 
            values={evolution.attentionActions} 
            onUpdate={vals => onUpdate({ attentionActions: vals })} 
            color="orange"
            isReadOnly={isReadOnly}
          />
          <TripleInput 
            title="15. O que NÃO fazer sobre os pontos de atenção" 
            values={evolution.attentionDontDo} 
            onUpdate={vals => onUpdate({ attentionDontDo: vals })} 
            color="orange"
            isReadOnly={isReadOnly}
          />
        </div>
      </div>

      {/* 16, 17 - Combinados Tutoria */}
      <div className="bg-emerald-50/50 dark:bg-emerald-950/20 p-8 rounded-2xl border border-emerald-100 dark:border-emerald-900/60">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <h3 className="text-xs font-black text-emerald-700 dark:text-emerald-400 uppercase tracking-[0.2em] border-l-4 border-emerald-400 pl-4">
            IV. Combinados de Atitude
          </h3>
          <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950/70 px-3 py-1 rounded-full border border-emerald-200/60 dark:border-emerald-800 flex items-center gap-1.5">
            <Check size={12} strokeWidth={3} /> Interligado ao Histórico
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div>
            <TripleInput 
              title="16. O que fazer e quando fazer" 
              values={evolution.agreementsToDo} 
              onUpdate={vals => onUpdate({ agreementsToDo: vals })} 
              color="emerald"
              isReadOnly={isReadOnly}
            />
            <p className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 mt-2 flex items-center gap-1">
              💡 Atualizado automaticamente ao registrar "1.1.1 O que fazer (Combinado)".
            </p>
          </div>
          <div>
            <TripleInput 
              title="17. O que NÃO fazer" 
              values={evolution.agreementsNotToDo} 
              onUpdate={vals => onUpdate({ agreementsNotToDo: vals })} 
              color="emerald"
              isReadOnly={isReadOnly}
            />
            <p className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 mt-2 flex items-center gap-1">
              💡 Atualizado automaticamente ao registrar "1.1.1 O que NÃO fazer (Combinado)".
            </p>
          </div>
        </div>
      </div>

      {/* V - Registros de Tutoria */}
      <div className="bg-slate-50 dark:bg-slate-900/70 p-8 rounded-2xl border border-slate-200 dark:border-slate-800">
        <h3 className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-[0.2em] mb-8 border-l-4 border-slate-400 dark:border-slate-600 pl-4">V. Registros de Tutoria e Encaminhamentos</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <RecentTutoringRecords agreements={agreements} />
          <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-100 dark:border-slate-800 flex flex-col justify-center text-center">
            <AlertCircle size={32} className="mx-auto text-slate-200 dark:text-slate-700 mb-2" />
            <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Dica</p>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-1">Use estes registros para documentar fatos importantes que demandam acompanhamento conjunto com a família.</p>
          </div>
        </div>
      </div>

      {/* VI - Prioridades e Combinados Específicos */}
      <div className="bg-slate-800 dark:bg-slate-900 p-8 rounded-2xl border border-slate-700 dark:border-slate-800 shadow-xl text-white">
        <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em] mb-8 border-l-4 border-blue-500 pl-4">VI. Planejamento Acadêmico e Protagonismo</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-8">
            <TripleInput 
              dark
              title="19. Prioridades para o Desenvolvimento Acadêmico" 
              values={evolution.academicPriorities} 
              onUpdate={vals => onUpdate({ academicPriorities: vals })} 
              isReadOnly={isReadOnly}
            />
            <TripleInput 
              dark
              title="20. Combinados para melhorar o Desenv. Acadêmico" 
              values={evolution.academicAgreements} 
              onUpdate={vals => onUpdate({ academicAgreements: vals })} 
              isReadOnly={isReadOnly}
            />
          </div>
          <div className="space-y-8">
            <TripleInput 
              dark
              title="21. Prioridades para o Protagonismo Juvenil" 
              values={evolution.protagonismPriorities} 
              onUpdate={vals => onUpdate({ protagonismPriorities: vals })} 
              isReadOnly={isReadOnly}
            />
            <TripleInput 
              dark
              title="22. Combinados para melhorar o Protagonismo" 
              values={evolution.protagonismAgreements} 
              onUpdate={vals => onUpdate({ protagonismAgreements: vals })} 
              isReadOnly={isReadOnly}
            />
          </div>
        </div>
        <div className="mt-8 pt-8 border-t border-slate-700">
          <TripleInput 
            dark
            title="23. Combinados com os Educadores (O que fazer e o que não fazer)" 
            values={evolution.educatorsAgreements} 
            onUpdate={vals => onUpdate({ educatorsAgreements: vals })} 
            isReadOnly={isReadOnly}
          />
        </div>
      </div>
    </div>
  );
};

const AcademicSection: React.FC<{ 
  academic: AcademicTracking; 
  onUpdate: (data: Partial<AcademicTracking>) => void;
  loading: boolean;
  isReadOnly?: boolean;
  onOpenWeeklyModal?: (weekKey?: string) => void;
  onOpenGradesCsvModal?: () => void;
}> = ({ academic, onUpdate, loading, isReadOnly, onOpenWeeklyModal, onOpenGradesCsvModal }) => {
  const { isMobileLayout } = useDeviceMode();
  const { resolvedTheme } = useTheme();
  const isDarkTheme = resolvedTheme === 'dark';
  const [viewMode, setViewMode] = useState<'table' | 'chart'>('table');
  if (loading) return <div className="py-12 text-center text-slate-400 dark:text-slate-500">Carregando dados acadêmicos...</div>;

  const subjects = [
    'Artes',
    'Ciências',
    'Educação Física',
    'Educação Financeira',
    'Eletivas',
    'Geografia',
    'História',
    'Língua Inglesa',
    'Língua Portuguesa',
    'Matemática',
    'Orientação de Estudos Matemática',
    'Orientação de Língua Portuguesa',
    'Projeto de Vida',
    'Redação e Leitura',
    'Tecnologia e Inovação'
  ];
  const grades = academic.grades || {};

  // Prepare chart data
  const chartData = subjects.map(sub => ({
    name: sub,
    B1: grades[sub]?.q1 || 0,
    B2: grades[sub]?.q2 || 0,
    B3: grades[sub]?.q3 || 0,
    B4: grades[sub]?.q4 || 0,
    Média: grades[sub]?.final || 0
  })).filter(d => d.B1 > 0 || d.B2 > 0 || d.B3 > 0 || d.B4 > 0);

  const [showAchievementForm, setShowAchievementForm] = useState(false);
  const [newAchievement, setNewAchievement] = useState<Partial<AcademicAchievement>>({
    type: 'destaque',
    title: '',
    description: '',
    date: new Date().toISOString().split('T')[0]
  });

  const handleAddAchievement = () => {
    if (!newAchievement.title) return;
    
    const achievement: AcademicAchievement = {
      id: Math.random().toString(36).substr(2, 9),
      type: newAchievement.type as any,
      title: newAchievement.title!,
      description: newAchievement.description || '',
      date: newAchievement.date || new Date().toISOString().split('T')[0]
    };

    const achievements = academic.achievements || [];
    onUpdate({ achievements: [achievement, ...achievements] });
    setShowAchievementForm(false);
    setNewAchievement({
      type: 'destaque',
      title: '',
      description: '',
      date: new Date().toISOString().split('T')[0]
    });
  };

  const removeAchievement = (id: string) => {
    const achievements = (academic.achievements || []).filter(a => a.id !== id);
    onUpdate({ achievements });
  };

  // Calculate critical alerts (grades < 5.0)
  const criticalAlerts = (Object.entries(grades) as [string, SubjectGrade][])
    .filter(([_, g]) => (g.final !== undefined && g.final < 5) || [g.q1, g.q2, g.q3, g.q4].some(val => val !== undefined && val! < 5))
    .map(([subject, g]) => {
      const lowQuarters = (['q1', 'q2', 'q3', 'q4'] as const)
        .filter(q => g[q] !== undefined && g[q]! < 5);
      return { subject, lowQuarters };
    });

  const handleGradeUpdate = (subject: string, q: keyof SubjectGrade, val: string) => {
    const numVal = parseFloat(val);
    const newGrades = { ...grades };
    if (!newGrades[subject]) newGrades[subject] = {};
    newGrades[subject][q] = isNaN(numVal) ? undefined : numVal;
    
    // Auto calc final
    const s = newGrades[subject];
    const present = [s.q1, s.q2, s.q3, s.q4].filter(v => v !== undefined) as number[];
    if (present.length > 0) {
      s.final = present.reduce((a, b) => a + b, 0) / present.length;
    } else {
      s.final = undefined;
    }

    onUpdate({ grades: newGrades });
  };

  return (
    <div className="space-y-8">
      {/* Critical Alerts Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col items-center justify-center relative overflow-hidden group">
          <div className={cn(
            "absolute top-0 right-0 w-24 h-24 -mr-8 -mt-8 rounded-full opacity-10 transition-transform group-hover:scale-110",
            (academic.attendance ?? 0) < 80 ? "bg-red-500" : "bg-emerald-500"
          )} />
          
          <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 gap-2 flex items-center uppercase tracking-widest mb-4 z-10">
            <Users size={14} className="text-blue-600 dark:text-blue-400" /> Frequência Escolar Geral
          </h3>
          
          <div className="flex flex-col items-center gap-4 z-10 w-full">
            <div className="relative inline-flex items-center justify-center">
              <svg className="w-32 h-32 transform -rotate-90">
                <circle
                  className="text-slate-100 dark:text-slate-800"
                  strokeWidth="8"
                  stroke="currentColor"
                  fill="transparent"
                  r="56"
                  cx="64"
                  cy="64"
                />
                <motion.circle
                  initial={{ strokeDashoffset: 2 * Math.PI * 56 }}
                  animate={{ strokeDashoffset: 2 * Math.PI * 56 * (1 - (academic.attendance ?? 0) / 100) }}
                  className={cn(
                    "transition-all duration-1000 ease-out",
                    (academic.attendance ?? 0) < 80 ? "text-red-500" : "text-emerald-500"
                  )}
                  strokeWidth="8"
                  strokeDasharray={2 * Math.PI * 56}
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="transparent"
                  r="56"
                  cx="64"
                  cy="64"
                />
              </svg>
              <div className="absolute flex flex-col items-center pt-2">
                {isReadOnly ? (
                  <span className={cn(
                    "text-3xl font-black",
                    (academic.attendance ?? 0) < 80 ? "text-red-600 dark:text-red-400" : "text-slate-800 dark:text-slate-100"
                  )}>{academic.attendance ?? 0}%</span>
                ) : (
                  <div className="relative flex items-center justify-center">
                    <input 
                      type="number"
                      min="0"
                      max="100"
                      value={academic.attendance ?? ''}
                      onChange={e => onUpdate({ attendance: parseFloat(e.target.value) || 0 })}
                      className="text-3xl font-black text-center text-slate-800 dark:text-slate-100 bg-transparent w-20 outline-none"
                    />
                    <span className="absolute -right-4 top-1/2 -translate-y-1/2 text-xl font-black text-slate-300 dark:text-slate-600">%</span>
                  </div>
                )}
                <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 -mt-1">Meta: 80%</span>
              </div>
            </div>

            {(academic.attendance ?? 0) < 80 && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full px-4 py-2.5 bg-red-600 text-white rounded-2xl flex flex-col items-center gap-1 shadow-lg shadow-red-200 dark:shadow-none transition-all hover:bg-red-700"
              >
                <div className="flex items-center gap-1.5">
                  <AlertTriangle size={14} fill="white" className="text-red-600" strokeWidth={3} />
                  <span className="text-[10px] font-black uppercase tracking-widest">Alerta Crítico</span>
                </div>
                <p className="text-[8px] font-bold opacity-90 uppercase tracking-tighter">Frequência Abaixo de 80%</p>
              </motion.div>
            )}

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => onOpenWeeklyModal?.()}
                className="w-full mt-1 py-2 px-3 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 rounded-xl text-[10px] font-black uppercase tracking-wider border border-blue-200 dark:border-blue-800 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
              >
                <Calendar size={13} className="text-blue-600 dark:text-blue-400" />
                <span>Registrar Presença Semanal</span>
              </button>
            )}
          </div>
        </div>

        {criticalAlerts.length > 0 && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="md:col-span-2 bg-red-50 dark:bg-red-950/30 border-2 border-red-100 dark:border-red-900/60 rounded-2xl p-4 sm:p-6 shadow-sm flex flex-col justify-center"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/80 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                <AlertTriangle size={24} />
              </div>
              <div>
                <h3 className="text-sm font-black text-red-800 dark:text-red-300 uppercase tracking-widest">Alertas Acadêmicos Críticos</h3>
                <p className="text-[10px] font-bold text-red-500 dark:text-red-400 uppercase tracking-tight">O estudante possui notas abaixo de 5.0</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {criticalAlerts.slice(0, 6).map(alert => (
                <div key={alert.subject} className="bg-white/80 dark:bg-slate-900/80 p-3 rounded-xl border border-red-100 dark:border-red-900/60 flex flex-col">
                  <span className="text-xs font-black text-slate-800 dark:text-slate-100">{alert.subject}</span>
                  <div className="flex gap-1 mt-1">
                    {alert.lowQuarters.map(q => (
                      <span key={q} className="text-[8px] font-black bg-red-600 text-white px-1.5 py-0.5 rounded uppercase tracking-tighter">
                        {q.toUpperCase()}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50 dark:bg-slate-800/50">
          <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Painel de Notas por Bimestre</h3>
          <div className="flex flex-wrap items-center gap-2">
            {!isReadOnly && onOpenGradesCsvModal && (
              <button
                type="button"
                onClick={onOpenGradesCsvModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-700 dark:hover:text-blue-300 hover:border-blue-200 dark:hover:border-blue-800 transition-colors cursor-pointer"
              >
                <FileSpreadsheet size={13} className="text-blue-600 dark:text-blue-400" />
                <span>Importar Notas (.csv)</span>
              </button>
            )}
            <div className="flex bg-slate-200 dark:bg-slate-800 p-1 rounded-lg">
              <button 
                onClick={() => setViewMode('table')}
                className={cn(
                  "p-1.5 rounded-md transition-all",
                  viewMode === 'table' ? "bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm" : "text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
                )}
              >
                <Table size={16} />
              </button>
              <button 
                onClick={() => setViewMode('chart')}
                className={cn(
                  "p-1.5 rounded-md transition-all",
                  viewMode === 'chart' ? "bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm" : "text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300"
                )}
              >
                <BarChart2 size={16} />
              </button>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase ml-2">
               <span className="inline-block w-2 h-2 rounded-full bg-red-500" /> Abaixo de 5.0
            </div>
          </div>
        </div>
        
        <AnimatePresence mode="wait">
          {viewMode === 'table' ? (
            isMobileLayout ? (
              <motion.div
                key="cards"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="p-3.5 space-y-3 bg-slate-50/40 dark:bg-slate-950/30"
              >
                {subjects.map((sub) => {
                  const s = grades[sub] || {};
                  const isUnderAverage = s.final !== undefined && s.final < 6;
                  const isCritical = s.final !== undefined && s.final < 5;
                  const hasCriticalQuarter = [s.q1, s.q2, s.q3, s.q4].some(v => v !== undefined && v! < 5);

                  return (
                    <div
                      key={sub}
                      className={cn(
                        "rounded-2xl border p-3.5 bg-white dark:bg-slate-900 shadow-2xs space-y-3 transition-colors",
                        isCritical
                          ? "border-rose-200 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/20"
                          : isUnderAverage
                          ? "border-amber-200 dark:border-amber-800 bg-amber-50/20 dark:bg-amber-950/20"
                          : "border-slate-200 dark:border-slate-800"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          {isUnderAverage && (
                            <span
                              className={cn(
                                "flex h-2.5 w-2.5 rounded-full shrink-0",
                                isCritical || hasCriticalQuarter ? "bg-red-500 animate-pulse" : "bg-orange-400"
                              )}
                            />
                          )}
                          <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">{sub}</h4>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500">Média</span>
                          <span
                            className={cn(
                              "inline-flex min-w-[3rem] justify-center py-1 px-2 text-sm font-black rounded-xl tabular-nums",
                              isCritical
                                ? "text-red-700 dark:text-red-300 bg-red-100 dark:bg-red-950/60 border border-red-200 dark:border-red-800"
                                : isUnderAverage
                                ? "text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800"
                                : "text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800"
                            )}
                          >
                            {s.final !== undefined ? s.final.toFixed(1) : '-'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        {(['q1', 'q2', 'q3', 'q4'] as const).map((q, qIdx) => {
                          const val = s[q];
                          const isQuarterCritical = val !== undefined && val < 5;
                          const isQuarterLow = val !== undefined && val < 6;

                          return (
                            <div key={q} className="space-y-1">
                              <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center justify-between">
                                <span>{qIdx + 1}º Bimestre</span>
                                {isQuarterCritical && <AlertTriangle size={11} className="text-red-500" />}
                              </label>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="0.5"
                                min="0"
                                max="10"
                                placeholder="-"
                                disabled={isReadOnly}
                                className={cn(
                                  "w-full min-h-[44px] rounded-xl border py-2 px-3 text-center text-base font-black outline-none transition-all focus:border-blue-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 tabular-nums",
                                  isQuarterCritical
                                    ? "text-red-600 dark:text-red-300 border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40"
                                    : isQuarterLow
                                    ? "text-orange-600 dark:text-orange-300 border-orange-200 dark:border-orange-800 bg-orange-50/40 dark:bg-orange-950/40"
                                    : "text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800",
                                  isReadOnly && "cursor-not-allowed opacity-80"
                                )}
                                value={val ?? ''}
                                onChange={(e) => handleGradeUpdate(sub, q, e.target.value)}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            ) : (
              <motion.div 
                key="table"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="overflow-x-auto no-scrollbar relative"
              >
                <table className="w-full text-left min-w-[650px]">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 font-black">
                    <tr>
                      <th className="px-6 py-4 text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest">Componente Curricular</th>
                      <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest">1º Bim</th>
                      <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest">2º Bim</th>
                      <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest">3º Bim</th>
                      <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest">4º Bim</th>
                      <th className="px-6 py-4 text-center text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest bg-blue-50/50 dark:bg-blue-950/30">Média</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {subjects.map((sub) => {
                      const s = grades[sub] || {};
                      const isUnderAverage = s.final !== undefined && s.final < 6;
                      const isCritical = s.final !== undefined && s.final < 5;
                      const hasCriticalQuarter = [s.q1, s.q2, s.q3, s.q4].some(v => v !== undefined && v! < 5);

                      return (
                        <tr key={sub} className={cn(
                          "hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors",
                          isUnderAverage && "bg-orange-50/20 dark:bg-orange-950/15",
                          isCritical && "bg-red-50/30 dark:bg-red-950/20"
                        )}>
                          <td className="px-6 py-4 font-bold text-slate-700 dark:text-slate-200 text-sm flex items-center gap-2">
                             {sub}
                             {isUnderAverage && (
                               <span className={cn(
                                 "flex h-2.5 w-2.5 rounded-full",
                                 isCritical || hasCriticalQuarter ? "bg-red-500 animate-pulse" : "bg-orange-400"
                               )} title={isCritical ? "Crítico: Nota abaixo de 5.0" : "Atenção: Nota abaixo da média"} />
                             )}
                          </td>
                          {(['q1', 'q2', 'q3', 'q4'] as const).map(q => {
                            const val = s[q];
                            const isQuarterCritical = val !== undefined && val < 5;
                            const isQuarterLow = val !== undefined && val < 6;

                            return (
                              <td key={q} className="px-6 py-3 text-center">
                                <div className="relative inline-block">
                                  <input
                                    type="number"
                                    step="0.5"
                                    min="0"
                                    max="10"
                                    disabled={isReadOnly}
                                    className={cn(
                                      "w-12 h-9 rounded-lg bg-slate-50 dark:bg-slate-800 border border-transparent py-1 text-center text-sm font-black outline-none transition-all focus:border-blue-300 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40",
                                      isQuarterCritical ? "text-red-600 dark:text-red-300 border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40" : 
                                      isQuarterLow ? "text-orange-600 dark:text-orange-300 border-orange-100 dark:border-orange-800 bg-orange-50/30 dark:bg-orange-950/40" : "text-slate-800 dark:text-slate-100",
                                      isReadOnly && "cursor-not-allowed opacity-80"
                                    )}
                                    value={val ?? ''}
                                    onChange={(e) => handleGradeUpdate(sub, q, e.target.value)}
                                  />
                                  {isQuarterCritical && (
                                    <div className="absolute -top-1 -right-1">
                                      <AlertTriangle size={10} className="text-red-500 fill-white dark:fill-slate-900" />
                                    </div>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                          <td className="px-6 py-3 text-center bg-blue-50/20 dark:bg-blue-950/20">
                            <span className={cn(
                              "inline-block min-w-[3rem] py-1 text-center font-black rounded-lg",
                              isCritical ? "text-red-700 dark:text-red-300 underline decoration-2 bg-red-100 dark:bg-red-950/60 shadow-sm" : 
                              isUnderAverage ? "text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/50" : "text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50"
                            )}>
                              {s.final !== undefined ? s.final.toFixed(1) : '-'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </motion.div>
            )
          ) : (
            <motion.div 
              key="chart"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="p-3 sm:p-6 h-[320px] sm:h-[400px] relative"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 20, right: 30, left: 20, bottom: 60 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDarkTheme ? '#334155' : '#f1f5f9'} />
                  <XAxis 
                    dataKey="name" 
                    angle={-45} 
                    textAnchor="end" 
                    interval={0} 
                    height={80}
                    tick={{ fontSize: 10, fontWeight: 700, fill: isDarkTheme ? '#94a3b8' : '#64748b' }}
                  />
                  <YAxis domain={[0, 10]} tick={{ fontSize: 10, fontWeight: 700, fill: isDarkTheme ? '#94a3b8' : '#64748b' }} />
                  <Tooltip 
                    contentStyle={{
                      borderRadius: '12px',
                      border: isDarkTheme ? '1px solid #334155' : 'none',
                      backgroundColor: isDarkTheme ? '#0f172a' : '#ffffff',
                      color: isDarkTheme ? '#f1f5f9' : '#0f172a',
                      boxShadow: '0 10px 15px -3px rgba(0,0,0,0.2)',
                      padding: '12px'
                    }}
                    itemStyle={{ fontSize: '12px', fontWeight: 800 }}
                    cursor={{ fill: isDarkTheme ? '#1e293b' : '#f8fafc' }}
                  />
                  <Legend verticalAlign="top" wrapperStyle={{ paddingBottom: '20px', fontSize: '10px', fontWeight: 900, textTransform: 'uppercase' }} />
                  <Bar dataKey="B1" name="1º Bim" fill="#93c5fd" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="B2" name="2º Bim" fill="#60a5fa" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="B3" name="3º Bim" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="B4" name="4º Bim" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Média" name="Média" fill="#1e40af" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              {chartData.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center bg-white/50 dark:bg-slate-950/60 backdrop-blur-[2px]">
                   <p className="bg-white dark:bg-slate-900 px-4 py-2 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-400 dark:text-slate-400">Insira notas na tabela para visualizar o gráfico</p>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* NEW: Conquistas Acadêmicas section */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 bg-blue-50/30 dark:bg-blue-950/20 flex justify-between items-center">
          <div>
            <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest flex items-center gap-2">
              <Trophy size={18} className="text-amber-500" /> Conquistas e Destaques Acadêmicos
            </h3>
            <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">Reconhecimento, Certificações e Evolução</p>
          </div>
          {!isReadOnly && (
            <button 
              onClick={() => setShowAchievementForm(true)}
              className="flex items-center gap-2 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-[10px] font-black uppercase tracking-wider hover:bg-blue-700 transition-colors shadow-sm active:scale-95"
            >
              <Plus size={14} /> Adicionar
            </button>
          )}
        </div>

        <div className="p-6">
          <AnimatePresence>
            {showAchievementForm && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-8 p-6 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase">Tipo de Conquista</label>
                    <select 
                      value={newAchievement.type}
                      onChange={e => setNewAchievement({...newAchievement, type: e.target.value as any})}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg py-2 px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 placeholder:text-slate-200"
                    >
                      <option value="destaque">Estudante Destaque</option>
                      <option value="certificacao">Certificações</option>
                      <option value="olimpiada">Olimpíadas / Competições</option>
                      <option value="evolucao">Evolução Notável</option>
                      <option value="socioemocional">Avanço Socioemocional</option>
                      <option value="outro">Outra Conquista</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase">Data</label>
                    <input 
                      type="date"
                      value={newAchievement.date}
                      onChange={e => setNewAchievement({...newAchievement, date: e.target.value})}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg py-2 px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50"
                    />
                  </div>
                </div>
                <div className="space-y-4 mb-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase">Título da Conquista</label>
                    <input 
                      placeholder="Ex: Aluno Destaque do 1º Bimestre"
                      value={newAchievement.title}
                      onChange={e => setNewAchievement({...newAchievement, title: e.target.value})}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg py-2 px-3 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase">Descrição / Observação</label>
                    <textarea 
                      placeholder="Detalhes sobre a conquista, evolução ou certificado..."
                      value={newAchievement.description}
                      onChange={e => setNewAchievement({...newAchievement, description: e.target.value})}
                      rows={2}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg py-2 px-3 text-sm font-medium outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 resize-none"
                    />
                  </div>
                </div>
                <div className="flex gap-3 justify-end">
                  <button 
                    onClick={() => setShowAchievementForm(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={handleAddAchievement}
                    className="px-6 py-2 bg-blue-600 text-white rounded-lg text-xs font-black uppercase hover:bg-blue-700 transition-colors shadow-md active:scale-95"
                  >
                    Salvar Conquista
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {(academic.achievements || []).length === 0 ? (
            <div className="py-12 text-center text-slate-400 dark:text-slate-500">
              <Trophy size={48} className="mx-auto mb-4 opacity-10" />
              <p className="text-sm font-medium italic">Nenhuma conquista registrada ainda.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(academic.achievements || []).map((achievement) => (
                <div key={achievement.id} className="group flex gap-4 p-4 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 hover:bg-white dark:hover:bg-slate-800 hover:shadow-md hover:border-blue-100 dark:hover:border-blue-800 transition-all relative">
                  <div className="w-12 h-12 shrink-0 rounded-full bg-white dark:bg-slate-900 shadow-sm flex items-center justify-center border border-slate-100 dark:border-slate-700">
                    {getAchievementIcon(achievement.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-start">
                      <p className="text-[8px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-0.5">{achievement.type.toUpperCase()}</p>
                      <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500">{format(new Date(achievement.date), "dd/MM/yyyy")}</span>
                    </div>
                    <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 leading-tight mb-1 truncate">{achievement.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed line-clamp-2">{achievement.description}</p>
                  </div>
                  {!isReadOnly && (
                    <button 
                      onClick={() => removeAchievement(achievement.id)}
                      className="absolute top-2 right-2 p-1.5 opacity-0 group-hover:opacity-100 text-slate-300 dark:text-slate-600 hover:text-red-500 dark:hover:text-red-400 transition-all rounded-md"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* NOVO: Histórico de Frequência Semanal (Calendário Escolar SP) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest flex items-center gap-2">
              <Calendar size={18} className="text-blue-600 dark:text-blue-400" /> Histórico de Presenças Semanais
            </h3>
            <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">
              Calendário Escolar do Estado de São Paulo (Segunda a Sexta)
            </p>
          </div>
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => onOpenWeeklyModal?.()}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
            >
              <Calendar size={14} /> Registrar Semana
            </button>
          )}
        </div>

        <div className="p-6">
          {Object.keys(academic.weeklyRecords || {}).length === 0 ? (
            <div className="py-10 text-center text-slate-400 dark:text-slate-500">
              <Calendar size={42} className="mx-auto mb-3 opacity-20" />
              <p className="text-sm font-medium italic">Nenhum registro semanal arquivado ainda.</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 max-w-sm mx-auto">
                Utilize o botão acima ou o pop-up de verificação para registrar a assiduidade semanal do estudante.
              </p>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => onOpenWeeklyModal?.()}
                  className="mt-4 px-4 py-2 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-xl text-xs font-bold transition-all border border-blue-200 dark:border-blue-800 cursor-pointer"
                >
                  Registrar Primeira Semana
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {(Object.values(academic.weeklyRecords || {}) as WeeklyAttendanceRecord[])
                .sort((a, b) => b.weekKey.localeCompare(a.weekKey))
                .map((week) => {
                  const isWeekLow = week.attendedDaysCount < 3;
                  const isFull = week.attendedDaysCount === week.schoolDaysCount;

                  return (
                    <div
                      key={week.weekKey}
                      className={cn(
                        "p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                        isWeekLow
                          ? "bg-amber-50/40 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800"
                          : "bg-slate-50/50 dark:bg-slate-800/50 border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <div className={cn(
                          "w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs shrink-0",
                          isWeekLow ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300" : isFull ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300" : "bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300"
                        )}>
                          {week.attendedDaysCount}/{week.schoolDaysCount}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-xs font-black text-slate-800 dark:text-slate-100">
                              Semana de {week.startDate.slice(8, 10)}/{week.startDate.slice(5, 7)} a {week.endDate.slice(8, 10)}/{week.endDate.slice(5, 7)}/{week.endDate.slice(0, 4)}
                            </h4>
                            <span className={cn(
                              "text-[8px] font-black uppercase px-2 py-0.5 rounded-full border",
                              isWeekLow
                                ? "bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800"
                                : isFull
                                ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                                : "bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800"
                            )}>
                              {isWeekLow ? '⚠️ < 3 dias na semana' : isFull ? '✓ 100% Presente' : 'Assiduidade Regular'}
                            </span>
                          </div>

                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                            Estudante foi visto em <strong>{week.attendedDaysCount}</strong> de <strong>{week.schoolDaysCount}</strong> dias letivos.
                            {week.notes && <span className="block mt-1 text-slate-600 dark:text-slate-300 italic font-normal">"{week.notes}"</span>}
                          </p>
                        </div>
                      </div>

                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => onOpenWeeklyModal?.(week.weekKey)}
                          className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-[10px] font-bold border border-slate-200 dark:border-slate-700 transition-all self-end sm:self-center cursor-pointer shadow-2xs"
                        >
                          Ver / Editar
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const TripleInput: React.FC<{ 
  title: string; 
  values?: string[] | string; 
  onUpdate: (vals: string[]) => void;
  color?: 'blue' | 'orange' | 'emerald' | 'slate';
  dark?: boolean;
  isReadOnly?: boolean;
}> = ({ title, values = ['', '', ''], onUpdate, color = 'slate', dark, isReadOnly }) => {
  // Handle legacy string data or arrays
  const baseValues = Array.isArray(values) ? values : (typeof values === 'string' ? [values] : []);
  const safeValues = [...baseValues, '', '', ''].slice(0, 3);
  
  const handleChange = (index: number, val: string) => {
    if (isReadOnly) return;
    const newValues = [...safeValues];
    newValues[index] = val;
    onUpdate(newValues);
  };

  const borders = {
    blue: "border-blue-100 dark:border-blue-900/60 focus-within:border-blue-400 focus-within:ring-blue-400/20",
    orange: "border-orange-100 dark:border-orange-900/60 focus-within:border-orange-400 focus-within:ring-orange-400/20",
    emerald: "border-emerald-100 dark:border-emerald-900/60 focus-within:border-emerald-400 focus-within:ring-emerald-400/20",
    slate: "border-slate-100 dark:border-slate-800 focus-within:border-slate-400 focus-within:ring-slate-400/20",
  };

  return (
    <div className="w-full">
      <h4 className={cn(
        "text-[10px] font-black uppercase tracking-widest mb-4",
        dark ? "text-slate-400" : "text-slate-400 dark:text-slate-500"
      )}>{title}</h4>
      <div className="space-y-2">
        {safeValues.map((v, i) => (
          <div key={i} className={cn(
            "flex items-center gap-3 rounded-xl border p-1 transition-all focus-within:ring-4",
            dark ? "border-slate-700 bg-slate-900/50 dark:bg-slate-950/60 focus-within:border-blue-500/50 focus-within:ring-blue-500/10" : "bg-slate-50 dark:bg-slate-800/80",
            !dark && borders[color]
          )}>
            <span className={cn(
              "w-6 text-center text-[10px] font-black",
              dark ? "text-slate-500" : "text-slate-300 dark:text-slate-600"
            )}>{i + 1}</span>
            <input 
              type="text"
              value={v}
              onChange={e => handleChange(i, e.target.value)}
              disabled={isReadOnly}
              className={cn(
                "flex-1 bg-transparent min-h-[42px] py-2 text-base sm:text-sm font-medium outline-none",
                dark ? "text-slate-200 placeholder:text-slate-600" : "text-slate-700 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-600",
                isReadOnly && "cursor-not-allowed"
              )}
              placeholder={isReadOnly ? "" : "..."}
            />
          </div>
        ))}
      </div>
    </div>
  );
};

const TextAreaItem: React.FC<{ label: string; value: string; onUpdate: (val: string) => void; bg?: 'white' | 'green' | 'red' }> = ({ label, value, onUpdate, bg = 'white' }) => {
  const [localValue, setLocalValue] = React.useState(value);

  const backgrounds = {
    white: "bg-slate-50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 border-slate-100 dark:border-slate-700",
    green: "bg-green-50/30 dark:bg-green-950/20 focus:bg-white dark:focus:bg-slate-800 border-green-100/50 dark:border-green-900/50",
    red: "bg-red-50/30 dark:bg-red-950/20 focus:bg-white dark:focus:bg-slate-800 border-red-100/50 dark:border-red-900/50"
  };

  return (
    <div className="w-full">
      {label && <label className="mb-2 block text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">{label}</label>}
      <textarea
        className={cn(
          "min-h-[80px] w-full rounded-xl border p-4 text-sm font-medium text-slate-700 dark:text-slate-100 outline-none transition-all focus:ring-4 focus:ring-opacity-20",
          backgrounds[bg],
          bg === 'green' ? "focus:ring-green-400 focus:border-green-300" : bg === 'red' ? "focus:ring-red-400 focus:border-red-300" : "focus:ring-blue-400 focus:border-blue-300"
        )}
        value={localValue}
        onChange={(e) => setLocalValue(e.target.value)}
        onBlur={() => onUpdate(localValue)}
        placeholder="Adicionar notas..."
      />
    </div>
  );
};

const SecuritySection: React.FC<{
  student: Student;
  accessLogs: AccessLog[];
  onUpdate: (data: Partial<Student>) => void;
}> = ({ student, accessLogs, onUpdate }) => {
  const [password, setPassword] = useState(student.familyPassword || '');
  const [newProfessorEmail, setNewProfessorEmail] = useState('');

  const addProfessor = () => {
    const emailToAdd = newProfessorEmail.trim().toLowerCase();
    if (!emailToAdd) return;
    const currentList = student.approvedProfessors || [];
    if (currentList.some(e => e.trim().toLowerCase() === emailToAdd)) return;
    onUpdate({ approvedProfessors: [...currentList, emailToAdd] });
    setNewProfessorEmail('');
  };

  const removeProfessor = (email: string) => {
    const currentList = student.approvedProfessors || [];
    const emailToRemove = email.trim().toLowerCase();
    onUpdate({ approvedProfessors: currentList.filter(e => e.trim().toLowerCase() !== emailToRemove) });
  };
  
  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-xl flex items-center justify-center">
            <Lock size={24} />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Controle de Acesso Familiar</h3>
            <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">Configure o acesso via QR Code para os responsáveis</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-4">
            <div>
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 block">Senha para o QR Code</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input 
                  type="text"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="flex-1 min-h-[44px] p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl font-bold text-base sm:text-sm focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 outline-none transition-all"
                  placeholder="Ex: 123456"
                />
                <button 
                  onClick={() => onUpdate({ familyPassword: password })}
                  className="min-h-[44px] bg-blue-600 text-white px-5 rounded-xl font-black text-[11px] uppercase shadow-lg shadow-blue-100 dark:shadow-none hover:bg-blue-700 transition-all cursor-pointer"
                >
                  Definir
                </button>
              </div>
            </div>

            <div>
              <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 block">Status do Acesso</label>
              <div className="flex gap-2">
                {(['pending', 'approved', 'rejected'] as const).map(status => (
                  <button
                    key={status}
                    onClick={() => onUpdate({ familyAccessStatus: status })}
                    className={cn(
                      "flex-1 min-h-[44px] py-3 rounded-xl text-[10px] font-black uppercase transition-all border cursor-pointer",
                      student.familyAccessStatus === status 
                        ? (status === 'approved' ? "bg-green-600 border-green-600 text-white" : status === 'rejected' ? "bg-red-600 border-red-600 text-white" : "bg-amber-600 border-amber-600 text-white")
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                    )}
                  >
                    {status === 'pending' ? 'Pendente' : status === 'approved' ? 'Liberado' : 'Bloqueado'}
                  </button>
                ))}
              </div>
            </div>

            {student.passwordRecoveryRequested && (
              <div className="p-4 bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900 rounded-xl flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-black text-red-800 dark:text-red-300 uppercase tracking-widest">Recuperação Solicitada</p>
                  <p className="text-[9px] font-bold text-red-600 dark:text-red-400 uppercase">A família esqueceu a senha anterior.</p>
                </div>
                <button 
                  onClick={() => onUpdate({ passwordRecoveryRequested: false })}
                  className="bg-red-600 text-white px-3 py-2 rounded-lg font-black text-[9px] uppercase shadow-md shadow-red-100 dark:shadow-none hover:bg-red-700 transition-all cursor-pointer"
                >
                  Limpar Alerta
                </button>
              </div>
            )}
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-6 border border-slate-100 dark:border-slate-800">
             <div className="flex items-center gap-2 mb-4">
               <ShieldAlert className="text-amber-500" size={16} />
               <h4 className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Informações Importantes</h4>
             </div>
             <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 leading-relaxed">
               1. A família acessa informando a senha definida ao lado.<br/>
               2. O acesso é liberado automaticamente no primeiro acesso com a senha correta.<br/>
               3. Use o status <span className="text-red-600 dark:text-red-400">"BLOQUEADO"</span> caso precise suspender o acesso desta família.
             </p>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 p-5 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 bg-slate-800 dark:bg-slate-700 text-white rounded-xl flex items-center justify-center shrink-0">
            <Users size={24} />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Acesso de Professores (Exceções)</h3>
            <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">Libere acesso total para professores específicos</p>
          </div>
        </div>

        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row gap-2">
            <input 
              type="email"
              value={newProfessorEmail}
              onChange={e => setNewProfessorEmail(e.target.value)}
              className="flex-1 min-h-[44px] p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-xl font-bold text-base sm:text-sm focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 outline-none transition-all"
              placeholder="email@professor.educacao.sp.gov.br"
            />
            <button 
              onClick={addProfessor}
              className="min-h-[44px] bg-slate-800 dark:bg-blue-600 text-white px-6 rounded-xl font-black text-[11px] uppercase shadow-lg shadow-slate-100 dark:shadow-none hover:bg-slate-900 dark:hover:bg-blue-700 transition-all cursor-pointer"
            >
              Conceder Acesso
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
             {student.approvedProfessors?.map(email => (
               <div key={email} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700">
                 <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">{email}</span>
                 <button 
                   onClick={() => removeProfessor(email)}
                   className="text-slate-400 dark:text-slate-500 hover:text-red-500 dark:hover:text-red-400 transition-colors p-1"
                 >
                   <X size={14} />
                 </button>
               </div>
             ))}
             {!student.approvedProfessors?.length && (
               <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 italic col-span-full py-4 text-center">Nenhum acesso extra concedido.</p>
             )}
          </div>
        </div>
      </div>

       <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm mt-8">
         <div className="flex items-center gap-3 mb-6">
           <div className="w-10 h-10 bg-blue-600 text-white rounded-xl flex items-center justify-center">
             <History size={24} />
           </div>
           <div>
             <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Histórico de Acompanhamento Familiar</h3>
             <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">Veja quando os pais acessaram o portal</p>
           </div>
         </div>

         <div className="space-y-4">
           {accessLogs.length > 0 ? (
             <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
               {accessLogs.slice(0, 12).map((log) => (
                 <div key={log.id} className="p-4 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center gap-3">
                    <div className="w-8 h-8 bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-lg flex items-center justify-center shrink-0">
                      <Calendar size={14} />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">{format(new Date(log.timestamp), "dd/MM/yyyy • HH:mm")}</p>
                      <p className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest truncate max-w-[150px]" title={log.userAgent}>
                        {log.userAgent.includes('Mobile') ? 'Celular' : 'Computador'}
                      </p>
                    </div>
                 </div>
               ))}
             </div>
           ) : (
             <div className="text-center py-8 bg-slate-50/50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                <History size={32} className="mx-auto text-slate-200 dark:text-slate-700 mb-3" />
                <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase italic">Nenhum acesso registrado ainda.</p>
             </div>
           )}
           {accessLogs.length > 12 && (
             <p className="text-center text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest pt-2">Mostrando os últimos 12 acessos</p>
           )}
         </div>
       </div>
    </div>
  );
};

const TutoringTimeline = ({ agreements, achievements = [] }: { agreements: AgreementLog[]; achievements?: AcademicAchievement[] }) => {
  const combinedTimeline = [
    ...agreements.map(a => ({ ...a, timelineKind: 'agreement' as const })),
    ...achievements.map(a => ({ ...a, timelineKind: 'achievement' as const }))
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div id="tutoring-timeline-root" className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-10 border border-slate-200 dark:border-slate-800 shadow-xl shadow-slate-100 dark:shadow-none overflow-hidden relative scroll-mt-24">
      <div className="flex flex-col sm:flex-row items-center gap-6 mb-12">
        <div className="p-4 bg-gradient-to-br from-indigo-500 to-blue-600 text-white rounded-3xl shadow-lg shadow-indigo-100 dark:shadow-none">
          <History size={28} />
        </div>
        <div className="text-center sm:text-left">
          <h3 className="text-2xl font-black text-slate-800 dark:text-slate-100 tracking-tight">Caminho da Tutoria</h3>
          <p className="text-[10px] font-extrabold text-slate-400 dark:text-slate-500 uppercase tracking-[0.3em] mt-1 italic">Mapa cronológico de evolução e conquistas</p>
        </div>
      </div>

      <div className="relative space-y-12 before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-1 before:bg-gradient-to-b before:from-indigo-50/0 before:via-slate-200 dark:before:via-slate-700 before:to-indigo-50/0">
        {combinedTimeline.map((item, idx) => (
          <motion.div 
            key={item.id} 
            id={`timeline-item-${item.id}`}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: idx * 0.05 }}
            className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group scroll-mt-24 rounded-3xl transition-all duration-500"
          >
            {/* Dot/Node */}
            <div className={cn(
              "flex items-center justify-center w-12 h-12 rounded-[1.25rem] border-6 border-white dark:border-slate-900 shadow-xl shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2 transition-all duration-500 z-10 group-hover:scale-110",
              item.timelineKind === 'achievement' 
                ? "bg-amber-400 group-hover:bg-amber-500" 
                : "bg-indigo-500 group-hover:bg-blue-600"
            )}>
               {item.timelineKind === 'achievement' ? (
                 <Trophy size={16} className="text-white" />
               ) : (
                 item.type === 'ocorrencia' ? <ShieldAlert size={16} className="text-white" /> : 
                 item.type === 'fazer' ? <Check size={16} className="text-white" /> :
                 item.type === 'nao-fazer' ? <X size={16} className="text-white" /> :
                 <FileText size={16} className="text-white" />
               )}
            </div>
            
            {/* Context/Card */}
            <div className={cn(
              "w-[calc(100%-4.5rem)] md:w-[calc(50%-3rem)] p-8 rounded-[2rem] border-2 transition-all duration-500 group-hover:shadow-2xl group-hover:-translate-y-1",
              item.timelineKind === 'achievement' 
                ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-100 dark:border-amber-900/60 group-hover:border-amber-300 dark:group-hover:border-amber-700" 
                : (
                  item.type === 'registro' ? "bg-blue-50/30 dark:bg-blue-950/20 border-blue-100 dark:border-blue-900/60 group-hover:border-blue-300 dark:group-hover:border-blue-700" :
                  item.type === 'fazer' ? "bg-emerald-50/30 dark:bg-emerald-950/20 border-emerald-100 dark:border-emerald-900/60 group-hover:border-emerald-300 dark:group-hover:border-emerald-700" :
                  item.type === 'nao-fazer' ? "bg-rose-50/30 dark:bg-rose-950/20 border-rose-100 dark:border-rose-900/60 group-hover:border-rose-300 dark:group-hover:border-rose-700" :
                  "bg-slate-50 dark:bg-slate-800/60 border-slate-100 dark:border-slate-800 group-hover:border-indigo-300 dark:group-hover:border-indigo-700"
                )
            )}>
               <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                 <div className="flex items-center gap-2">
                   <time className={cn(
                     "text-[11px] font-black uppercase tracking-widest px-2 py-1 rounded-lg",
                     item.timelineKind === 'achievement' ? "bg-amber-200/50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300" : "bg-indigo-100/50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
                   )}>
                     {format(new Date(item.date), "dd MMM, yyyy")}
                   </time>
                 </div>
                 <span className={cn(
                   "text-[9px] font-black uppercase px-3 py-1 rounded-full shadow-sm",
                   item.timelineKind === 'achievement' ? "bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800" : (
                     item.type === 'registro' ? "bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800" :
                     item.type === 'ocorrencia' ? "bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800" :
                     item.type === 'fazer' ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800" : 
                     "bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                   )
                 )}>
                   {item.timelineKind === 'achievement' ? `Destaque: ${item.type}` : (
                     item.type === 'registro' ? '📘 Registro' :
                     item.type === 'ocorrencia' ? '🛡️ Reg. Tutoria' :
                     item.type === 'fazer' ? '✅ Fazer' : '❌ Não Fazer'
                   )}
                 </span>
               </div>
               
               {item.timelineKind === 'achievement' ? (
                 <div className="flex gap-5">
                   <div className="w-14 h-14 shrink-0 rounded-2xl bg-white dark:bg-slate-800 shadow-md flex items-center justify-center border border-amber-100 dark:border-amber-800">
                      {getAchievementIcon(item.type)}
                   </div>
                   <div>
                     <p className="text-base font-black text-slate-800 dark:text-slate-100 mb-1">{item.title}</p>
                     <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed font-medium">{item.description}</p>
                   </div>
                 </div>
               ) : (
                 <>
                   <div className="text-base font-bold text-slate-700 dark:text-slate-200 leading-relaxed">{item.content}</div>
                   {item.category && (
                     <div className="mt-3 flex items-center gap-1.5 overflow-hidden">
                       <div className="h-px w-4 bg-slate-200 dark:bg-slate-700" />
                       <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">{item.category}</span>
                     </div>
                   )}
                   
                   {item.type === 'ocorrencia' && (item.linkedToDo || item.linkedNotToDo) && (
                     <div className="mt-6 pt-6 border-t-2 border-dashed border-slate-200/50 dark:border-slate-700/60 space-y-4">
                        <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-2">Plano de Ação Relacionado</p>
                        <div className="grid grid-cols-1 gap-3">
                          {item.linkedToDo && (
                            <div className="bg-white/80 dark:bg-slate-900/80 p-4 rounded-2xl border border-emerald-100 dark:border-emerald-900/60 shadow-sm">
                              <div className="flex items-center gap-2 mb-2 text-emerald-600 dark:text-emerald-400">
                                <Check size={14} strokeWidth={3} />
                                <p className="text-[9px] font-black uppercase tracking-widest">O que fazer</p>
                              </div>
                              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{item.linkedToDo}</p>
                            </div>
                          )}
                          {item.linkedNotToDo && (
                            <div className="bg-white/80 dark:bg-slate-900/80 p-4 rounded-2xl border border-rose-100 dark:border-rose-900/60 shadow-sm">
                              <div className="flex items-center gap-2 mb-2 text-rose-600 dark:text-rose-400">
                                <X size={14} strokeWidth={3} />
                                <p className="text-[9px] font-black uppercase tracking-widest">O que não fazer</p>
                              </div>
                              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{item.linkedNotToDo}</p>
                            </div>
                          )}
                        </div>
                     </div>
                   )}
                 </>
               )}
            </div>
          </motion.div>
        ))}
        {combinedTimeline.length === 0 && (
          <div className="text-center py-20 bg-slate-50/50 dark:bg-slate-800/40 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700">
             <History size={48} className="mx-auto text-slate-200 dark:text-slate-700 mb-4" />
             <p className="text-base font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Aguardando novos capítulos...</p>
             <p className="text-xs text-slate-400 dark:text-slate-500 mt-2">Nenhum registro encontrado para exibir na linha do tempo.</p>
          </div>
        )}
      </div>
    </div>
  );
};

const AgreementsTracking: React.FC<{ 
  agreements: AgreementLog[]; 
  student: Student;
  nextSchedule?: TutoringSchedule | null;
  onAdd: (log: Omit<AgreementLog, 'id'>) => Promise<any> | void;
  onDelete: (id: string) => void;
  onUpdateAgreement?: (id: string, updates: Partial<AgreementLog>) => void;
  onUpdateStudentEmails?: (updates: { parentEmails?: string[]; studentEmail?: string }) => Promise<void>;
  loading: boolean;
  isReadOnly?: boolean;
}> = ({ agreements, student, nextSchedule, onAdd, onDelete, onUpdateAgreement, onUpdateStudentEmails, loading, isReadOnly }) => {
  const [showForm, setShowForm] = React.useState(false);
  const [content, setContent] = React.useState('');
  const [logDate, setLogDate] = React.useState(new Date().toISOString().split('T')[0]);
  const [category, setCategory] = React.useState<AgreementLog['category']>('Geral');
  const [type, setType] = React.useState<AgreementLog['type']>('registro');
  const [linkedToDo, setLinkedToDo] = React.useState('');
  const [linkedNotToDo, setLinkedNotToDo] = React.useState('');
  const [deadline, setDeadline] = React.useState('');
  const [dismissedExpiredIds, setDismissedExpiredIds] = React.useState<string[]>([]);
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({});

  // Email Notification States
  const [notifyEmail, setNotifyEmail] = React.useState(true);
  const [notifyStudent, setNotifyStudent] = React.useState(true);
  const [notifyParents, setNotifyParents] = React.useState(true);
  const [editingEmailsInline, setEditingEmailsInline] = React.useState(false);
  const [inlineParentEmailsText, setInlineParentEmailsText] = React.useState('');
  const [inlineStudentEmailText, setInlineStudentEmailText] = React.useState('');
  const [savingInlineEmails, setSavingInlineEmails] = React.useState(false);
  const [previewModalOpen, setPreviewModalOpen] = React.useState(false);
  const [previewPayload, setPreviewPayload] = React.useState<EmailNotificationPayload | null>(null);
  const [emailConfigModalOpen, setEmailConfigModalOpen] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [toastState, setToastState] = React.useState<{ type: 'success' | 'warning' | 'error' | 'info'; message: string } | null>(null);
  const [selectedAuditLog, setSelectedAuditLog] = React.useState<AgreementLog | null>(null);
  const [postSavePrompt, setPostSavePrompt] = React.useState<{
    agreement: AgreementLog;
    payload: EmailNotificationPayload;
    recipients: string[];
    gmailComposeUrl?: string;
    mailtoUrl?: string;
  } | null>(null);

  const studentEmail = (student.studentEmail || student.email || '').trim().toLowerCase();
  const parentEmails = React.useMemo(() => extractValidEmails([
    student.parentEmails,
    (student as any).parentEmail,
    student.family?.email,
    (student.family as any)?.fatherEmail,
    (student.family as any)?.motherEmail,
    student.family?.fatherPhone?.includes('@') ? student.family.fatherPhone : null,
    student.family?.motherPhone?.includes('@') ? student.family.motherPhone : null
  ]), [student]);

  const effectiveParentEmails = React.useMemo(() => {
    if (!editingEmailsInline) return parentEmails;
    const draftValid = extractValidEmails(inlineParentEmailsText);
    return draftValid.length > 0 || inlineParentEmailsText.trim() === '' ? draftValid : parentEmails;
  }, [editingEmailsInline, inlineParentEmailsText, parentEmails]);

  const effectiveStudentEmail = React.useMemo(() => {
    if (!editingEmailsInline) return studentEmail;
    const draftValid = extractValidEmails(inlineStudentEmailText);
    return draftValid[0] || (inlineStudentEmailText.trim() === '' ? '' : studentEmail);
  }, [editingEmailsInline, inlineStudentEmailText, studentEmail]);

  const hasConfiguredEmails = Boolean(effectiveStudentEmail || effectiveParentEmails.length > 0);

  const todayStr = React.useMemo(() => new Date().toISOString().split('T')[0], []);

  // Sync webhook configuration from Firestore even if tutor never opened EmailConfigModal on this device
  React.useEffect(() => {
    syncWebhookConfigFromFirestore().catch(() => {});
  }, []);

  // Auto-enable parent/student toggles when emails become available on the student record
  const prevParentCountRef = React.useRef(parentEmails.length);
  React.useEffect(() => {
    if (prevParentCountRef.current === 0 && parentEmails.length > 0) {
      setNotifyParents(true);
    }
    prevParentCountRef.current = parentEmails.length;
  }, [parentEmails.length]);

  const prevStudentEmailRef = React.useRef(studentEmail);
  React.useEffect(() => {
    if (!prevStudentEmailRef.current && studentEmail) {
      setNotifyStudent(true);
    }
    prevStudentEmailRef.current = studentEmail;
  }, [studentEmail]);

  // Auto-dismiss toast
  React.useEffect(() => {
    if (!toastState) return;
    const timer = setTimeout(() => setToastState(null), 6000);
    return () => clearTimeout(timer);
  }, [toastState]);

  const openInlineEmailEditor = () => {
    setInlineParentEmailsText(parentEmails.join(', '));
    setInlineStudentEmailText(studentEmail);
    setEditingEmailsInline(true);
  };

  const handleSaveInlineEmails = async () => {
    const parsedParents = extractValidEmails(inlineParentEmailsText);
    const parsedStudent = extractValidEmails(inlineStudentEmailText)[0] || '';
    if (!onUpdateStudentEmails) {
      setEditingEmailsInline(false);
      return;
    }
    setSavingInlineEmails(true);
    try {
      await onUpdateStudentEmails({
        parentEmails: parsedParents,
        studentEmail: parsedStudent
      });
      if (parsedParents.length > 0) setNotifyParents(true);
      if (parsedStudent) setNotifyStudent(true);
      setEditingEmailsInline(false);
      setToastState({
        type: 'success',
        message: parsedParents.length > 0 || parsedStudent
          ? 'E-mails atualizados na ficha do aluno e vinculados ao envio!'
          : 'E-mails de contato limpos no cadastro do aluno.'
      });
    } catch (err) {
      console.error('Erro ao atualizar e-mails no perfil:', err);
      setToastState({
        type: 'error',
        message: 'Não foi possível atualizar os e-mails na ficha. Tente novamente.'
      });
    } finally {
      setSavingInlineEmails(false);
    }
  };

  // Filter activities with category 'Atividade' and deadline that has passed (< todayStr) and status is pending or unset
  const expiredPendingActivities = React.useMemo(() => {
    return agreements.filter(item => 
      item.category === 'Atividade' &&
      !!item.deadline &&
      item.deadline < todayStr &&
      (!item.status || item.status === 'Pendente') &&
      !dismissedExpiredIds.includes(item.id)
    );
  }, [agreements, todayStr, dismissedExpiredIds]);

  const currentExpiredItem = expiredPendingActivities[0] || null;

  const handleOpenPreview = () => {
    const tempLog: AgreementLog = {
      id: 'preview-temp',
      date: new Date(logDate + 'T12:00:00').toISOString(),
      category,
      content: content.trim() || '(Prévia do conteúdo do acompanhamento...)',
      type,
      deadline: (category === 'Atividade' || type === 'fazer') ? deadline : undefined,
      linkedToDo: type === 'ocorrencia' ? linkedToDo : undefined,
      linkedNotToDo: type === 'ocorrencia' ? linkedNotToDo : undefined,
    };
    const studentWithDraftEmails: Student = {
      ...student,
      studentEmail: effectiveStudentEmail || student.studentEmail,
      email: effectiveStudentEmail || student.email,
      parentEmails: effectiveParentEmails
    };
    const payload = generateTutoringEmailTemplate(
      studentWithDraftEmails,
      tempLog,
      nextSchedule || undefined,
      auth.currentUser?.email || undefined
    );
    payload.to = extractValidEmails([
      notifyStudent ? effectiveStudentEmail : null,
      notifyParents ? effectiveParentEmails : null
    ]);
    setPreviewPayload(payload);
    setSelectedAuditLog(null);
    setPreviewModalOpen(true);
  };

  const handleOpenAuditModal = (item: AgreementLog) => {
    const payload = generateTutoringEmailTemplate(
      student,
      item,
      nextSchedule || undefined,
      auth.currentUser?.email || undefined
    );
    const allKnownEmails = extractValidEmails([studentEmail, parentEmails]);
    payload.to = item.emailRecipients && item.emailRecipients.length > 0 
      ? item.emailRecipients 
      : allKnownEmails;
    setPreviewPayload(payload);
    setSelectedAuditLog(item);
    setPreviewModalOpen(true);
  };

  const resetForm = () => {
    setContent('');
    setLinkedToDo('');
    setLinkedNotToDo('');
    setDeadline('');
    setCategory('Geral');
    setType('registro');
    setFormErrors({});
    setEditingEmailsInline(false);
    setShowForm(false);
    if (parentEmails.length > 0) setNotifyParents(true);
    if (studentEmail) setNotifyStudent(true);
  };

  const handleSubmitCombinado = async () => {
    // 1. Validação de campos obrigatórios
    const errors: Record<string, string> = {};
    if (!content.trim()) {
      errors.content = 'A descrição do combinado ou registro é obrigatória.';
    }
    if (!logDate) {
      errors.logDate = 'A data do registro é obrigatória.';
    }
    
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      setToastState({
        type: 'warning',
        message: 'Por favor, preencha todos os campos obrigatórios antes de salvar.'
      });
      return;
    }
    setFormErrors({});

    setIsSubmitting(true);

    // 1.5 Se o tutor editou os e-mails inline antes de clicar em Salvar, persiste automaticamente na ficha
    let activeStudent = student;
    let currentStudentEmail = studentEmail;
    let currentParentEmails = parentEmails;

    if (editingEmailsInline) {
      const parsedParents = extractValidEmails(inlineParentEmailsText);
      const parsedStudent = extractValidEmails(inlineStudentEmailText)[0] || '';
      currentParentEmails = parsedParents;
      currentStudentEmail = parsedStudent;
      activeStudent = {
        ...student,
        parentEmails: parsedParents,
        studentEmail: parsedStudent || undefined,
        email: parsedStudent || undefined
      };
      if (onUpdateStudentEmails) {
        try {
          await onUpdateStudentEmails({
            parentEmails: parsedParents,
            studentEmail: parsedStudent
          });
        } catch (err) {
          console.warn('Falha ao salvar e-mails inline durante criação do combinado:', err);
        }
      }
      setEditingEmailsInline(false);
    }

    const anyRecipientConfigured = Boolean(currentStudentEmail || currentParentEmails.length > 0);

    // 2. Montar objeto com identificadores e metadados
    const selectedDate = new Date(logDate + 'T12:00:00');
    const newLog: Omit<AgreementLog, 'id'> = {
      studentId: student.id,
      date: selectedDate.toISOString(),
      category,
      content: content.trim(),
      type,
      createdAt: new Date().toISOString(),
      status: category === 'Atividade' ? 'Pendente' : (type === 'fazer' || type === 'nao-fazer' ? 'Ativo' : undefined)
    };

    if (category === 'Atividade') {
      if (deadline) newLog.deadline = deadline;
      newLog.status = 'Pendente';
    } else if (type === 'fazer' && deadline) {
      newLog.deadline = deadline;
    }

    if (type === 'ocorrencia') {
      if (linkedToDo.trim()) newLog.linkedToDo = linkedToDo.trim();
      if (linkedNotToDo.trim()) newLog.linkedNotToDo = linkedNotToDo.trim();
    }

    // 3. Preparação / Disparo da Notificação por E-mail
    let emailStatusFeedback: 'enviado' | 'sem_destinatario' | 'desativado' | 'falha' | 'pendente_disparo' = 'desativado';
    let emailRecipientCount = 0;
    let notifResultObj: any = null;

    // Respeita exatamente as caixas marcadas pelo tutor (quando o respectivo e-mail existe)
    const shouldNotifyParents = notifyParents && currentParentEmails.length > 0;
    const shouldNotifyStudent = notifyStudent && Boolean(currentStudentEmail);
    const hasSelectedRecipients = shouldNotifyParents || shouldNotifyStudent;

    if (notifyEmail && anyRecipientConfigured && hasSelectedRecipients) {
      try {
        const selectedRecipients = extractValidEmails([
          shouldNotifyStudent ? currentStudentEmail : null,
          shouldNotifyParents ? currentParentEmails : null
        ]);

        const notifResult = await sendTutoringFollowupNotification(activeStudent, newLog, {
          enabled: true,
          notifyStudent: shouldNotifyStudent,
          notifyParents: shouldNotifyParents,
          tutorEmail: auth.currentUser?.email || undefined,
          overrideRecipients: selectedRecipients
        });

        notifResultObj = notifResult;
        newLog.emailNotified = notifResult.deliveryStatus === 'enviado';
        newLog.emailSentAt = notifResult.sentAt;
        newLog.emailRecipients = notifResult.recipients;
        newLog.emailDeliveryStatus = notifResult.deliveryStatus;
        newLog.emailDeliveryMessage = notifResult.message;
        
        emailStatusFeedback = notifResult.deliveryStatus;
        emailRecipientCount = notifResult.recipients.length;
      } catch (emailErr) {
        console.warn('Falha no envio do e-mail de notificação:', emailErr);
        newLog.emailNotified = false;
        newLog.emailDeliveryStatus = 'falha';
        newLog.emailDeliveryMessage = emailErr instanceof Error ? emailErr.message : 'Falha na comunicação de e-mail';
        emailStatusFeedback = 'falha';
      }
    } else if (notifyEmail && !anyRecipientConfigured) {
      newLog.emailNotified = false;
      newLog.emailDeliveryStatus = 'sem_destinatario';
      newLog.emailDeliveryMessage = 'Nenhum e-mail de destino cadastrado';
      emailStatusFeedback = 'sem_destinatario';
    } else {
      newLog.emailNotified = false;
      newLog.emailDeliveryStatus = 'desativado';
      emailStatusFeedback = 'desativado';
    }

    // 4. Gravação Principal no Banco de Dados (Firestore)
    try {
      await onAdd(newLog);

      // Limpar formulário e fechar card
      resetForm();

      // Feedback visual e ações ao usuário
      if (emailStatusFeedback === 'enviado') {
        setToastState({
          type: 'success',
          message: `Combinado salvo com sucesso! E-mail de notificação disparado em segundo plano para ${emailRecipientCount} destinatário(s).`
        });
      } else if (emailStatusFeedback === 'pendente_disparo' && notifResultObj?.payload) {
        // Disparo via Gmail configurado como preferência automática?
        if (getAutoOpenGmailPref() && notifResultObj.gmailComposeUrl) {
          window.open(notifResultObj.gmailComposeUrl, '_blank');
        }

        setPostSavePrompt({
          agreement: newLog as any,
          payload: notifResultObj.payload,
          recipients: notifResultObj.recipients,
          gmailComposeUrl: notifResultObj.gmailComposeUrl,
          mailtoUrl: notifResultObj.mailtoUrl
        });

        setToastState({
          type: 'info',
          message: 'Combinado salvo com sucesso no histórico! Escolha abaixo o canal para envio do e-mail.'
        });
      } else if (emailStatusFeedback === 'falha') {
        setToastState({
          type: 'warning',
          message: 'Combinado salvo no histórico, porém o webhook de e-mail retornou erro. Você pode disparar via Gmail.'
        });
      } else if (emailStatusFeedback === 'sem_destinatario') {
        setToastState({
          type: 'info',
          message: 'Combinado salvo com sucesso! (Aviso: Nenhum e-mail cadastrado no perfil do aluno).'
        });
      } else {
        setToastState({
          type: 'success',
          message: 'Combinado registrado e salvo com sucesso no histórico!'
        });
      }
    } catch (dbErr) {
      console.error('Erro ao salvar combinado no banco de dados:', dbErr);
      setToastState({
        type: 'error',
        message: 'Erro ao registrar o combinado no banco de dados. Por favor, tente novamente.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) return null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden relative">
      {/* Toast Feedback */}
      <AnimatePresence>
        {toastState && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={cn(
              "absolute top-4 left-4 right-4 z-40 px-4 py-3 rounded-xl shadow-xl flex items-center justify-between gap-3 text-xs font-bold border",
              toastState.type === 'success' ? "bg-slate-900 dark:bg-slate-800 text-white border-slate-700" :
              toastState.type === 'warning' ? "bg-amber-900 text-white border-amber-700" :
              toastState.type === 'error' ? "bg-rose-900 text-white border-rose-700" :
              "bg-blue-900 text-white border-blue-700"
            )}
          >
            <div className="flex items-center gap-2">
              {toastState.type === 'success' ? (
                <Check size={16} className="text-emerald-400 shrink-0" />
              ) : toastState.type === 'warning' ? (
                <AlertTriangle size={16} className="text-amber-400 shrink-0" />
              ) : toastState.type === 'error' ? (
                <AlertCircle size={16} className="text-rose-400 shrink-0" />
              ) : (
                <Mail size={16} className="text-blue-400 shrink-0" />
              )}
              <span>{toastState.message}</span>
            </div>
            <button 
              onClick={() => setToastState(null)}
              className="text-slate-400 hover:text-white p-1"
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Email Preview Modal */}
      {previewModalOpen && previewPayload && (
        <EmailPreviewModal
          isOpen={previewModalOpen}
          payload={previewPayload}
          auditInfo={selectedAuditLog ? {
            emailNotified: selectedAuditLog.emailNotified,
            emailSentAt: selectedAuditLog.emailSentAt,
            emailRecipients: selectedAuditLog.emailRecipients,
            emailDeliveryStatus: selectedAuditLog.emailDeliveryStatus,
            emailDeliveryMessage: selectedAuditLog.emailDeliveryMessage,
          } : undefined}
          onClose={() => {
            setPreviewModalOpen(false);
            setPreviewPayload(null);
            setSelectedAuditLog(null);
          }}
          onReSend={async () => {
            if (selectedAuditLog) {
              const res = await sendTutoringFollowupNotification(student, selectedAuditLog, {
                enabled: true,
                notifyStudent: true,
                notifyParents: true,
                tutorEmail: auth.currentUser?.email || undefined,
                overrideRecipients: previewPayload.to
              });
              if (onUpdateAgreement) {
                onUpdateAgreement(selectedAuditLog.id, {
                  emailNotified: res.deliveryStatus === 'enviado',
                  emailSentAt: res.sentAt,
                  emailRecipients: res.recipients,
                  emailDeliveryStatus: res.deliveryStatus,
                  emailDeliveryMessage: res.message
                });
              }
              setToastState({
                type: 'success',
                message: `Disparo de notificação processado com sucesso para ${res.recipients.length} destinatário(s)!`
              });
            }
          }}
        />
      )}

      {/* Email Config Modal */}
      {emailConfigModalOpen && (
        <EmailConfigModal
          isOpen={emailConfigModalOpen}
          onClose={() => setEmailConfigModalOpen(false)}
        />
      )}

      {/* Pop-up de Verificação de Atividade com Prazo Expirado */}
      <AnimatePresence>
        {!isReadOnly && currentExpiredItem && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/70 dark:bg-slate-950/80 p-4 backdrop-blur-md">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: -20 }}
              className="bg-white dark:bg-slate-900 rounded-3xl p-8 max-w-lg w-full shadow-2xl border border-slate-200 dark:border-slate-800 relative overflow-hidden"
            >
              <div className="absolute top-0 left-0 right-0 h-3 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500" />
              
              <div className="flex items-center gap-4 mb-6 pt-2">
                <div className="w-14 h-14 bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
                  <Clock size={28} className="animate-pulse" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-600 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 px-2.5 py-1 rounded-full border border-amber-200 dark:border-amber-800/60">
                    Verificação de Prazo Expirado
                  </span>
                  <h3 className="text-xl font-black text-slate-800 dark:text-slate-100 tracking-tight mt-1">
                    Atividade Programada Concluída?
                  </h3>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/70 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700 mb-6 space-y-3">
                <div className="flex items-center justify-between text-[10px] font-black uppercase text-slate-400 dark:text-slate-500">
                  <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-extrabold">
                    <Calendar size={12} /> Prazo Programado: {safeFormatDate(currentExpiredItem.deadline + 'T12:00:00', "dd/MM/yyyy")}
                  </span>
                  <span className="bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-full font-bold">Atividade</span>
                </div>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-100 leading-relaxed">
                  "{currentExpiredItem.content}"
                </p>
              </div>

              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                A data programada para esta atividade de tutoria expirou. A atividade foi realizada pelo estudante?
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <button
                  onClick={() => {
                    if (onUpdateAgreement) {
                      onUpdateAgreement(currentExpiredItem.id, { status: 'Concluído' });
                    }
                  }}
                  className="flex items-center justify-center gap-2 py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-lg shadow-emerald-200 dark:shadow-none transition-all active:scale-95"
                >
                  <Check size={18} strokeWidth={3} />
                  SIM, FOI REALIZADA
                </button>
                
                <button
                  onClick={() => {
                    if (onUpdateAgreement) {
                      onUpdateAgreement(currentExpiredItem.id, { status: 'Em Atraso' });
                    }
                  }}
                  className="flex items-center justify-center gap-2 py-3.5 px-4 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-lg shadow-rose-200 dark:shadow-none transition-all active:scale-95"
                >
                  <AlertTriangle size={18} strokeWidth={3} />
                  NÃO (EM ATRASO)
                </button>
              </div>

              <button
                onClick={() => {
                  setDismissedExpiredIds(prev => [...prev, currentExpiredItem.id]);
                }}
                className="w-full text-center py-2.5 text-xs font-bold text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
              >
                Responder mais tarde
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="px-4 sm:px-8 py-5 sm:py-6 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/50 dark:bg-slate-800/40">
        <div>
          <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest flex items-center gap-2">
            <History size={18} className="text-blue-600 dark:text-blue-400" />
            Histórico de Combinados
          </h3>
          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-1">Registros arquivados por data</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button 
            type="button"
            onClick={() => setEmailConfigModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 min-h-[42px] py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
            title="Configurar envio automático de e-mails para estudantes e responsáveis"
          >
            <Settings2 size={14} className="text-blue-600 dark:text-blue-400" />
            <span className="hidden sm:inline">Configurar E-mail</span>
            {isAutoDispatchConfigured() ? (
              <span className="w-2 h-2 rounded-full bg-emerald-500" title="Disparo automático ativo" />
            ) : (
              <span className="w-2 h-2 rounded-full bg-amber-500" title="Disparo via Gmail 1-clique" />
            )}
          </button>

          {!isReadOnly && (
            <button 
              onClick={() => setShowForm(!showForm)}
              className="flex items-center gap-2 px-4 min-h-[42px] py-2 bg-blue-600 text-white rounded-xl text-xs font-black shadow-lg shadow-blue-100 dark:shadow-none transition-all active:scale-95 hover:bg-blue-700 cursor-pointer"
            >
              {showForm ? <X size={16} /> : <Plus size={16} />}
              {showForm ? 'FECHAR' : 'NOVO COMBINADO'}
            </button>
          )}
        </div>
      </div>

      {/* Post-Save Email Action Banner */}
      {postSavePrompt && (
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/50 dark:to-indigo-950/50 border-b border-blue-200 dark:border-blue-800/70 p-4 sm:p-6 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shrink-0">
                <Check size={20} strokeWidth={3} />
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-slate-100">
                  Combinado Registrado no Histórico com Sucesso!
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Destinatários prontos: <strong className="text-blue-900 dark:text-blue-300">{postSavePrompt.recipients.join(', ')}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPostSavePrompt(null)}
              className="self-end sm:self-center text-xs font-bold text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-white/60 dark:hover:bg-slate-800/70 transition-all"
              title="Fechar aviso"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {postSavePrompt.gmailComposeUrl && (
              <a
                href={postSavePrompt.gmailComposeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md shadow-rose-600/20 transition-all active:scale-95 cursor-pointer"
                title="Abrir o Gmail em nova aba com o e-mail completo pronto para envio"
                onClick={() => {
                  setToastState({
                    type: 'success',
                    message: 'Janela do Gmail aberta com o e-mail pré-preenchido! Revise e clique em Enviar.'
                  });
                }}
              >
                <Mail size={14} />
                <span>DISPARAR AGORA PELO GMAIL (1-CLIQUE)</span>
              </a>
            )}

            {postSavePrompt.mailtoUrl && (
              <a
                href={postSavePrompt.mailtoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
                title="Abrir no cliente de e-mail padrão do computador"
              >
                <ExternalLink size={14} />
                <span>Outlook / Mail</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(postSavePrompt.payload.text);
                setToastState({ type: 'success', message: 'Texto formatado do e-mail copiado com sucesso!' });
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <Copy size={14} />
              <span>Copiar Texto</span>
            </button>

            <button
              type="button"
              onClick={() => setEmailConfigModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-300 ml-auto cursor-pointer"
            >
              <Settings2 size={13} />
              <span>Configurar Disparo Automático</span>
            </button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {showForm && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden border-b border-slate-100 dark:border-slate-800 bg-blue-50/30 dark:bg-blue-950/20"
          >
            <div className="p-4 sm:p-8 space-y-5 sm:space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
                <div>
                  <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 block">
                    Data do Registro *
                  </label>
                  <input 
                    type="date"
                    value={logDate}
                    onChange={e => {
                      setLogDate(e.target.value);
                      if (formErrors.logDate) {
                        setFormErrors(prev => ({ ...prev, logDate: '' }));
                      }
                    }}
                    className={cn(
                      "w-full min-h-[46px] bg-white dark:bg-slate-800 border rounded-xl px-4 py-3 text-base sm:text-sm font-bold text-slate-700 dark:text-slate-100 outline-none transition-all",
                      formErrors.logDate ? "border-rose-400 focus:ring-4 focus:ring-rose-100 dark:focus:ring-rose-900/40" : "border-slate-200 dark:border-slate-700 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-300 dark:focus:border-blue-600"
                    )}
                  />
                  {formErrors.logDate && (
                    <p className="text-[10px] text-rose-600 dark:text-rose-400 font-bold mt-1.5 flex items-center gap-1">
                      <AlertCircle size={12} /> {formErrors.logDate}
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 block">Categoria</label>
                  <select 
                    value={category}
                    onChange={e => setCategory(e.target.value as any)}
                    className="w-full min-h-[46px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-base sm:text-sm font-bold text-slate-700 dark:text-slate-100 outline-none focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-300 dark:focus:border-blue-600 transition-all"
                  >
                    <option>Geral</option>
                    <option>Acadêmico</option>
                    <option>Atividade</option>
                    <option>Protagonismo</option>
                    <option>Educadores</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 block">Tipo</label>
                  <div className="flex flex-wrap gap-2">
                    <button 
                      type="button"
                      onClick={() => setType('registro')}
                      className={cn(
                        "flex-1 min-w-[120px] py-3 rounded-xl text-[10px] font-black uppercase transition-all ring-1",
                        type === 'registro' ? "bg-blue-600 text-white ring-blue-600 shadow-md shadow-blue-600/20" : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 ring-slate-200 dark:ring-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                      )}
                    >
                      1. Registro
                    </button>
                    <button 
                      type="button"
                      onClick={() => setType('ocorrencia')}
                      className={cn(
                        "flex-1 min-w-[120px] py-3 rounded-xl text-[10px] font-black uppercase transition-all ring-1",
                        type === 'ocorrencia' ? "bg-amber-600 text-white ring-amber-600 shadow-md shadow-amber-600/20" : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 ring-slate-200 dark:ring-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                      )}
                    >
                      1.1 Reg. Tutoria
                    </button>
                    <button 
                      type="button"
                      onClick={() => setType('fazer')}
                      className={cn(
                        "flex-1 min-w-[150px] py-3 px-2 rounded-xl text-[10px] font-black uppercase transition-all ring-1",
                        type === 'fazer' ? "bg-green-600 text-white ring-green-600 shadow-md shadow-green-600/20" : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 ring-slate-200 dark:ring-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                      )}
                    >
                      1.1.1 O que fazer (Combinado)
                    </button>
                    <button 
                      type="button"
                      onClick={() => setType('nao-fazer')}
                      className={cn(
                        "flex-1 min-w-[150px] py-3 px-2 rounded-xl text-[10px] font-black uppercase transition-all ring-1",
                        type === 'nao-fazer' ? "bg-red-600 text-white ring-red-600 shadow-md shadow-red-600/20" : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 ring-slate-200 dark:ring-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                      )}
                    >
                      1.1.1 O que NÃO fazer (Combinado)
                    </button>
                  </div>
                </div>
              </div>
              <div>
                <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-2 block">
                  1. Descrição do Registro / Combinado / Ocorrência *
                </label>
                <textarea 
                  value={content}
                  onChange={e => {
                    setContent(e.target.value);
                    if (formErrors.content) {
                      setFormErrors(prev => ({ ...prev, content: '' }));
                    }
                  }}
                  className={cn(
                    "w-full bg-white dark:bg-slate-800 border rounded-xl px-4 py-4 text-sm font-medium text-slate-700 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none transition-all min-h-[100px]",
                    formErrors.content ? "border-rose-400 focus:ring-4 focus:ring-rose-100 dark:focus:ring-rose-900/40" : "border-slate-200 dark:border-slate-700 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-300 dark:focus:border-blue-600"
                  )}
                  placeholder="Descreva detalhadamente o combinado acordado ou o registro da tutoria..."
                />
                {formErrors.content && (
                  <p className="text-[10px] text-rose-600 dark:text-rose-400 font-bold mt-1.5 flex items-center gap-1">
                    <AlertCircle size={12} /> {formErrors.content}
                  </p>
                )}
              </div>

              {(category === 'Atividade' || type === 'fazer') && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="bg-emerald-50/60 dark:bg-emerald-950/30 p-6 rounded-2xl border border-emerald-100/80 dark:border-emerald-900/60"
                >
                  <label className="text-[10px] font-black text-emerald-800 dark:text-emerald-300 uppercase tracking-widest mb-2 flex items-center gap-2">
                    <Calendar size={14} /> Prazo / Quando Fazer (Opcional)
                  </label>
                  <input 
                    type="date"
                    value={deadline}
                    onChange={e => setDeadline(e.target.value)}
                    className="w-full max-w-xs bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-800/70 rounded-xl px-4 py-3 text-sm font-bold text-slate-700 dark:text-slate-100 outline-none focus:ring-4 focus:ring-emerald-100 dark:focus:ring-emerald-900/40 focus:border-emerald-300 dark:focus:border-emerald-600 transition-all"
                  />
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold mt-1.5">
                    💡 Se preenchido, a data do prazo será anexada ao item em "16. O que fazer e quando fazer".
                  </p>
                </motion.div>
              )}

              {type === 'ocorrencia' && (
                <motion.div 
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6 bg-amber-50 dark:bg-amber-950/25 rounded-2xl border border-amber-100 dark:border-amber-900/60"
                >
                  <div>
                    <label className="text-[9px] font-black text-amber-700 dark:text-amber-300 uppercase tracking-widest mb-2 flex items-center gap-2">
                      <Check size={14} /> 1.1.1 O que fazer (Combinado)
                    </label>
                    <textarea 
                      value={linkedToDo}
                      onChange={e => setLinkedToDo(e.target.value)}
                      className="w-full bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-800/70 rounded-xl px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-4 focus:ring-amber-100 dark:focus:ring-amber-900/40 focus:border-amber-300 dark:focus:border-amber-600 transition-all min-h-[80px]"
                      placeholder="Ações positivas a serem tomadas..."
                    />
                  </div>
                  <div>
                    <label className="text-[9px] font-black text-red-700 dark:text-red-300 uppercase tracking-widest mb-2 flex items-center gap-2">
                      <X size={14} /> 1.1.1 O que NÃO fazer
                    </label>
                    <textarea 
                      value={linkedNotToDo}
                      onChange={e => setLinkedNotToDo(e.target.value)}
                      className="w-full bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800/70 rounded-xl px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:ring-4 focus:ring-red-100 dark:focus:ring-red-900/40 focus:border-red-300 dark:focus:border-red-600 transition-all min-h-[80px]"
                      placeholder="Comportamentos a evitar..."
                    />
                  </div>
                </motion.div>
              )}
              {/* Seção de Notificação Automática por E-mail */}
              <div className="bg-gradient-to-r from-blue-50/80 to-indigo-50/80 dark:from-blue-950/40 dark:to-indigo-950/40 p-5 rounded-2xl border border-blue-200/70 dark:border-blue-800/60 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <input 
                      type="checkbox"
                      checked={notifyEmail}
                      onChange={e => setNotifyEmail(e.target.checked)}
                      className="w-5 h-5 rounded-md text-blue-600 focus:ring-blue-500 border-slate-300 dark:border-slate-600 transition-all cursor-pointer"
                    />
                    <div>
                      <span className="text-xs font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                        <Mail size={15} className="text-blue-600 dark:text-blue-400" />
                        Notificar estudante e responsáveis por e-mail automaticamente
                      </span>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                        Dispara resumo formatado com os combinados e a data da próxima consulta.
                      </p>
                    </div>
                  </label>

                  <button
                    type="button"
                    onClick={handleOpenPreview}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all shadow-xs shrink-0 active:scale-95"
                  >
                    <FileText size={13} />
                    Visualizar Modelo de E-mail
                  </button>
                </div>

                {notifyEmail && (
                  <motion.div 
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    className="pt-3 border-t border-blue-200/50 dark:border-blue-800/50 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {/* Estudante */}
                      <label className={cn(
                        "flex items-start gap-2.5 p-3 rounded-xl border transition-all cursor-pointer select-none",
                        notifyStudent && effectiveStudentEmail ? "bg-white dark:bg-slate-800 border-blue-200 dark:border-blue-700 shadow-xs" : "bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800 text-slate-400 dark:text-slate-500"
                      )}>
                        <input 
                          type="checkbox"
                          checked={notifyStudent && Boolean(effectiveStudentEmail)}
                          onChange={e => setNotifyStudent(e.target.checked)}
                          disabled={!effectiveStudentEmail}
                          className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <p className="text-[11px] font-black text-slate-700 dark:text-slate-200">E-mail do Estudante</p>
                            {onUpdateStudentEmails && !editingEmailsInline && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openInlineEmailEditor();
                                }}
                                className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                              >
                                {effectiveStudentEmail ? 'Editar' : 'Cadastrar'}
                              </button>
                            )}
                          </div>
                          <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                            {effectiveStudentEmail || <span className="text-amber-600 dark:text-amber-400 italic">Não cadastrado</span>}
                          </p>
                        </div>
                      </label>

                      {/* Responsáveis */}
                      <label className={cn(
                        "flex items-start gap-2.5 p-3 rounded-xl border transition-all cursor-pointer select-none",
                        notifyParents && effectiveParentEmails.length > 0 ? "bg-emerald-50/50 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-800 shadow-xs" : "bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800 text-slate-400 dark:text-slate-500"
                      )}>
                        <input 
                          type="checkbox"
                          checked={notifyParents && effectiveParentEmails.length > 0}
                          onChange={e => setNotifyParents(e.target.checked)}
                          disabled={effectiveParentEmails.length === 0}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <p className="text-[11px] font-black text-slate-800 dark:text-slate-200">E-mails dos Responsáveis ({effectiveParentEmails.length})</p>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {effectiveParentEmails.length > 0 && notifyParents && (
                                <span className="text-[8px] font-black uppercase text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                                  Ativo
                                </span>
                              )}
                              {onUpdateStudentEmails && !editingEmailsInline && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    openInlineEmailEditor();
                                  }}
                                  className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {effectiveParentEmails.length > 0 ? 'Editar' : 'Cadastrar'}
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400 truncate mt-0.5" title={effectiveParentEmails.join(', ')}>
                            {effectiveParentEmails.length > 0 ? effectiveParentEmails.join(', ') : <span className="text-amber-600 dark:text-amber-400 italic">Nenhum cadastrado</span>}
                          </p>
                        </div>
                      </label>
                    </div>

                    {editingEmailsInline && (
                      <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-slate-900 p-3.5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-black text-slate-800 dark:text-slate-100">
                            Vincular / Atualizar E-mails na Ficha do Aluno
                          </p>
                          <button
                            type="button"
                            onClick={() => setEditingEmailsInline(false)}
                            className="text-[11px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                          >
                            Fechar
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                              E-mail do Estudante
                            </label>
                            <input
                              type="email"
                              value={inlineStudentEmailText}
                              onChange={e => setInlineStudentEmailText(e.target.value)}
                              placeholder="aluno@escola.sp.gov.br"
                              className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                              E-mails dos Responsáveis (separe por vírgula)
                            </label>
                            <input
                              type="text"
                              value={inlineParentEmailsText}
                              onChange={e => setInlineParentEmailsText(e.target.value)}
                              placeholder="mae@gmail.com, pai@gmail.com"
                              className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            Ao salvar, os endereços já ficam gravados em Dados Pessoais e ativos para o envio.
                          </span>
                          <button
                            type="button"
                            disabled={savingInlineEmails}
                            onClick={handleSaveInlineEmails}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-[11px] font-bold transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <Check size={13} />
                            <span>{savingInlineEmails ? 'Salvando...' : 'Salvar e Vincular E-mails'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {!hasConfiguredEmails && !editingEmailsInline && (
                      <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 p-2.5 rounded-xl border border-amber-200/60 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle size={14} className="shrink-0" />
                          Cadastre o e-mail do estudante ou dos responsáveis para ativar o envio ao salvar este combinado.
                        </span>
                        {onUpdateStudentEmails && (
                          <button
                            type="button"
                            onClick={openInlineEmailEditor}
                            className="px-2.5 py-1 rounded-lg bg-amber-200/80 dark:bg-amber-900/70 hover:bg-amber-300 dark:hover:bg-amber-800 text-amber-950 dark:text-amber-100 text-[10px] font-black cursor-pointer"
                          >
                            Cadastrar Agora
                          </button>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3 pt-4 border-t border-slate-200/60 dark:border-slate-800">
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={isSubmitting}
                  className="px-5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-all active:scale-95 disabled:opacity-50"
                >
                  CANCELAR
                </button>

                <button 
                  type="button"
                  onClick={handleSubmitCombinado}
                  disabled={isSubmitting}
                  className="px-8 py-3 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-xs font-black shadow-xl shadow-slate-900/10 dark:shadow-none transition-all active:scale-95 hover:bg-black dark:hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>SALVANDO COMBINADO...</span>
                    </>
                  ) : (
                    <>
                      <Check size={16} />
                      <span>SALVAR COMBINADO / REGISTRO</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="p-4 sm:p-8">
        <div className="space-y-4">
          {agreements.length === 0 ? (
            <div className="text-center py-12">
              <History size={32} className="mx-auto text-slate-200 dark:text-slate-700 mb-3" />
              <p className="text-sm font-medium text-slate-400 dark:text-slate-500 italic">Nenhum combinado arquivado ainda.</p>
            </div>
          ) : (
            agreements.map((item) => (
              <div key={item.id} className="group relative flex flex-col sm:flex-row sm:items-center gap-4 bg-slate-50 dark:bg-slate-800/60 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 transition-all hover:border-blue-200 dark:hover:border-blue-700 hover:shadow-md hover:shadow-blue-500/5">
                <div className="flex sm:flex-col items-center sm:items-start justify-between sm:justify-center gap-1 sm:w-32 shrink-0">
                  <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-tighter">
                    {format(new Date(item.date), "dd/MM/yyyy")}
                  </span>
                  <span className={cn(
                    "px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest",
                    item.category === 'Acadêmico' ? "bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300" : 
                    item.category === 'Atividade' ? "bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300" :
                    item.category === 'Protagonismo' ? "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300" :
                    item.category === 'Educadores' ? "bg-slate-700 dark:bg-slate-600 text-white" : "bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                  )}>
                    {item.category}
                  </span>
                </div>
                <div className="flex-1 pl-4 border-l-2 border-slate-200 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      {item.type === 'registro' ? (
                        <FileText size={14} className="text-blue-500 dark:text-blue-400" strokeWidth={3} />
                      ) : item.type === 'fazer' ? (
                        <Check size={14} className="text-green-500 dark:text-green-400" strokeWidth={3} />
                      ) : item.type === 'nao-fazer' ? (
                        <X size={14} className="text-red-500 dark:text-red-400" strokeWidth={3} />
                      ) : (
                        <AlertCircle size={14} className="text-amber-500 dark:text-amber-400" strokeWidth={3} />
                      )}
                      <span className={cn(
                        "text-[9px] font-black uppercase tracking-[0.1em]",
                        item.type === 'registro' ? "text-blue-600 dark:text-blue-400" :
                        item.type === 'fazer' ? "text-green-600 dark:text-green-400" : 
                        item.type === 'nao-fazer' ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"
                      )}>
                        {item.type === 'registro' ? '1. REGISTRO' :
                         item.type === 'ocorrencia' ? '1.1 REGISTRO DE TUTORIA' :
                         item.type === 'fazer' ? '1.1.1 O QUE FAZER' : '1.1.1 O QUE NÃO FAZER'}
                      </span>
                    </div>

                    {/* Email Notification Audit Badge */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {item.emailNotified || item.emailDeliveryStatus === 'enviado' ? (
                        <button
                          type="button"
                          onClick={() => handleOpenAuditModal(item)}
                          className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-lg text-[9px] font-black border border-emerald-200 dark:border-emerald-800/70 transition-all cursor-pointer"
                          title="Clique para ver o histórico e detalhes do e-mail enviado"
                        >
                          <Check size={11} strokeWidth={3} />
                          <span>E-mail Notificado</span>
                          {item.emailSentAt && (
                            <span className="text-[8px] font-medium opacity-80">
                              ({safeFormatDate(item.emailSentAt, "dd/MM HH:mm")})
                            </span>
                          )}
                        </button>
                      ) : item.emailDeliveryStatus === 'desativado' ? (
                        <span className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 px-2 py-0.5 rounded-lg text-[9px] font-bold">
                          🔕 Notificação desativada
                        </span>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenAuditModal(item)}
                            className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-700 dark:hover:text-blue-300 text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-lg text-[9px] font-bold transition-all border border-slate-200 dark:border-slate-700"
                            title="Visualizar modelo de e-mail / Configurar envio"
                          >
                            <Mail size={11} />
                            <span>Ver E-mail</span>
                          </button>
                          {(() => {
                            const p = generateTutoringEmailTemplate(
                              student,
                              item,
                              nextSchedule || undefined,
                              auth.currentUser?.email || undefined
                            );
                            p.to = item.emailRecipients && item.emailRecipients.length > 0
                              ? item.emailRecipients
                              : extractValidEmails([studentEmail, parentEmails]);
                            const gUrl = createGmailComposeLink(p);
                            return (
                              <a
                                href={gUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 px-2.5 py-1 rounded-lg text-[9px] font-black border border-rose-200 dark:border-rose-800/70 transition-all"
                                title="Disparar este combinado no Gmail em 1-clique"
                              >
                                <ExternalLink size={10} />
                                <span>Gmail</span>
                              </a>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200 leading-relaxed">{item.content}</p>
                  
                  {item.category === 'Atividade' && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/70">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.deadline && (
                          <span className="text-[10px] font-black text-indigo-700 dark:text-indigo-300 uppercase tracking-widest bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-800/60 px-2.5 py-1 rounded-lg flex items-center gap-1">
                            <Calendar size={12} /> Prazo: {safeFormatDate(item.deadline + 'T12:00:00', "dd/MM/yyyy")}
                          </span>
                        )}
                        
                        {item.status === 'Concluído' ? (
                          <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 flex items-center gap-1.5">
                            <Check size={12} strokeWidth={3} /> Concluído
                          </span>
                        ) : item.status === 'Em Atraso' ? (
                          <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 flex items-center gap-1.5">
                            <AlertTriangle size={12} strokeWidth={3} /> Em Atraso
                          </span>
                        ) : (
                          item.deadline && item.deadline < todayStr ? (
                            <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800/70 flex items-center gap-1.5 animate-pulse">
                              <Clock size={12} /> Prazo Expirado
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 flex items-center gap-1.5">
                              <Clock size={12} /> Em Andamento
                            </span>
                          )
                        )}
                      </div>

                      {!isReadOnly && onUpdateAgreement && (
                        <div className="flex items-center gap-1.5 ml-auto pt-1 sm:pt-0">
                          <button
                            type="button"
                            onClick={() => onUpdateAgreement(item.id, { 
                              status: item.status === 'Concluído' ? 'Pendente' : 'Concluído' 
                            })}
                            className={cn(
                              "px-2.5 py-1 rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 border cursor-pointer active:scale-95",
                              item.status === 'Concluído' 
                                ? "bg-emerald-600 text-white border-emerald-600 shadow-xs" 
                                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                            )}
                            title={item.status === 'Concluído' ? "Clique para reabrir (Pendente)" : "Marcar como concluído"}
                          >
                            <Check size={11} strokeWidth={3} /> Concluído
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateAgreement(item.id, { 
                              status: item.status === 'Em Atraso' ? 'Pendente' : 'Em Atraso' 
                            })}
                            className={cn(
                              "px-2.5 py-1 rounded-lg text-[9px] font-black uppercase transition-all flex items-center gap-1 border cursor-pointer active:scale-95",
                              item.status === 'Em Atraso' 
                                ? "bg-rose-600 text-white border-rose-600 shadow-xs" 
                                : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-rose-400 dark:hover:border-rose-500 hover:text-rose-700 dark:hover:text-rose-400"
                            )}
                            title={item.status === 'Em Atraso' ? "Clique para reabrir (Pendente)" : "Marcar como em atraso"}
                          >
                            <AlertTriangle size={11} strokeWidth={3} /> Em Atraso
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  
                  {item.type === 'ocorrencia' && (item.linkedToDo || item.linkedNotToDo) && (
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                      {item.linkedToDo && (
                        <div className="bg-green-50/50 dark:bg-green-950/30 p-3 rounded-xl border border-green-100 dark:border-green-900/60">
                          <p className="text-[8px] font-black text-green-700 dark:text-green-400 uppercase tracking-widest mb-1 flex items-center gap-1">
                            <Check size={10} /> O que fazer
                          </p>
                          <p className="text-xs font-bold text-slate-600 dark:text-slate-300 italic">"{item.linkedToDo}"</p>
                        </div>
                      )}
                      {item.linkedNotToDo && (
                        <div className="bg-red-50/50 dark:bg-red-950/30 p-3 rounded-xl border border-red-100 dark:border-red-900/60">
                          <p className="text-[8px] font-black text-red-700 dark:text-red-400 uppercase tracking-widest mb-1 flex items-center gap-1">
                            <X size={10} /> O que NÃO fazer
                          </p>
                          <p className="text-xs font-bold text-slate-600 dark:text-slate-300 italic">"{item.linkedNotToDo}"</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {!isReadOnly && (
                  <button 
                    onClick={() => onDelete(item.id)}
                    className="absolute top-4 right-4 sm:static sm:opacity-0 group-hover:opacity-100 p-2 text-slate-300 dark:text-slate-600 hover:text-red-500 dark:hover:text-red-400 transition-all"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

const ShareModal: React.FC<{ 
  studentId: string; 
  studentName: string; 
  tutorName: string; 
  parentEmails?: string[];
  onSendWhatsApp?: () => void;
  onClose: () => void 
}> = ({ studentId, studentName, tutorName, parentEmails = [], onSendWhatsApp, onClose }) => {
  const [copied, setCopied] = React.useState(false);
  const getShareUrl = () => {
    let origin = window.location.origin;
    // Auto-fix for AI Studio dev URLs
    if (origin.includes('-dev-')) {
      origin = origin.replace('-dev-', '-pre-');
    }
    // Ensure clean path and query
    const path = window.location.pathname.replace(/\/+$/, '');
    return `${origin}${path}/?family=${studentId}`;
  };
  const shareUrl = getShareUrl();

  const copyLink = () => {
    navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const sendEmail = () => {
    if (!parentEmails || parentEmails.length === 0) {
      alert("Nenhum e-mail de responsável cadastrado para este aluno. Adicione os e-mails na aba 'Dados Pessoais'.");
      return;
    }
    const subject = encodeURIComponent(`EduManage: Acesso ao Portal Familiar - ${studentName}`);
    const presentation = 
      `Olá,\n\n` +
      `Eu sou o professor(a) ${tutorName} e gostaria de compartilhar com vocês o acesso ao Portal Familiar do EduManage para o estudante ${studentName}.\n\n` +
      `O programa de tutoria em nossas escolas de tempo integral é uma metodologia de acompanhamento personalizado que foca no Projeto de Vida do estudante, incentivando o protagonismo juvenil, a autonomia e a excelência acadêmica.\n\n` +
      `Através deste portal, vocês poderão acompanhar em tempo real as evoluções da tutoria, combinados realizados e conquistas alcançadas.\n\n` +
      `🔗 LINK DE ACESSO: ${shareUrl}\n\n` +
      `Contamos com o seu acompanhamento para fortalecermos juntos a trajetória do estudante.\n\n` +
      `Atenciosamente,\n` +
      `${tutorName}\n` +
      `Sistema EduManage`;

    const mailtoUrl = `mailto:${parentEmails.join(',')}?subject=${subject}&body=${encodeURIComponent(presentation)}`;
    window.location.href = mailtoUrl;
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 dark:bg-slate-950/75 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800"
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-6 py-4 bg-slate-50/50 dark:bg-slate-800/50">
          <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest">Acesso Familiar</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 dark:text-slate-500 hover:bg-white dark:hover:bg-slate-800 hover:shadow-sm border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-all">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/60 rounded-2xl p-5">
            <h4 className="text-[10px] font-black text-blue-700 dark:text-blue-400 uppercase tracking-widest mb-3 flex items-center gap-2">
              <Zap size={14} /> O Programa de Tutoria
            </h4>
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-relaxed text-justify">
              O programa de tutoria orienta o aluno em sua trajetória acadêmica e pessoal. 
              O professor <span className="text-blue-700 dark:text-blue-400 font-black uppercase text-[10px]">{tutorName}</span> apoia o 
              <span className="text-blue-700 dark:text-blue-400 font-black uppercase text-[10px]"> Projeto de Vida</span>, incentivando o protagonismo e a excelência.
            </p>
          </div>

          <div className="flex flex-col items-center">
            <div className="mb-4 flex h-36 w-36 items-center justify-center rounded-2xl bg-slate-50 dark:bg-white border border-slate-100 dark:border-slate-700 p-3 shadow-inner">
              <QRCodeSVG value={shareUrl} size={120} />
            </div>
            
            <h3 className="text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight">{studentName}</h3>
            <p className="mt-1 text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-tight">
              Escaneie ou envie o link abaixo para a família
            </p>
          </div>

          <div className="space-y-3">
            <button
              onClick={copyLink}
              className={cn(
                "flex w-full items-center justify-center gap-2 rounded-xl py-3 text-[10px] font-black transition-all transform active:scale-95 cursor-pointer",
                copied 
                  ? "bg-emerald-500 text-white shadow-lg shadow-emerald-100 dark:shadow-none" 
                  : "bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-200 dark:hover:bg-blue-900/70"
              )}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'LINK COPIADO!' : 'COPIAR LINK DO PORTAL'}
            </button>

            {onSendWhatsApp && (
              <button
                type="button"
                onClick={onSendWhatsApp}
                className="flex w-full items-center justify-center gap-2 rounded-xl py-3.5 bg-emerald-600 text-white text-xs font-black shadow-lg shadow-emerald-100 dark:shadow-none hover:bg-emerald-700 transition-all transform active:scale-95 cursor-pointer"
              >
                <MessageCircle size={16} />
                ENVIAR LINK POR WHATSAPP
              </button>
            )}

            <button
              onClick={sendEmail}
              className="flex w-full items-center justify-center gap-2 rounded-xl py-4 bg-blue-600 text-white text-xs font-black shadow-lg shadow-blue-100 dark:shadow-none hover:bg-blue-700 transition-all transform active:scale-95 cursor-pointer"
            >
              <Mail size={16} />
              ENVIAR APRESENTAÇÃO POR E-MAIL
            </button>

            {parentEmails.length > 0 && (
              <p className="text-[8px] font-bold text-slate-400 dark:text-slate-500 text-center uppercase tracking-widest">
                Enviando para: {parentEmails.join(', ')}
              </p>
            )}
            
            <p className="text-[8px] font-medium text-slate-300 dark:text-slate-500 text-center italic">
              O link permite que a família acompanhe o Projeto de Vida
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
