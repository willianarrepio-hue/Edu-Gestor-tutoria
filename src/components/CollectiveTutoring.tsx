import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  collection, 
  doc,
  query,
  where,
  or
} from 'firebase/firestore';
import { db, auth, isStudentAssociatedWithUser } from '../lib/firebase';
import { useAccess } from '../contexts/AccessContext';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import {
  safeGetDocs,
  safeGetDoc,
  safeSetDoc,
  safeUpdateDoc,
  safeDeleteDoc,
  onSyncCompleted
} from '../lib/offlineSync';
import { Student, AgreementLog, AcademicAchievement } from '../types';
import { 
  Plus, 
  Search, 
  Trash2, 
  Calendar, 
  ChevronRight, 
  BookOpen, 
  Save, 
  User, 
  Sparkles, 
  AlertTriangle, 
  Trophy, 
  Check, 
  ChevronLeft,
  X,
  Ban
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { format } from 'date-fns';
import { isDateUnavailableForTutoring } from '../lib/spSchoolCalendarApi';

interface MeetingRow {
  value: string;
  ev1: string;
  ev2: string;
  ev3: string;
}

interface StudentRow {
  studentId: string;
  ev1: string;
  ev2: string;
  ev3: string;
}

interface TutoriaColetivaRecord {
  id: string;
  tutorEmail: string;
  tutorName: string;
  tema: string;
  dataEncontro: string;
  numeroEncontro: number;
  alunosIds: string[];
  objetivoEncontro: string;
  observacoes: string;
  registroGeral: string;
  pontosPositivos: MeetingRow[];
  pontosAtencao: MeetingRow[];
  estudantesDestaques: StudentRow[];
  estudantesAtencao: StudentRow[];
  acoesGerais: MeetingRow[];
  acoesIndividuais: StudentRow[];
  createdAt: string;
}

interface DelayedInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onChangeValue: (value: string) => void;
}

const DelayedInput: React.FC<DelayedInputProps> = ({ value, onChangeValue, ...props }) => {
  const [localValue, setLocalValue] = useState(value);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setLocalValue(val);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      onChangeValue(val);
    }, 200);
  };

  const handleBlur = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    onChangeValue(localValue);
  };

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  return <input {...props} value={localValue} onChange={handleChange} onBlur={handleBlur} />;
};

interface DelayedTextareaProps extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
  value: string;
  onChangeValue: (value: string) => void;
}

const DelayedTextarea: React.FC<DelayedTextareaProps> = ({ value, onChangeValue, ...props }) => {
  const [localValue, setLocalValue] = useState(value);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setLocalValue(val);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      onChangeValue(val);
    }, 200);
  };

  const handleBlur = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    onChangeValue(localValue);
  };

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  return <textarea {...props} value={localValue} onChange={handleChange} onBlur={handleBlur} />;
};

export const CollectiveTutoring: React.FC = () => {
  const { isMobileLayout } = useDeviceMode();
  const { userEmail: ctxEmail, currentUid, isGlobalCoordinator, hasGlobalReadAccess } = useAccess();
  const userEmail = ctxEmail || auth.currentUser?.email?.trim().toLowerCase() || '';
  const activeUid = currentUid || auth.currentUser?.uid || '';
  const tutorNamePrefill = auth.currentUser?.displayName || auth.currentUser?.email?.split('@')[0] || '';

  // App State
  const [students, setStudents] = useState<Student[]>([]);
  const [meetings, setMeetings] = useState<TutoriaColetivaRecord[]>([]);
  const [selectedMeeting, setSelectedMeeting] = useState<TutoriaColetivaRecord | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isNew, setIsNew] = useState(false);
  
  // Search and Loading filters
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [studentSearch, setStudentSearch] = useState('');

  // Form Fields State
  const [tema, setTema] = useState('');
  const [dataEncontro, setDataEncontro] = useState(new Date().toISOString().split('T')[0]);
  const [numeroEncontro, setNumeroEncontro] = useState<number>(1);
  const [alunosIds, setAlunosIds] = useState<string[]>([]);
  const [objetivoEncontro, setObjetivoEncontro] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [registroGeral, setRegistroGeral] = useState('');

  // Tables State
  const initialMeetingRows = (): MeetingRow[] => [
    { value: '', ev1: '', ev2: '', ev3: '' },
    { value: '', ev1: '', ev2: '', ev3: '' },
    { value: '', ev1: '', ev2: '', ev3: '' }
  ];

  const [pontosPositivos, setPontosPositivos] = useState<MeetingRow[]>(initialMeetingRows());
  const [pontosAtencao, setPontosAtencao] = useState<MeetingRow[]>(initialMeetingRows());
  const [destaqueIds, setDestaqueIds] = useState<string[]>([]);
  const [atencaoIds, setAtencaoIds] = useState<string[]>([]);
  const [acoesGerais, setAcoesGerais] = useState<MeetingRow[]>(initialMeetingRows());
  const [acaoIndividuaisIds, setAcaoIndividuaisIds] = useState<string[]>([]);

  // Error handling UI feedback
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error', text: string } | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Load Data & refresh after offline sync
  useEffect(() => {
    fetchData();
  }, [userEmail, activeUid, hasGlobalReadAccess]);

  useEffect(() => {
    return onSyncCompleted(() => {
      fetchData();
    });
  }, [userEmail, activeUid, hasGlobalReadAccess]);

  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Fetch visible students (all for Global Coordinator, or scoped to current tutor)
      let studentsSnapshot: any;
      if (hasGlobalReadAccess) {
        studentsSnapshot = await safeGetDocs(collection(db, 'students'));
      } else if (userEmail && activeUid) {
        studentsSnapshot = await safeGetDocs(
          query(
            collection(db, 'students'),
            or(
              where('tutorId', '==', activeUid),
              where('createdBy', '==', userEmail),
              where('tutorContact', '==', userEmail),
              where('approvedProfessors', 'array-contains', userEmail)
            )
          )
        );
      } else if (activeUid) {
        studentsSnapshot = await safeGetDocs(
          query(collection(db, 'students'), where('tutorId', '==', activeUid))
        );
      } else {
        studentsSnapshot = { docs: [] };
      }

      const fetchedStudents = studentsSnapshot.docs.map((doc: any) => ({ 
        id: doc.id, 
        ...doc.data() 
      } as Student));

      const myStudents = hasGlobalReadAccess
        ? fetchedStudents
        : fetchedStudents.filter((student: Student) =>
            isStudentAssociatedWithUser(student, userEmail, activeUid)
          );
      setStudents(myStudents);

      // 2. Fetch collective tutoring meetings (all read-only for Global Coordinator, or own tutorEmail)
      const meetingsQuery = hasGlobalReadAccess
        ? collection(db, 'collective_tutoring')
        : userEmail
          ? query(collection(db, 'collective_tutoring'), where('tutorEmail', '==', userEmail))
          : null;

      const meetingsSnapshot = meetingsQuery ? await safeGetDocs(meetingsQuery) : ({ docs: [] } as any);
      const fetchedMeetings = meetingsSnapshot.docs
        .map((doc: any) => ({ id: doc.id, ...doc.data() } as TutoriaColetivaRecord))
        .filter((m: TutoriaColetivaRecord) => hasGlobalReadAccess || m.tutorEmail?.trim().toLowerCase() === userEmail)
        .sort((a: TutoriaColetivaRecord, b: TutoriaColetivaRecord) => b.numeroEncontro - a.numeroEncontro);

      setMeetings(fetchedMeetings);
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Erro ao carregar dados do Firebase.');
    } finally {
      setLoading(false);
    }
  };

  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 5000);
  };

  // Safe names helper
  const getStudentName = (id: string) => {
    return students.find(s => s.id === id)?.name || id;
  };

  // Auto-numbered encounter sequence generator
  const computeNextMeetingNumber = () => {
    if (meetings.length === 0) return 1;
    const nums = meetings.map(m => m.numeroEncontro);
    return Math.max(...nums) + 1;
  };

  // Handle Create New Click
  const handleNewMeeting = () => {
    if (isGlobalCoordinator) return;
    setIsNew(true);
    setIsEditing(true);
    setSelectedMeeting(null);

    // Reset Form Fields
    setTema('');
    setDataEncontro(new Date().toISOString().split('T')[0]);
    setNumeroEncontro(computeNextMeetingNumber());
    setAlunosIds([]);
    setObjetivoEncontro('');
    setObservacoes('');
    setRegistroGeral('');

    // Reset Grid Tables
    setPontosPositivos(initialMeetingRows());
    setPontosAtencao(initialMeetingRows());
    setDestaqueIds([]);
    setAtencaoIds([]);
    setAcoesGerais(initialMeetingRows());
    setAcaoIndividuaisIds([]);
  };

  // View specific meeting
  const handleSelectMeeting = (meeting: TutoriaColetivaRecord) => {
    setSelectedMeeting(meeting);
    setIsEditing(false);
    setIsNew(false);

    // Hydrate form states
    setTema(meeting.tema || '');
    setDataEncontro(meeting.dataEncontro || '');
    setNumeroEncontro(meeting.numeroEncontro || 1);
    setAlunosIds(meeting.alunosIds || []);
    setObjetivoEncontro(meeting.objetivoEncontro || '');
    setObservacoes(meeting.observacoes || '');
    setRegistroGeral(meeting.registroGeral || '');

    setPontosPositivos(meeting.pontosPositivos?.length ? meeting.pontosPositivos : initialMeetingRows());
    setPontosAtencao(meeting.pontosAtencao?.length ? meeting.pontosAtencao : initialMeetingRows());
    
    const destIds = (meeting.estudantesDestaques || []).map(r => r.studentId).filter(Boolean);
    const atnIds = (meeting.estudantesAtencao || []).map(r => r.studentId).filter(Boolean);
    setDestaqueIds(destIds);
    setAtencaoIds(atnIds);

    setAcoesGerais(meeting.acoesGerais?.length ? meeting.acoesGerais : initialMeetingRows());
    
    const acaoIds = (meeting.acoesIndividuais || []).map(r => r.studentId).filter(Boolean);
    setAcaoIndividuaisIds(acaoIds);
  };

  // Save changes and trigger cascade updates
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGlobalCoordinator) return;
    if (!tema.trim()) {
      showFeedback('error', 'O tema da Tutoria Coletiva é obrigatório.');
      return;
    }
    if (alunosIds.length === 0) {
      showFeedback('error', 'Selecione pelo menos um estudante presente.');
      return;
    }

    // Validação de Feriados e Recessos do Calendário Escolar SP
    const dateAvail = isDateUnavailableForTutoring(dataEncontro);
    if (dateAvail.unavailable) {
      showFeedback('error', `Data indisponível para registros: ${dateAvail.reason}. O Calendário Escolar SP bloqueia encontros em feriados e finais de semana.`);
      return;
    }

    setSubmitting(true);
    const meetId = selectedMeeting?.id || `coletiva-${Date.now()}`;

    const recordPayload: TutoriaColetivaRecord = {
      id: meetId,
      tutorEmail: userEmail,
      tutorName: tutorNamePrefill,
      tema: tema.trim(),
      dataEncontro,
      numeroEncontro,
      alunosIds,
      objetivoEncontro: objetivoEncontro.trim(),
      observacoes: observacoes.trim(),
      registroGeral: registroGeral.trim(),
      pontosPositivos,
      pontosAtencao,
      estudantesDestaques: destaqueIds.map(id => ({ studentId: id, ev1: 'Participação exemplar na Tutoria Coletiva.', ev2: '', ev3: '' })),
      estudantesAtencao: atencaoIds.map(id => ({ studentId: id, ev1: 'Pontos de atenção assinalados na tutoria.', ev2: '', ev3: '' })),
      acoesGerais,
      acoesIndividuais: acaoIndividuaisIds.map(id => ({ studentId: id, ev1: 'Combinado individual definido nesta tutoria.', ev2: '', ev3: '' })),
      createdAt: selectedMeeting?.createdAt || new Date().toISOString()
    };

    try {
      // 1. Save main meeting record
      const mainRes = await safeSetDoc(
        doc(db, 'collective_tutoring', meetId),
        recordPayload,
        undefined,
        `Tutoria Coletiva Nº ${numeroEncontro}`
      );

      // 2. Cascade integration to individual students:
      const studentsToSync = Array.from(new Set([...alunosIds, ...(selectedMeeting?.alunosIds || [])]));

      for (const studentId of studentsToSync) {
        const isPresent = alunosIds.includes(studentId);

        const agDocRef = doc(db, `students/${studentId}/agreements/history`);
        const agSnapshot = await safeGetDoc(agDocRef);
        let agList: AgreementLog[] = [];
        
        if (agSnapshot.exists()) {
          agList = (agSnapshot.data()?.list || []) as AgreementLog[];
        }

        agList = agList.filter(item => !item.id.startsWith(`coletiva-${meetId}`));

        if (isPresent) {
          const mainMeetingLog: AgreementLog = {
            id: `coletiva-${meetId}-general`,
            date: dataEncontro,
            category: 'Geral',
            type: 'registro',
            content: `Tutoria Coletiva Nº ${numeroEncontro} - Tema: ${tema.trim()}. Objetivo: ${objetivoEncontro.trim()}`
          };

          const isActionSpecified = acaoIndividuaisIds.includes(studentId);
          const studentSpecificLogs: AgreementLog[] = isActionSpecified ? [{
            id: `coletiva-${meetId}-action-0`,
            date: dataEncontro,
            category: 'Geral',
            type: 'fazer',
            content: `Combinado individual da Tutoria Coletiva Nº ${numeroEncontro}: Evidência/Constatação: Combinado individual definido nesta tutoria.`
          }] : [];

          agList = [mainMeetingLog, ...studentSpecificLogs, ...agList];
        }

        await safeSetDoc(agDocRef, { list: agList }, { merge: true }, `Combinados Coletiva Nº ${numeroEncontro}`);

        const acadDocRef = doc(db, `students/${studentId}/academic/current`);
        const acadSnapshot = await safeGetDoc(acadDocRef);
        let achievements: AcademicAchievement[] = [];
        let otherAcademicFields = {};

        if (acadSnapshot.exists()) {
          const acadData = acadSnapshot.data() || {};
          achievements = (acadData.achievements || []) as AcademicAchievement[];
          otherAcademicFields = { ...acadData };
        }

        achievements = achievements.filter(ach => !ach.id.startsWith(`coletiva-destaque-${meetId}`));

        if (isPresent) {
          const isHighlighted = destaqueIds.includes(studentId);
          if (isHighlighted) {
            const highlightLog: AcademicAchievement = {
              id: `coletiva-destaque-${meetId}-0`,
              type: 'destaque',
              title: `Destaque na Tutoria Coletiva Nº ${numeroEncontro}`,
              description: `Apresentou excelente desempenho e comprometimento na Tutoria Coletiva do dia ${format(new Date(dataEncontro + 'T12:00:00'), 'dd/MM/yyyy')}.`,
              date: dataEncontro
            };
            achievements = [highlightLog, ...achievements];
          }
        }

        await safeSetDoc(
          acadDocRef,
          { ...otherAcademicFields, achievements, updatedAt: new Date().toISOString() },
          { merge: true },
          `Destaque Coletiva Nº ${numeroEncontro}`
        );
      }

      showFeedback(
        'success',
        mainRes.queuedOffline
          ? `A Tutoria Coletiva Nº ${numeroEncontro} foi salva localmente (off-line) e será sincronizada automaticamente ao conectar.`
          : `A Tutoria Coletiva Nº ${numeroEncontro} foi salva e os históricos dos estudantes integrados com sucesso.`
      );
      setIsEditing(false);
      setIsNew(false);
      fetchData();
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Ocorreu um erro ao salvar o registro no Firestore.');
    } finally {
      setSubmitting(false);
    }
  };

  // Delete collective tutoring session and trigger cleanup & renumbering
  const handleDelete = async (meetId: string) => {
    if (isGlobalCoordinator) return;
    try {
      const meetToDelete = meetings.find(m => m.id === meetId);
      if (!meetToDelete) return;

      setLoading(true);

      // 1. Cascading deletion cleanup on individual students:
      // Clean up agreements and achievements for all associated student participants
      for (const studentId of meetToDelete.alunosIds) {
        const agDocRef = doc(db, `students/${studentId}/agreements/history`);
        const agSnapshot = await safeGetDoc(agDocRef);
        if (agSnapshot.exists()) {
          const agList = (agSnapshot.data()?.list || []) as AgreementLog[];
          const cleanedList = agList.filter(item => !item.id.startsWith(`coletiva-${meetId}`));
          await safeSetDoc(agDocRef, { list: cleanedList }, { merge: true }, 'Limpeza de combinados coletivos');
        }

        const acadDocRef = doc(db, `students/${studentId}/academic/current`);
        const acadSnapshot = await safeGetDoc(acadDocRef);
        if (acadSnapshot.exists()) {
          const acadData = acadSnapshot.data() || {};
          const achievements = (acadData.achievements || []) as AcademicAchievement[];
          const cleanedAchievements = achievements.filter(ach => !ach.id.startsWith(`coletiva-destaque-${meetId}`));
          await safeSetDoc(
            acadDocRef,
            { ...acadData, achievements: cleanedAchievements, updatedAt: new Date().toISOString() },
            { merge: true },
            'Limpeza de destaques coletivos'
          );
        }
      }

      // 2. Delete main meeting record
      await safeDeleteDoc(doc(db, 'collective_tutoring', meetId), 'Exclusão de Tutoria Coletiva');

      // 3. Sequential numbering reorganization cascade
      const meetingsSnapshot = userEmail
        ? await safeGetDocs(query(collection(db, 'collective_tutoring'), where('tutorEmail', '==', userEmail)))
        : ({ docs: [] } as any);
      const remainingMeetings = meetingsSnapshot.docs
        .map((doc: any) => ({ id: doc.id, ...doc.data() } as TutoriaColetivaRecord))
        .filter((m: TutoriaColetivaRecord) => m.tutorEmail?.trim().toLowerCase() === userEmail && m.id !== meetId)
        .sort((a: TutoriaColetivaRecord, b: TutoriaColetivaRecord) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()); // oldest to newest

      // Renumber chronologically: 1, 2, 3...
      for (let index = 0; index < remainingMeetings.length; index++) {
        const correctNumber = index + 1;
        const targetMeet = remainingMeetings[index];
        if (targetMeet.numeroEncontro !== correctNumber) {
          await safeUpdateDoc(
            doc(db, 'collective_tutoring', targetMeet.id),
            { numeroEncontro: correctNumber },
            'Reordenação de Tutoria Coletiva'
          );

          for (const sId of targetMeet.alunosIds) {
            const agRef = doc(db, `students/${sId}/agreements/history`);
            const agSnap = await safeGetDoc(agRef);
            if (agSnap.exists()) {
              const list = (agSnap.data()?.list || []) as AgreementLog[];
              const updatedList = list.map(item => {
                if (item.id.startsWith(`coletiva-${targetMeet.id}`)) {
                  return {
                    ...item,
                    content: item.content.replace(/Nº \d+/g, `Nº ${correctNumber}`).replace(/nº \d+/g, `nº ${correctNumber}`)
                  };
                }
                return item;
              });
              await safeSetDoc(agRef, { list: updatedList }, { merge: true }, 'Atualização numeração combinados');
            }

            const acadRef = doc(db, `students/${sId}/academic/current`);
            const acadSnap = await safeGetDoc(acadRef);
            if (acadSnap.exists()) {
              const data = acadSnap.data() || {};
              const achievements = (data.achievements || []) as AcademicAchievement[];
              const updatedAchievements = achievements.map(ach => {
                if (ach.id.startsWith(`coletiva-destaque-${targetMeet.id}`)) {
                  return {
                    ...ach,
                    title: `Destaque na Tutoria Coletiva Nº ${correctNumber}`
                  };
                }
                return ach;
              });
              await safeSetDoc(
                acadRef,
                { ...data, achievements: updatedAchievements },
                { merge: true },
                'Atualização numeração destaques'
              );
            }
          }
        }
      }

      showFeedback('success', 'A Tutoria Coletiva foi excluída, as referências nos alunos apagadas e o sequencial numérico reordenado.');
      setSelectedMeeting(null);
      setDeleteConfirmId(null);
      setIsEditing(false);
      fetchData();
    } catch (e) {
      console.error(e);
      showFeedback('error', 'Ocorreu um erro ao excluir o registro.');
    }
  };

  // Local helper to update standard meeting rows
  const updateMeetingRow = (
    setter: React.Dispatch<React.SetStateAction<MeetingRow[]>>, 
    idx: number, 
    field: keyof MeetingRow, 
    value: string
  ) => {
    setter(prev => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [field]: value };
      return copy;
    });
  };

  // Local helper to update student row selectors
  const updateStudentRow = (
    setter: React.Dispatch<React.SetStateAction<StudentRow[]>>, 
    idx: number, 
    field: keyof StudentRow, 
    value: string
  ) => {
    setter(prev => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], [field]: value };
      return copy;
    });
  };

  const toggleDestaque = (studentId: string) => {
    setDestaqueIds(prev => {
      if (prev.includes(studentId)) {
        return prev.filter(id => id !== studentId);
      } else {
        setAtencaoIds(curr => curr.filter(id => id !== studentId));
        return [...prev, studentId];
      }
    });
  };

  const toggleAtencao = (studentId: string) => {
    setAtencaoIds(prev => {
      if (prev.includes(studentId)) {
        return prev.filter(id => id !== studentId);
      } else {
        setDestaqueIds(curr => curr.filter(id => id !== studentId));
        return [...prev, studentId];
      }
    });
  };

  const toggleAcaoIndividual = (studentId: string) => {
    setAcaoIndividuaisIds(prev => {
      if (prev.includes(studentId)) {
        return prev.filter(id => id !== studentId);
      } else {
        return [...prev, studentId];
      }
    });
  };

  // Filter students showing in multi-select tutorado list
  const filteredTutorados = students.filter(student => 
    student.name.toLowerCase().includes(studentSearch.toLowerCase()) ||
    student.class.toLowerCase().includes(studentSearch.toLowerCase())
  );

  // Toggle student in group meeting
  const toggleStudentSelection = (studentId: string) => {
    setAlunosIds(prev => {
      if (prev.includes(studentId)) {
        // remove student, also reset their selectors inside student rows
        const cleaned = prev.filter(id => id !== studentId);
        setDestaqueIds(ids => ids.filter(id => id !== studentId));
        setAtencaoIds(ids => ids.filter(id => id !== studentId));
        setAcaoIndividuaisIds(ids => ids.filter(id => id !== studentId));
        return cleaned;
      } else {
        return [...prev, studentId];
      }
    });
  };

  // Filter the list of registered meetings for easy exploration
  const filteredMeetings = meetings.filter(meet => 
    meet.tema.toLowerCase().includes(searchTerm.toLowerCase()) ||
    meet.numeroEncontro.toString() === searchTerm ||
    meet.dataEncontro.includes(searchTerm)
  );

  const showDetailOnMobile = isEditing || Boolean(selectedMeeting);

  return (
    <div className="flex flex-1 flex-col h-full bg-slate-50 dark:bg-slate-950 overflow-hidden" id="collective-tutoring-root">
      {/* Header Panel */}
      <header className={cn(
        "flex justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs shrink-0",
        isMobileLayout ? "flex-col items-stretch p-4" : "flex-col sm:flex-row items-start sm:items-center sm:gap-4 p-4 sm:p-6"
      )}>
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100 tracking-tight flex items-center gap-2.5 sm:gap-3">
            <BookOpen size={22} className="text-emerald-600 dark:text-emerald-400" />
            Tutoria Coletiva
          </h2>
          <p className="text-[10px] sm:text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mt-0.5 sm:mt-1">
            Encontros Coletivos • Registro de Grupo e Desdobramentos
          </p>
        </div>
        <div className={cn("flex items-center gap-2", isMobileLayout ? "w-full" : "w-full sm:w-auto")}>
          {isGlobalCoordinator ? (
            <span className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-3 py-1.5 text-xs font-bold text-blue-800 dark:text-blue-300">
              Equipe Gestora · Somente Leitura
            </span>
          ) : (
            <button 
              onClick={handleNewMeeting}
              className={cn(
                "flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 font-bold text-slate-50 px-4 rounded-xl shadow-md shadow-emerald-100 dark:shadow-none transition-all text-xs sm:text-sm cursor-pointer",
                isMobileLayout ? "w-full min-h-[44px]" : "flex-1 sm:flex-none py-2 sm:px-5 sm:py-2.5"
              )}
            >
              <Plus size={16} />
              Novo Registro
            </button>
          )}
        </div>
      </header>

      {/* Floating Alerts Container */}
      <AnimatePresence>
        {feedback && (
          <motion.div 
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-6 right-6 z-50 p-4 rounded-xl shadow-xl flex items-center gap-3 border ${
              feedback.type === 'success' 
                ? 'bg-emerald-50 dark:bg-emerald-950/90 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800' 
                : 'bg-rose-50 dark:bg-rose-950/90 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
            }`}
          >
            {feedback.type === 'success' ? <Check size={18} /> : <AlertTriangle size={18} />}
            <span className="text-xs font-extrabold">{feedback.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-1 overflow-hidden">
        {/* Left column - History of sessions list */}
        <div className={cn(
          "border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col shrink-0 overflow-hidden",
          isMobileLayout
            ? showDetailOnMobile
              ? "hidden"
              : "flex w-full"
            : "flex w-80"
        )}>
          <div className="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800">
            <div className="relative">
              <input 
                type="text" 
                placeholder="Pesquisar encontro..." 
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 text-base sm:text-xs font-medium pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 rounded-xl focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none transition-colors"
              />
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" size={14} />
            </div>
          </div>

          <div className={cn("flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 overscroll-contain", isMobileLayout ? "pb-6" : "pb-24")}>
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map(i => (
                  <div key={i} className="h-20 bg-slate-50 dark:bg-slate-800 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : filteredMeetings.length === 0 ? (
              <div className="text-center py-12 text-slate-400 dark:text-slate-500">
                <BookOpen size={36} className="mx-auto mb-3 opacity-10 text-slate-600 dark:text-slate-400" />
                <p className="text-xs font-bold uppercase italic">Nenhum encontro registrado</p>
              </div>
            ) : (
              filteredMeetings.map((meet) => {
                const isSelected = selectedMeeting?.id === meet.id;
                return (
                  <div 
                    key={meet.id}
                    onClick={() => handleSelectMeeting(meet)}
                    className={cn(
                      "p-4 rounded-2xl border transition-all duration-300 cursor-pointer text-left relative group min-h-[68px]",
                      isSelected 
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-700 shadow-md shadow-emerald-50 dark:shadow-none' 
                        : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 hover:bg-white dark:hover:bg-slate-800 hover:shadow-sm'
                    )}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 rounded-lg">
                        Encontro #{meet.numeroEncontro}
                      </span>
                      <time className="text-[10px] font-bold text-slate-400 dark:text-slate-500">
                        {meet.dataEncontro ? format(new Date(meet.dataEncontro + 'T12:00:00'), 'dd/MM/yyyy') : ''}
                      </time>
                    </div>
                    <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate pr-8">{meet.tema}</h4>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold mt-1 max-w-[230px] truncate pr-8">
                      Tutorados: {meet.alunosIds.map(id => getStudentName(id)).join(', ')}
                    </p>

                    {/* Quick delete indicator */}
                    {!isGlobalCoordinator && (
                      <button 
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteConfirmId(meet.id);
                        }}
                        className={cn(
                          "absolute right-2.5 bottom-2.5 min-h-[36px] min-w-[36px] flex items-center justify-center p-1.5 text-slate-300 dark:text-slate-600 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg transition-all cursor-pointer",
                          isMobileLayout ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                        )}
                        title="Excluir registro"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right column - Full screen Spreadsheet Workspace */}
        <div className={cn(
          "flex-1 flex-col overflow-y-auto bg-slate-100 dark:bg-slate-950 overscroll-contain",
          isMobileLayout
            ? showDetailOnMobile
              ? "flex p-3 pb-8"
              : "hidden"
            : "flex p-3 sm:p-6 pb-28"
        )}>
          <AnimatePresence mode="wait">
            {/* Delete Confirmation Box */}
            {deleteConfirmId && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-slate-900/60 dark:bg-black/75 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
              >
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border border-slate-100 dark:border-slate-800 text-center">
                  <div className="w-16 h-16 bg-rose-50 dark:bg-rose-950/60 rounded-2xl flex items-center justify-center text-rose-600 dark:text-rose-400 mx-auto mb-6">
                    <Trash2 size={28} />
                  </div>
                  <h3 className="text-lg font-black text-slate-800 dark:text-slate-100 mb-2">Excluir Tutoria Coletiva?</h3>
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-6">
                    Esta ação é irrevogável. Todos os históricos de combinados e conquistas acadêmicas vinculados a esse encontro serão removidos de todos os alunos participantes. O número de sequência dos encontros será atualizado em cascata.
                  </p>
                  <div className={cn("flex gap-3", isMobileLayout && "flex-col-reverse")}>
                    <button 
                      type="button"
                      onClick={() => setDeleteConfirmId(null)}
                      className="flex-1 min-h-[44px] py-3 text-xs font-bold text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                    >
                      Voltar
                    </button>
                    <button 
                      type="button"
                      onClick={() => handleDelete(deleteConfirmId)}
                      className="flex-1 min-h-[44px] py-3 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-lg shadow-rose-100 dark:shadow-none transition-colors cursor-pointer"
                    >
                      Excluir
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {!isEditing && !selectedMeeting ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-12">
                <div className="w-20 h-20 bg-emerald-50 dark:bg-emerald-950/50 rounded-3xl flex items-center justify-center text-emerald-500 dark:text-emerald-400 mb-6">
                  <BookOpen size={40} />
                </div>
                <h3 className="text-lg font-black text-slate-700 dark:text-slate-200">Painel de Tutoria Coletiva</h3>
                <p className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest max-w-sm mt-2 leading-relaxed">
                  {isGlobalCoordinator
                    ? 'Selecione um registro na barra lateral esquerda para visualizar a ata do encontro.'
                    : 'Selecione um registro na barra lateral esquerda ou clique em "Novo Registro" para preencher a ata do encontro.'}
                </p>
                {!isGlobalCoordinator && (
                  <button 
                    onClick={handleNewMeeting}
                    className="mt-6 flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs transition-transform hover:scale-105 shadow-md cursor-pointer"
                  >
                    <Plus size={14} /> Novo Registro
                  </button>
                )}
              </div>
            ) : (
              <motion.div 
                key={isNew ? 'new' : selectedMeeting?.id}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="w-full max-w-6xl mx-auto space-y-4 sm:space-y-6"
              >
                {/* Back / Mode actions panel */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button 
                    type="button"
                    onClick={() => {
                      setIsEditing(false);
                      setIsNew(false);
                      setSelectedMeeting(null);
                    }}
                    className="min-h-[44px] sm:min-h-0 flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-900 sm:bg-transparent dark:sm:bg-transparent border sm:border-transparent border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl sm:rounded-lg text-xs font-bold transition-colors cursor-pointer"
                  >
                    <ChevronLeft size={16} /> Voltar aos Encontros
                  </button>

                  <div className="flex flex-wrap gap-2">
                    {!isEditing && selectedMeeting && !isGlobalCoordinator && (
                      <>
                        <button 
                          type="button"
                          onClick={() => setIsEditing(true)}
                          className="min-h-[44px] sm:min-h-0 px-4 py-2 bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 dark:hover:bg-slate-600 text-white text-xs font-bold rounded-xl transition-transform hover:scale-105 cursor-pointer"
                        >
                          Editar Registro
                        </button>
                        <button 
                          type="button"
                          onClick={() => setDeleteConfirmId(selectedMeeting.id)}
                          className="min-h-[44px] sm:min-h-0 px-4 py-2 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs font-bold rounded-xl transition-colors cursor-pointer"
                        >
                          Excluir
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Spreadsheet Design Wrapper */}
                <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-300 dark:border-slate-700 shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100">
                  {/* Green Title block */}
                  <div className="bg-emerald-700 dark:bg-emerald-800 text-slate-50 px-4 sm:px-6 py-4 text-center border-b border-emerald-800 dark:border-emerald-900 font-bold text-base sm:text-lg uppercase tracking-wider">
                    Tutoria Coletiva
                  </div>

                  {/* Header spreadsheet row with inputs */}
                  <div className={cn("grid border-b border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50", isMobileLayout ? "grid-cols-1 divide-y divide-slate-200 dark:divide-slate-700" : "grid-cols-1 md:grid-cols-2")}>
                    <div className={cn("p-4 flex", isMobileLayout ? "flex-col items-stretch gap-1.5" : "border-r border-slate-300 dark:border-slate-700 items-center gap-3")}>
                      <span className={cn("font-extrabold text-xs uppercase text-slate-500 dark:text-slate-400", !isMobileLayout && "w-28 shrink-0")}>Nome do Tutor:</span>
                      <input 
                        type="text" 
                        value={tutorNamePrefill}
                        disabled
                        className="w-full min-h-[40px] sm:min-h-0 bg-transparent border-b border-dashed border-slate-300 dark:border-slate-600 focus:border-emerald-600 focus:outline-none py-1 text-base sm:text-xs font-bold text-slate-700 dark:text-slate-200"
                      />
                    </div>
                    <div className={cn("p-4 flex", isMobileLayout ? "flex-col items-stretch gap-1.5" : "items-center gap-3")}>
                      <span className={cn("font-extrabold text-xs uppercase text-slate-500 dark:text-slate-400", !isMobileLayout && "w-48 shrink-0")}>Tema da Tutoria Coletiva:</span>
                      <DelayedInput 
                        type="text" 
                        value={tema}
                        onChangeValue={setTema}
                        disabled={!isEditing}
                        placeholder="Tema central do encontro..."
                        className="w-full min-h-[44px] sm:min-h-0 bg-transparent border-b border-dashed border-slate-300 dark:border-slate-600 focus:border-emerald-600 focus:outline-none py-1 text-base sm:text-xs font-bold text-slate-800 dark:text-slate-100 placeholder-slate-300 dark:placeholder-slate-600"
                      />
                    </div>
                  </div>

                  {/* Tutorados multi-select row */}
                  <div className="p-4 border-b border-slate-300 dark:border-slate-700 bg-emerald-50/10 dark:bg-emerald-950/20">
                    <div className="flex flex-col gap-2">
                      <div className={cn("flex gap-2", isMobileLayout ? "flex-col items-stretch" : "items-center justify-between")}>
                        <span className="font-extrabold text-xs uppercase text-emerald-800 dark:text-emerald-300">Nomes dos Tutorados Presentes:</span>
                        {isEditing && (
                          <div className={cn("relative", isMobileLayout ? "w-full" : "w-48")}>
                            <input 
                              type="text" 
                              placeholder="Pesquisar tutorado..." 
                              value={studentSearch}
                              onChange={e => setStudentSearch(e.target.value)}
                              className="w-full min-h-[44px] sm:min-h-0 text-base sm:text-[10px] pl-8 pr-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 rounded-xl sm:rounded-lg focus:outline-none focus:border-emerald-500"
                            />
                            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                          </div>
                        )}
                      </div>

                      {/* Display Pills List */}
                      <div className="flex flex-wrap gap-2 mt-2 min-h-8">
                        {isEditing ? (
                          filteredTutorados.length === 0 ? (
                            <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase font-black">Nenhum tutorado associado a este e-mail.</p>
                          ) : (
                            filteredTutorados.map(student => {
                              const isSelected = alunosIds.includes(student.id);
                              return (
                                <button
                                  type="button"
                                  key={student.id}
                                  onClick={() => toggleStudentSelection(student.id)}
                                  className={cn(
                                    "min-h-[42px] sm:min-h-0 px-3.5 py-2 sm:px-3 sm:py-1.5 rounded-xl sm:rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer",
                                    isSelected 
                                      ? "bg-emerald-600 border-emerald-700 text-white font-bold" 
                                      : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-300 dark:hover:border-emerald-600"
                                  )}
                                >
                                  {student.name} ({student.class})
                                  {isSelected && <Check size={12} />}
                                </button>
                              );
                            })
                          )
                        ) : (
                          alunosIds.length === 0 ? (
                            <p className="text-xs italic text-slate-400 dark:text-slate-500">Nenhum tutorado selecionado.</p>
                          ) : (
                            alunosIds.map(id => (
                              <span key={id} className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-100 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-bold rounded-lg">
                                {getStudentName(id)}
                              </span>
                            ))
                          )
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Meeting information block with Right Observations column */}
                  <div className={cn("grid border-b border-slate-300 dark:border-slate-700", isMobileLayout ? "grid-cols-1 divide-y divide-slate-300 dark:divide-slate-700" : "grid-cols-1 lg:grid-cols-4")}>
                    {/* Left grids fields: encounter no and objective */}
                    <div className={cn("divide-y divide-slate-300 dark:divide-slate-700", !isMobileLayout && "lg:col-span-3 border-r border-slate-300 dark:border-slate-700")}>
                      <div className={cn("grid", isMobileLayout ? "grid-cols-1 divide-y divide-slate-200 dark:divide-slate-700" : "grid-cols-1 md:grid-cols-2 divide-x divide-slate-300 dark:divide-slate-700")}>
                        <div className="p-4 flex items-center gap-3">
                          <span className="font-extrabold text-xs uppercase text-slate-500 dark:text-slate-400 w-32 shrink-0">Nº do encontro:</span>
                          <input 
                            type="number" 
                            value={numeroEncontro}
                            disabled
                            className="w-16 min-h-[40px] sm:min-h-0 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-center py-1 text-base sm:text-xs font-black text-slate-700 dark:text-slate-200 rounded-lg"
                          />
                          <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase">(Automático)</span>
                        </div>
                        <div className={cn("p-4 flex gap-2", isMobileLayout ? "flex-col items-stretch" : "flex-col sm:flex-row sm:items-center sm:gap-3")}>
                          <span className={cn("font-extrabold text-xs uppercase text-slate-500 dark:text-slate-400", !isMobileLayout && "w-36 shrink-0")}>Data do encontro:</span>
                          <div className="flex flex-col gap-1 w-full sm:w-auto">
                            <input 
                              type="date" 
                              value={dataEncontro}
                              onChange={e => setDataEncontro(e.target.value)}
                              disabled={!isEditing}
                              className={cn(
                                "min-h-[44px] sm:min-h-0 border rounded-xl sm:rounded-lg px-3 py-1.5 sm:px-2 sm:py-1 text-base sm:text-xs font-bold transition-colors",
                                isDateUnavailableForTutoring(dataEncontro).unavailable
                                  ? "border-rose-400 dark:border-rose-700 bg-rose-50/70 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200"
                                  : "border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-transparent dark:bg-slate-800"
                              )}
                            />
                            {isDateUnavailableForTutoring(dataEncontro).unavailable && (
                              <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1 leading-tight">
                                <Ban size={11} className="shrink-0" />
                                {isDateUnavailableForTutoring(dataEncontro).reason} (Indisponível p/ registros)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="p-4 flex flex-col gap-2">
                        <span className="font-extrabold text-xs uppercase text-slate-500 dark:text-slate-400 shrink-0">Objetivo do encontro:</span>
                        <DelayedTextarea 
                          rows={2}
                          value={objetivoEncontro}
                          onChangeValue={setObjetivoEncontro}
                          disabled={!isEditing}
                          placeholder="Quais as metas ou propósitos deste atendimento em grupo?"
                          className="w-full bg-transparent dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 focus:border-emerald-600 focus:outline-none p-2.5 rounded-xl text-base sm:text-xs font-medium text-slate-800 dark:text-slate-100 placeholder-slate-300 dark:placeholder-slate-600"
                        />
                      </div>
                    </div>

                    {/* Right column: Observações covering full side height */}
                    <div className="p-4 bg-amber-50/10 dark:bg-amber-950/20 flex flex-col h-full min-h-36">
                      <span className="font-extrabold text-xs uppercase text-amber-800 dark:text-amber-300 mb-2">Observações:</span>
                      <DelayedTextarea 
                        value={observacoes}
                        onChangeValue={setObservacoes}
                        disabled={!isEditing}
                        placeholder="Insira anotações pedagógicas gerais..."
                        className="w-full flex-1 bg-transparent dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 focus:border-emerald-600 focus:outline-none p-2.5 rounded-xl text-base sm:text-xs font-medium text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-600 resize-none min-h-24"
                      />
                    </div>
                  </div>

                  {/* SECTIONS 1 TO 6: Responsive Cards on Mobile vs Spreadsheet Table on Desktop */}
                  {isMobileLayout ? (
                    <div className="p-4 space-y-5 bg-slate-50/60 dark:bg-slate-950/50">
                      {/* 1- Geral: pontos positivos */}
                      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs">
                        <h4 className="text-xs font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          1. Geral: Pontos Positivos
                        </h4>
                        {pontosPositivos.map((row, idx) => (
                          <div key={`m-pos-${idx}`} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 p-3 space-y-2">
                            <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400">
                              {idx + 1}º Fato / Ponto
                            </span>
                            <DelayedInput
                              type="text"
                              value={row.value}
                              onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'value', val)}
                              disabled={!isEditing}
                              placeholder="Descreva o ponto positivo..."
                              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base font-bold text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev1}
                              onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'ev1', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 1"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev2}
                              onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'ev2', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 2"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev3}
                              onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'ev3', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 3"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>

                      {/* 2- Geral: pontos de atenção */}
                      <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs">
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
                          2. Geral: Pontos de Atenção
                        </h4>
                        {pontosAtencao.map((row, idx) => (
                          <div key={`m-at-${idx}`} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 p-3 space-y-2">
                            <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400">
                              {idx + 1}º Ponto de Atenção
                            </span>
                            <DelayedInput
                              type="text"
                              value={row.value}
                              onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'value', val)}
                              disabled={!isEditing}
                              placeholder="Descreva o ponto de atenção..."
                              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base font-bold text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev1}
                              onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'ev1', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 1"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev2}
                              onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'ev2', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 2"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev3}
                              onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'ev3', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 3"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>

                      {/* 3- Estudantes destaques */}
                      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs">
                        <h4 className="text-xs font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          3. Estudantes Destaques
                        </h4>
                        {alunosIds.length === 0 ? (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 font-bold">
                            Selecione primeiro os tutorados presentes acima para habilitar destaques.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {alunosIds.map(studentId => {
                              const isSelected = destaqueIds.includes(studentId);
                              return isEditing ? (
                                <button
                                  type="button"
                                  key={`m-dest-${studentId}`}
                                  onClick={() => toggleDestaque(studentId)}
                                  className={cn(
                                    "min-h-[44px] px-3.5 py-2 rounded-xl border font-bold transition-all flex items-center gap-2 cursor-pointer text-xs",
                                    isSelected 
                                      ? "bg-emerald-600 border-emerald-700 text-white" 
                                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                                  )}
                                >
                                  <Trophy size={14} className={isSelected ? "text-amber-300" : "text-slate-400 dark:text-slate-500"} />
                                  {getStudentName(studentId)}
                                  {isSelected && <Check size={12} />}
                                </button>
                              ) : isSelected ? (
                                <span
                                  key={`m-dest-span-${studentId}`}
                                  className="min-h-[40px] px-3.5 py-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold rounded-xl flex items-center gap-2 text-xs"
                                >
                                  <Trophy size={14} className="text-amber-500" />
                                  {getStudentName(studentId)}
                                </span>
                              ) : null;
                            })}
                            {!isEditing && destaqueIds.length === 0 && (
                              <p className="text-xs italic text-slate-400 dark:text-slate-500">Nenhum estudante destaque selecionado.</p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 4- Estudantes pontos de atenção */}
                      <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs">
                        <h4 className="text-xs font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
                          4. Estudantes Pontos de Atenção
                        </h4>
                        {alunosIds.length === 0 ? (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 font-bold">
                            Selecione primeiro os tutorados presentes acima para habilitar pontos de atenção.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {alunosIds.map(studentId => {
                              const isSelected = atencaoIds.includes(studentId);
                              return isEditing ? (
                                <button
                                  type="button"
                                  key={`m-atn-${studentId}`}
                                  onClick={() => toggleAtencao(studentId)}
                                  className={cn(
                                    "min-h-[44px] px-3.5 py-2 rounded-xl border font-bold transition-all flex items-center gap-2 cursor-pointer text-xs",
                                    isSelected 
                                      ? "bg-amber-600 border-amber-700 text-white" 
                                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                                  )}
                                >
                                  <AlertTriangle size={14} className={isSelected ? "text-amber-200" : "text-slate-400 dark:text-slate-500"} />
                                  {getStudentName(studentId)}
                                  {isSelected && <Check size={12} />}
                                </button>
                              ) : isSelected ? (
                                <span
                                  key={`m-atn-span-${studentId}`}
                                  className="min-h-[40px] px-3.5 py-2 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-bold rounded-xl flex items-center gap-2 text-xs"
                                >
                                  <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400" />
                                  {getStudentName(studentId)}
                                </span>
                              ) : null;
                            })}
                            {!isEditing && atencaoIds.length === 0 && (
                              <p className="text-xs italic text-slate-400 dark:text-slate-500">Nenhum estudante selecionado para ponto de atenção.</p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 5- Ações gerais / coletivas */}
                      <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                          5. Ações Gerais / Coletivas
                        </h4>
                        {acoesGerais.map((row, idx) => (
                          <div key={`m-ger-${idx}`} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 p-3 space-y-2">
                            <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400">
                              {idx + 1}ª Ação Coletiva
                            </span>
                            <DelayedInput
                              type="text"
                              value={row.value}
                              onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'value', val)}
                              disabled={!isEditing}
                              placeholder="Descreva a ação coletiva..."
                              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base font-bold text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev1}
                              onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'ev1', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 1"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev2}
                              onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'ev2', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 2"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                            <DelayedInput
                              type="text"
                              value={row.ev3}
                              onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'ev3', val)}
                              disabled={!isEditing}
                              placeholder="Constatação / Evidência 3"
                              className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>

                      {/* 6- Ações individuais */}
                      <div className="rounded-2xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs">
                        <h4 className="text-xs font-black uppercase tracking-wider text-blue-800 dark:text-blue-300">
                          6. Ações Individuais
                        </h4>
                        {alunosIds.length === 0 ? (
                          <p className="text-[11px] text-blue-700 dark:text-blue-300 font-bold">
                            Selecione primeiro os tutorados presentes acima para habilitar ações individuais.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {alunosIds.map(studentId => {
                              const isSelected = acaoIndividuaisIds.includes(studentId);
                              return isEditing ? (
                                <button
                                  type="button"
                                  key={`m-act-${studentId}`}
                                  onClick={() => toggleAcaoIndividual(studentId)}
                                  className={cn(
                                    "min-h-[44px] px-3.5 py-2 rounded-xl border font-bold transition-all flex items-center gap-2 cursor-pointer text-xs",
                                    isSelected 
                                      ? "bg-blue-600 border-blue-700 text-white" 
                                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                                  )}
                                >
                                  <User size={14} className={isSelected ? "text-blue-100" : "text-slate-400 dark:text-slate-500"} />
                                  {getStudentName(studentId)}
                                  {isSelected && <Check size={12} />}
                                </button>
                              ) : isSelected ? (
                                <span
                                  key={`m-act-span-${studentId}`}
                                  className="min-h-[40px] px-3.5 py-2 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300 font-bold rounded-xl flex items-center gap-2 text-xs"
                                >
                                  <User size={14} className="text-blue-600 dark:text-blue-400" />
                                  {getStudentName(studentId)}
                                </span>
                              ) : null;
                            })}
                            {!isEditing && acaoIndividuaisIds.length === 0 && (
                              <p className="text-xs italic text-slate-400 dark:text-slate-500">Nenhum estudante selecionado para ações individuais.</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Desktop Spreadsheet Table Grid for Sections 1 to 6 */
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse min-w-[700px]">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-800/80 font-extrabold text-slate-600 dark:text-slate-300 border-b border-slate-300 dark:border-slate-700 uppercase">
                            <th className="p-3 border-r border-slate-300 dark:border-slate-700 w-48 text-[10px]">Tópico / Seção</th>
                            <th className="p-3 border-r border-slate-300 dark:border-slate-700 w-48 text-[10px]">Foco / Aluno</th>
                            <th className="p-3 border-r border-slate-300 dark:border-slate-700 text-[10px]">Constatação ou Evidência 1</th>
                            <th className="p-3 border-r border-slate-300 dark:border-slate-700 text-[10px]">Constatação ou Evidência 2</th>
                            <th className="p-3 text-[10px]">Constatação ou Evidência 3</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-300 dark:divide-slate-700">
                          
                          {/* 1- Geral: pontos positivos */}
                          {pontosPositivos.map((row, idx) => (
                            <tr key={`pos-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              {idx === 0 && (
                                <td rowSpan={3} className="p-3 border-r border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 align-top font-extrabold text-slate-700 dark:text-slate-200">
                                  1- Geral:<br/><span className="text-emerald-700 dark:text-emerald-400">pontos positivos</span>
                                </td>
                              )}
                              <td className="p-3 border-r border-slate-300 dark:border-slate-700 align-middle font-bold text-slate-400 dark:text-slate-500">
                                {idx + 1}º:
                                <DelayedInput 
                                  type="text"
                                  value={row.value}
                                  onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'value', val)}
                                  disabled={!isEditing}
                                  placeholder="Fato/Ponto..."
                                  className="w-full mt-1 bg-transparent text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:bg-emerald-50/40 dark:focus:bg-emerald-950/40 placeholder:text-slate-400 dark:placeholder:text-slate-600 p-1 rounded"
                                />
                              </td>
                              <td className="p-2 border-r border-slate-300 dark:border-slate-700">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev1}
                                  onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'ev1', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                              <td className="p-2 border-r border-slate-300 dark:border-slate-700">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev2}
                                  onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'ev2', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                              <td className="p-2">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev3}
                                  onChangeValue={val => updateMeetingRow(setPontosPositivos, idx, 'ev3', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                            </tr>
                          ))}

                          {/* 2- Geral: pontos de atenção */}
                          {pontosAtencao.map((row, idx) => (
                            <tr key={`at-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              {idx === 0 && (
                                <td rowSpan={3} className="p-3 border-r border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 align-top font-extrabold text-slate-700 dark:text-slate-200">
                                  2- Geral:<br/><span className="text-amber-700 dark:text-amber-400">pontos de atenção</span>
                                </td>
                              )}
                              <td className="p-3 border-r border-slate-300 dark:border-slate-700 align-middle font-bold text-slate-400 dark:text-slate-500">
                                {idx + 1}º:
                                <DelayedInput 
                                  type="text"
                                  value={row.value}
                                  onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'value', val)}
                                  disabled={!isEditing}
                                  placeholder="Atenção..."
                                  className="w-full mt-1 bg-transparent text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:bg-amber-50/40 dark:focus:bg-amber-950/40 placeholder:text-slate-400 dark:placeholder:text-slate-600 p-1 rounded"
                                />
                              </td>
                              <td className="p-2 border-r border-slate-300 dark:border-slate-700">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev1}
                                  onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'ev1', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                              <td className="p-2 border-r border-slate-300 dark:border-slate-700">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev2}
                                  onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'ev2', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                              <td className="p-2">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev3}
                                  onChangeValue={val => updateMeetingRow(setPontosAtencao, idx, 'ev3', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                            </tr>
                          ))}

                          {/* 3- Estudantes destaques: */}
                          <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40 bg-emerald-50/5 dark:bg-emerald-950/10">
                            <td className="p-3 border-r border-slate-300 dark:border-slate-700 bg-emerald-50/10 dark:bg-emerald-950/20 align-top font-extrabold text-slate-700 dark:text-slate-200">
                              3- Estudantes<br/><span className="text-emerald-700 dark:text-emerald-400">destaques:</span>
                            </td>
                            <td colSpan={4} className="p-4">
                              {alunosIds.length === 0 ? (
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 font-extrabold uppercase">
                                  Selecione primeiro os tutorados presentes no topo para habilitar a indicação de destaques.
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-2 text-xs">
                                  {alunosIds.map(studentId => {
                                    const isSelected = destaqueIds.includes(studentId);
                                    return isEditing ? (
                                      <button
                                        type="button"
                                        key={`dest-toggle-${studentId}`}
                                        onClick={() => toggleDestaque(studentId)}
                                        className={cn(
                                          "px-3 py-2 rounded-xl border font-bold transition-all flex items-center gap-2 cursor-pointer shadow-sm text-xs",
                                          isSelected 
                                            ? "bg-emerald-600 border-emerald-700 text-white" 
                                            : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-300 dark:hover:border-emerald-700"
                                        )}
                                      >
                                        <Trophy size={14} className={isSelected ? "text-amber-300 animate-bounce" : "text-slate-400 dark:text-slate-500"} />
                                        {getStudentName(studentId)}
                                        {isSelected && <Check size={12} />}
                                      </button>
                                    ) : isSelected ? (
                                      <span 
                                        key={`dest-span-${studentId}`}
                                        className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold rounded-xl flex items-center gap-2 shadow-sm text-xs"
                                      >
                                        <Trophy size={14} className="text-amber-500 dark:text-amber-400" />
                                        {getStudentName(studentId)}
                                      </span>
                                    ) : null;
                                  })}
                                  {!isEditing && destaqueIds.length === 0 && (
                                    <p className="text-xs italic text-slate-400 dark:text-slate-500">Nenhum estudante destaque selecionado.</p>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>

                          {/* 4- Estudantes pontos de atenção */}
                          <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40 bg-amber-50/5 dark:bg-amber-950/10">
                            <td className="p-3 border-r border-slate-300 dark:border-slate-700 bg-amber-50/10 dark:bg-amber-950/20 align-top font-extrabold text-slate-700 dark:text-slate-200">
                              4- Estudantes<br/><span className="text-amber-700 dark:text-amber-400">pontos de atenção:</span>
                            </td>
                            <td colSpan={4} className="p-4">
                              {alunosIds.length === 0 ? (
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 font-extrabold uppercase">
                                  Selecione primeiro os tutorados presentes no topo para habilitar a indicação de pontos de atenção.
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-2 text-xs">
                                  {alunosIds.map(studentId => {
                                    const isSelected = atencaoIds.includes(studentId);
                                    return isEditing ? (
                                      <button
                                        type="button"
                                        key={`at-toggle-${studentId}`}
                                        onClick={() => toggleAtencao(studentId)}
                                        className={cn(
                                          "px-3 py-2 rounded-xl border font-bold transition-all flex items-center gap-2 cursor-pointer shadow-sm text-xs",
                                          isSelected 
                                            ? "bg-amber-600 border-amber-700 text-white" 
                                            : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-300 dark:hover:border-amber-700"
                                        )}
                                      >
                                        <AlertTriangle size={14} className={isSelected ? "text-amber-200 animate-pulse" : "text-slate-400 dark:text-slate-500"} />
                                        {getStudentName(studentId)}
                                        {isSelected && <Check size={12} />}
                                      </button>
                                    ) : isSelected ? (
                                      <span 
                                        key={`at-span-${studentId}`}
                                        className="px-3 py-2 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-bold rounded-xl flex items-center gap-2 shadow-sm text-xs"
                                      >
                                        <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400" />
                                        {getStudentName(studentId)}
                                      </span>
                                    ) : null;
                                  })}
                                  {!isEditing && atencaoIds.length === 0 && (
                                    <p className="text-xs italic text-slate-400 dark:text-slate-500">Nenhum estudante selecionado para ponto de atenção.</p>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>

                          {/* 5- Ações gerais / coletivas */}
                          {acoesGerais.map((row, idx) => (
                            <tr key={`ger-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              {idx === 0 && (
                                <td rowSpan={3} className="p-3 border-r border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 align-top font-extrabold text-slate-700 dark:text-slate-200">
                                  5- Ações gerais /<br/><span className="text-slate-800 dark:text-slate-300 text-[10px]">coletivas:</span>
                                </td>
                              )}
                              <td className="p-3 border-r border-slate-300 dark:border-slate-700 align-middle font-bold text-slate-400 dark:text-slate-500">
                                {idx + 1}ª:
                                <DelayedInput 
                                  type="text"
                                  value={row.value}
                                  onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'value', val)}
                                  disabled={!isEditing}
                                  placeholder="Ação coletiva..."
                                  className="w-full mt-1 bg-transparent text-slate-700 dark:text-slate-200 font-bold focus:outline-none focus:bg-slate-50 dark:focus:bg-slate-800 placeholder:text-slate-400 dark:placeholder:text-slate-600 p-1 rounded"
                                />
                              </td>
                              <td className="p-2 border-r border-slate-300 dark:border-slate-700">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev1}
                                  onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'ev1', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                              <td className="p-2 border-r border-slate-300 dark:border-slate-700">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev2}
                                  onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'ev2', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                              <td className="p-2">
                                <DelayedInput 
                                  type="text"
                                  value={row.ev3}
                                  onChangeValue={val => updateMeetingRow(setAcoesGerais, idx, 'ev3', val)}
                                  disabled={!isEditing}
                                  className="w-full bg-transparent text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-white dark:focus:bg-slate-800 p-1 rounded"
                                />
                              </td>
                            </tr>
                          ))}

                          {/* 6- Ações individuais */}
                          <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40 bg-sky-50/5 dark:bg-sky-950/10">
                            <td className="p-3 border-r border-slate-300 dark:border-slate-700 bg-sky-50/10 dark:bg-sky-950/20 align-top font-extrabold text-slate-700 dark:text-slate-200">
                              6- Ações<br/><span className="text-blue-700 dark:text-blue-400">individuais:</span>
                            </td>
                            <td colSpan={4} className="p-4">
                              {alunosIds.length === 0 ? (
                                <p className="text-[10px] text-blue-600 dark:text-blue-400 font-extrabold uppercase">
                                  Selecione primeiro os tutorados presentes no topo para habilitar a indicação de ações individuais.
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-2 text-xs">
                                  {alunosIds.map(studentId => {
                                    const isSelected = acaoIndividuaisIds.includes(studentId);
                                    return isEditing ? (
                                      <button
                                        type="button"
                                        key={`action-toggle-${studentId}`}
                                        onClick={() => toggleAcaoIndividual(studentId)}
                                        className={cn(
                                          "px-3 py-2 rounded-xl border font-bold transition-all flex items-center gap-2 cursor-pointer shadow-sm text-xs",
                                          isSelected 
                                            ? "bg-blue-600 border-blue-700 text-white" 
                                            : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-300 dark:hover:border-blue-700"
                                        )}
                                      >
                                        <User size={14} className={isSelected ? "text-blue-100 animate-pulse" : "text-slate-400 dark:text-slate-500"} />
                                        {getStudentName(studentId)}
                                        {isSelected && <Check size={12} />}
                                      </button>
                                    ) : isSelected ? (
                                      <span 
                                        key={`action-span-${studentId}`}
                                        className="px-3 py-2 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300 font-bold rounded-xl flex items-center gap-2 shadow-sm text-xs"
                                      >
                                        <User size={14} className="text-blue-600 dark:text-blue-400" />
                                        {getStudentName(studentId)}
                                      </span>
                                    ) : null;
                                  })}
                                  {!isEditing && acaoIndividuaisIds.length === 0 && (
                                    <p className="text-xs italic text-slate-400 dark:text-slate-500">Nenhum estudante selecionado para ações individuais.</p>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Section 7 - Registro Geral da ata do encontro */}
                  <div className="p-4 sm:p-6 border-t border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30">
                    <span className="font-extrabold text-xs uppercase text-slate-500 dark:text-slate-400 block mb-2">Registro Geral da Tutoria Coletiva (Ata):</span>
                    <DelayedTextarea 
                      rows={4}
                      value={registroGeral}
                      onChangeValue={setRegistroGeral}
                      disabled={!isEditing}
                      placeholder="Redija uma síntese geral de condução, debates, acordos gerais ou eventos marcantes deste encontro..."
                      className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:border-emerald-600 dark:focus:border-emerald-500 focus:outline-none p-3 rounded-xl text-base sm:text-xs font-semibold placeholder-slate-300 dark:placeholder-slate-600"
                    />
                  </div>

                  {/* Bottom save/cancel actions */}
                  {isEditing && (
                    <div className={cn("p-4 sm:p-6 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-300 dark:border-slate-700 flex gap-3 shrink-0", isMobileLayout ? "flex-col-reverse" : "justify-end")}>
                      <button 
                        type="button"
                        onClick={() => {
                          if (isNew) {
                            setIsEditing(false);
                            setIsNew(false);
                            setSelectedMeeting(null);
                          } else if (selectedMeeting) {
                            handleSelectMeeting(selectedMeeting);
                          }
                        }}
                        className="min-h-[46px] sm:min-h-0 px-6 py-2.5 bg-white dark:bg-slate-800 sm:bg-transparent dark:sm:bg-transparent border sm:border-transparent border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button 
                        type="submit"
                        disabled={submitting}
                        className="min-h-[46px] sm:min-h-0 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-slate-50 font-bold px-6 py-2.5 rounded-xl shadow-lg shadow-emerald-100 dark:shadow-none text-xs transition-all cursor-pointer"
                      >
                        <Save size={14} />
                        {submitting ? 'Salvando...' : 'Salvar Registro'}
                      </button>
                    </div>
                  )}
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
