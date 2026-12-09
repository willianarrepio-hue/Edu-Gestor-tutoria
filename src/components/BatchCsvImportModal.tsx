import React, { useMemo, useState } from 'react';
import { collection, doc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { safeAddDoc, safeGetDoc, safeSetDoc } from '../lib/offlineSync';
import { AcademicTracking, Student, SubjectGrade } from '../types';
import {
  autoMapGradeColumns,
  autoMapStudentColumns,
  buildGradeImportPreview,
  buildStudentImportPreview,
  downloadGradesTemplateCsv,
  downloadStudentTemplateCsv,
  GradeTargetField,
  ImportMode,
  parseSpreadsheetText,
  StudentTargetField
} from '../lib/csvImport';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Upload,
  Users,
  X
} from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { useDeviceMode } from '../contexts/DeviceModeContext';

interface BatchCsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingStudents: Student[];
  initialMode?: ImportMode;
  onImportComplete?: () => void;
}

const STUDENT_FIELD_OPTIONS: { value: StudentTargetField; label: string }[] = [
  { value: 'ignore', label: 'Ignorar coluna' },
  { value: 'name', label: 'Nome do Aluno *' },
  { value: 'class', label: 'Turma / Série *' },
  { value: 'birthDate', label: 'Data de Nascimento' },
  { value: 'phone', label: 'Telefone / WhatsApp' },
  { value: 'studentEmail', label: 'E-mail do Aluno' },
  { value: 'address', label: 'Endereço' },
  { value: 'motherName', label: 'Nome da Mãe' },
  { value: 'motherPhone', label: 'Telefone da Mãe' },
  { value: 'fatherName', label: 'Nome do Pai' },
  { value: 'fatherPhone', label: 'Telefone do Pai' },
  { value: 'parentEmails', label: 'E-mails Responsáveis' },
  { value: 'academicYear', label: 'Ano Letivo' }
];

const GRADE_FIELD_OPTIONS: { value: GradeTargetField; label: string }[] = [
  { value: 'ignore', label: 'Ignorar coluna' },
  { value: 'studentName', label: 'Nome do Aluno *' },
  { value: 'studentClass', label: 'Turma / Série' },
  { value: 'subject', label: 'Disciplina *' },
  { value: 'q1', label: 'Nota 1º Bimestre' },
  { value: 'q2', label: 'Nota 2º Bimestre' },
  { value: 'q3', label: 'Nota 3º Bimestre' },
  { value: 'q4', label: 'Nota 4º Bimestre' },
  { value: 'attendance', label: 'Frequência Geral (%)' }
];

export const BatchCsvImportModal: React.FC<BatchCsvImportModalProps> = ({
  isOpen,
  onClose,
  existingStudents,
  initialMode = 'students',
  onImportComplete
}) => {
  const { isMobileLayout } = useDeviceMode();
  const currentYear = new Date().getFullYear();
  const [mode, setMode] = useState<ImportMode>(initialMode);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string>('');
  const [academicYear, setAcademicYear] = useState<number>(currentYear);
  const [studentMapping, setStudentMapping] = useState<StudentTargetField[]>([]);
  const [gradeMapping, setGradeMapping] = useState<GradeTargetField[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [summary, setSummary] = useState<{ imported: number; skipped: number; queuedOffline: number } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const parsed = useMemo(() => parseSpreadsheetText(rawText), [rawText]);

  const studentPreview = useMemo(() => {
    if (mode !== 'students' || parsed.rows.length === 0 || !auth.currentUser) return [];
    return buildStudentImportPreview({
      rows: parsed.rows,
      mapping: studentMapping,
      existingStudents,
      currentUser: {
        uid: auth.currentUser.uid,
        displayName: auth.currentUser.displayName,
        email: auth.currentUser.email
      },
      defaultAcademicYear: academicYear
    });
  }, [mode, parsed.rows, studentMapping, existingStudents, academicYear]);

  const gradePreview = useMemo(() => {
    if (mode !== 'grades' || parsed.rows.length === 0) return [];
    return buildGradeImportPreview({
      rows: parsed.rows,
      mapping: gradeMapping,
      existingStudents
    });
  }, [mode, parsed.rows, gradeMapping, existingStudents]);

  if (!isOpen) return null;

  const resetWizard = (nextMode: ImportMode) => {
    setMode(nextMode);
    setStep(1);
    setRawText('');
    setFileName('');
    setStudentMapping([]);
    setGradeMapping([]);
    setSummary(null);
    setParseError(null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setParseError(null);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      if (content.includes('\uFFFD')) {
        const isoReader = new FileReader();
        isoReader.onload = (ev2) => {
          setRawText(String(ev2.target?.result || ''));
        };
        isoReader.readAsText(file, 'ISO-8859-1');
      } else {
        setRawText(content);
      }
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleProceedToPreview = () => {
    const result = parseSpreadsheetText(rawText);
    if (result.headers.length === 0 || result.rows.length === 0) {
      setParseError('Nenhum dado tabular válido encontrado. Verifique se há cabeçalho e ao menos uma linha.');
      return;
    }
    setParseError(null);
    if (mode === 'students') {
      setStudentMapping(autoMapStudentColumns(result.headers));
    } else {
      setGradeMapping(autoMapGradeColumns(result.headers));
    }
    setStep(2);
  };

  const validStudentsCount = studentPreview.filter((r) => r.status === 'valid').length;
  const duplicateStudentsCount = studentPreview.filter((r) => r.status === 'duplicate').length;
  const errorStudentsCount = studentPreview.filter((r) => r.status === 'error').length;

  const validGradesCount = gradePreview.filter((r) => r.status === 'valid').length;
  const unmatchedGradesCount = gradePreview.filter((r) => r.status === 'unmatched').length;
  const errorGradesCount = gradePreview.filter((r) => r.status === 'error').length;

  const handleConfirmImport = async () => {
    if (!auth.currentUser) return;
    setIsImporting(true);
    let imported = 0;
    let skipped = 0;
    let queuedOffline = 0;

    try {
      if (mode === 'students') {
        const validRows = studentPreview.filter((r) => r.status === 'valid');
        skipped = studentPreview.length - validRows.length;
        setProgress({ done: 0, total: validRows.length });

        for (let i = 0; i < validRows.length; i++) {
          const item = validRows[i];
          const res = await safeAddDoc(
            collection(db, 'students'),
            item.studentData as Student,
            `Importação CSV (${item.studentData.name})`
          );
          if (res.queuedOffline) queuedOffline++;
          imported++;
          setProgress({ done: i + 1, total: validRows.length });
        }
      } else {
        const validRows = gradePreview.filter((r) => r.status === 'valid' && r.studentId);
        skipped = gradePreview.length - validRows.length;

        // Agrupa alterações por estudante para fazer 1 escrita consolidada por ficha
        const byStudent = new Map<string, typeof validRows>();
        validRows.forEach((row) => {
          const list = byStudent.get(row.studentId!) || [];
          list.push(row);
          byStudent.set(row.studentId!, list);
        });

        const studentIds = Array.from(byStudent.keys());
        setProgress({ done: 0, total: studentIds.length });

        for (let i = 0; i < studentIds.length; i++) {
          const sId = studentIds[i];
          const studentRows = byStudent.get(sId) || [];
          const academicRef = doc(db, 'students', sId, 'academic', 'current');
          let currentAcademic: AcademicTracking = { updatedAt: new Date().toISOString() };

          try {
            const snap = await safeGetDoc(academicRef);
            if (snap.exists()) {
              currentAcademic = { ...(snap.data() as AcademicTracking) };
            }
          } catch {
            // segue com base vazia se ainda não houver doc
          }

          const nextGrades: Record<string, SubjectGrade> = { ...(currentAcademic.grades || {}) };
          let nextAttendance = currentAcademic.attendance;

          studentRows.forEach((r) => {
            if (r.subject) {
              const prev = nextGrades[r.subject] || {};
              const merged: SubjectGrade = {
                q1: r.grades.q1 !== undefined ? r.grades.q1 : prev.q1,
                q2: r.grades.q2 !== undefined ? r.grades.q2 : prev.q2,
                q3: r.grades.q3 !== undefined ? r.grades.q3 : prev.q3,
                q4: r.grades.q4 !== undefined ? r.grades.q4 : prev.q4
              };
              const present = [merged.q1, merged.q2, merged.q3, merged.q4].filter(
                (v): v is number => typeof v === 'number' && !isNaN(v)
              );
              merged.final =
                present.length > 0
                  ? Number((present.reduce((a, b) => a + b, 0) / present.length).toFixed(1))
                  : undefined;
              nextGrades[r.subject] = merged;
            }
            if (r.attendance !== undefined) {
              nextAttendance = r.attendance;
            }
          });

          const res = await safeSetDoc(
            academicRef,
            {
              ...currentAcademic,
              grades: nextGrades,
              attendance: nextAttendance,
              updatedAt: new Date().toISOString()
            },
            { merge: true },
            `Importação Notas CSV (${studentRows[0]?.studentName || sId})`
          );

          if (res.queuedOffline) queuedOffline++;
          imported += studentRows.length;
          setProgress({ done: i + 1, total: studentIds.length });
        }
      }

      setSummary({ imported, skipped, queuedOffline });
      setStep(3);
      onImportComplete?.();
    } catch (err) {
      console.error('Erro na importação em lote:', err);
      setParseError('Ocorreu uma falha ao gravar os registros. Verifique os dados e tente novamente.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className={cn(
        'fixed inset-0 z-[195] flex justify-center bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-xs',
        isMobileLayout ? 'items-end p-0' : 'items-center p-4'
      )}
    >
      <motion.div
        initial={{ opacity: 0, scale: isMobileLayout ? 1 : 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: isMobileLayout ? 1 : 0.97, y: 12 }}
        transition={{ duration: 0.18 }}
        className={cn(
          'flex w-full flex-col overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl text-slate-900 dark:text-slate-100',
          isMobileLayout
            ? 'h-[94dvh] max-h-[94dvh] rounded-t-3xl pb-safe'
            : 'max-h-[92vh] max-w-4xl rounded-2xl'
        )}
      >
        {/* Header */}
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 shrink-0',
            isMobileLayout ? 'px-4 py-3.5' : 'px-6 py-4'
          )}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Importação em Lote via Planilha (CSV / SED)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Passo {step} de 3 · {step === 1 ? 'Carregar arquivo ou colar dados' : step === 2 ? 'Revisar colunas e validar linhas' : 'Conclusão da importação'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {step === 1 && (
              <div className="flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => resetWizard('students')}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    mode === 'students' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-2xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  )}
                >
                  Lista de Alunos
                </button>
                <button
                  type="button"
                  onClick={() => resetWizard('grades')}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    mode === 'grades' ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-2xs' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  )}
                >
                  Notas Bimestrais
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
              title="Fechar"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {step === 1 && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {mode === 'students'
                      ? 'Cadastro rápido de tutorados (compatível com CSV da SED / Excel)'
                      : 'Atualização em lote de notas por bimestre e frequência'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {mode === 'students'
                      ? 'Aceita separador ponto e vírgula (;), vírgula (,) ou tabulação. Novos alunos serão vinculados automaticamente ao seu e-mail.'
                      : 'As linhas são vinculadas pelo Nome e Turma dos seus estudantes já cadastrados, calculando a média final automaticamente.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={mode === 'students' ? downloadStudentTemplateCsv : downloadGradesTemplateCsv}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-bold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Download size={14} />
                  <span>Baixar Modelo (.csv)</span>
                </button>
              </div>

              {mode === 'students' && (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Ano letivo padrão caso não conste na planilha
                  </span>
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(parseInt(e.target.value, 10))}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 tabular-nums"
                  >
                    {[currentYear + 1, currentYear, currentYear - 1, currentYear - 2].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-6 text-center hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-blue-950/30 transition-colors cursor-pointer">
                  <Upload size={24} className="text-blue-600 dark:text-blue-400" />
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {fileName ? `Arquivo carregado: ${fileName}` : 'Selecionar arquivo CSV ou TXT'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      UTF-8 ou padrão Excel / SED Brasil
                    </p>
                  </div>
                  <input
                    type="file"
                    accept=".csv,.tsv,.txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>

                <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <ClipboardPaste size={14} className="text-blue-600 dark:text-blue-400" />
                      Ou cole os dados diretamente
                    </span>
                    {rawText && (
                      <button
                        type="button"
                        onClick={() => {
                          setRawText('');
                          setFileName('');
                        }}
                        className="text-[11px] font-semibold text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={5}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder={
                      mode === 'students'
                        ? 'Nome;Turma;Telefone;Nome da Mãe\nAna Clara;3º Ano A;(11) 99999-1111;Maria Clara'
                        : 'Nome;Turma;Disciplina;1º Bim;2º Bim\nAna Clara;3º Ano A;Matemática;7,5;8,0'
                    }
                    className="w-full flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:bg-white dark:focus:bg-slate-800 resize-none"
                  />
                </div>
              </div>

              {parseError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-semibold text-rose-800 dark:text-rose-200">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              {/* Mapeamento de colunas */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    1. Mapeamento de Colunas Detectado
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {parsed.headers.length} colunas · {parsed.rows.length} linhas lidas
                  </span>
                </div>
                <div className={cn('grid gap-2.5', isMobileLayout ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4')}>
                  {parsed.headers.map((header, idx) => (
                    <div key={idx} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-2.5 space-y-1.5">
                      <p className="truncate text-[11px] font-bold text-slate-700 dark:text-slate-200" title={header}>
                        {header}
                      </p>
                      {mode === 'students' ? (
                        <select
                          value={studentMapping[idx] || 'ignore'}
                          onChange={(e) => {
                            const next = [...studentMapping];
                            next[idx] = e.target.value as StudentTargetField;
                            setStudentMapping(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                        >
                          {STUDENT_FIELD_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <select
                          value={gradeMapping[idx] || 'ignore'}
                          onChange={(e) => {
                            const next = [...gradeMapping];
                            next[idx] = e.target.value as GradeTargetField;
                            setGradeMapping(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500"
                        >
                          {GRADE_FIELD_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Resumo de Validação */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-4 py-3 text-xs tabular-nums">
                {mode === 'students' ? (
                  <>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      Prontos para importar: {validStudentsCount}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      Duplicados ignorados: {duplicateStudentsCount}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-semibold text-rose-700 dark:text-rose-400">
                      Com erro: {errorStudentsCount}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      Prontos para atualizar: {validGradesCount}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      Não encontrados na turma: {unmatchedGradesCount}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-semibold text-rose-700 dark:text-rose-400">
                      Com erro: {errorGradesCount}
                    </span>
                  </>
                )}
              </div>

              {/* Tabela de Pré-visualização */}
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="max-h-64 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2.5 font-bold tabular-nums">Linha</th>
                        <th className="px-3 py-2.5 font-bold">Estudante</th>
                        <th className="px-3 py-2.5 font-bold">Turma</th>
                        {mode === 'grades' && <th className="px-3 py-2.5 font-bold">Disciplina / Notas</th>}
                        <th className="px-3 py-2.5 font-bold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {mode === 'students'
                        ? studentPreview.slice(0, 60).map((row) => (
                            <tr key={row.rowIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400 tabular-nums">{row.rowIndex}</td>
                              <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100">
                                {row.studentData.name || '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{row.studentData.class || '—'}</td>
                              <td className="px-3 py-2">
                                {row.status === 'valid' ? (
                                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">Válido</span>
                                ) : row.status === 'duplicate' ? (
                                  <span className="font-semibold text-amber-700 dark:text-amber-400">{row.errorMessage}</span>
                                ) : (
                                  <span className="font-semibold text-rose-700 dark:text-rose-400">{row.errorMessage}</span>
                                )}
                              </td>
                            </tr>
                          ))
                        : gradePreview.slice(0, 60).map((row) => (
                            <tr key={row.rowIndex} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                              <td className="px-3 py-2 font-mono text-slate-500 dark:text-slate-400 tabular-nums">{row.rowIndex}</td>
                              <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100">{row.studentName || '—'}</td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{row.studentClass || '—'}</td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                {row.subject ? `${row.subject}: ` : ''}
                                {[row.grades.q1, row.grades.q2, row.grades.q3, row.grades.q4]
                                  .map((n) => (n !== undefined ? n.toFixed(1) : '-'))
                                  .join(' / ')}
                                {row.attendance !== undefined ? ` · Freq ${row.attendance}%` : ''}
                              </td>
                              <td className="px-3 py-2">
                                {row.status === 'valid' ? (
                                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">Válido</span>
                                ) : (
                                  <span className="font-semibold text-amber-700 dark:text-amber-400">{row.errorMessage}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {isImporting && (
                <div className="space-y-1.5 rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/40 p-4">
                  <div className="flex justify-between text-xs font-bold text-blue-900 dark:text-blue-200 tabular-nums">
                    <span>Gravando registros na fila segura...</span>
                    <span>
                      {progress.done} de {progress.total}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200 dark:bg-blue-900/60">
                    <div
                      className="h-full bg-blue-600 transition-all duration-150"
                      style={{
                        width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%`
                      }}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {step === 3 && summary && (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 size={28} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Importação Concluída</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                  {summary.imported} registro(s) processado(s) · {summary.skipped} linha(s) ignorada(s)
                </p>
                {summary.queuedOffline > 0 && (
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-2">
                    {summary.queuedOffline} registro(s) salvos off-line e serão sincronizados automaticamente ao retornar a conexão.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={cn(
            'flex gap-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 shrink-0',
            isMobileLayout ? 'flex-col px-4 py-3.5 pb-safe' : 'items-center justify-between px-6 py-4'
          )}
        >
          {step === 1 && (
            <>
              <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Users size={14} />
                <span className="tabular-nums">{existingStudents.length} tutorados ativos vinculados</span>
              </span>
              <div className={cn('flex gap-2', isMobileLayout && 'w-full')}>
                <button
                  type="button"
                  onClick={onClose}
                  className={cn(
                    'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer',
                    isMobileLayout && 'flex-1 min-h-[44px]'
                  )}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!rawText.trim()}
                  onClick={handleProceedToPreview}
                  className={cn(
                    'rounded-xl px-5 py-2 text-xs font-bold text-white transition-colors',
                    isMobileLayout && 'flex-1 min-h-[44px]',
                    rawText.trim()
                      ? 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
                      : 'bg-slate-300 dark:bg-slate-700 dark:text-slate-400 cursor-not-allowed'
                  )}
                >
                  Analisar Planilha
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <div className={cn('flex gap-2 w-full', isMobileLayout ? 'flex-col-reverse' : 'items-center justify-between')}>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => setStep(1)}
                className={cn(
                  'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer',
                  isMobileLayout && 'w-full min-h-[44px]'
                )}
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={
                  isImporting ||
                  (mode === 'students' ? validStudentsCount === 0 : validGradesCount === 0)
                }
                onClick={handleConfirmImport}
                className={cn(
                  'rounded-xl px-5 py-2 text-xs font-bold text-white transition-colors',
                  isMobileLayout && 'w-full min-h-[44px]',
                  isImporting ||
                    (mode === 'students' ? validStudentsCount === 0 : validGradesCount === 0)
                    ? 'bg-slate-300 dark:bg-slate-700 dark:text-slate-400 cursor-not-allowed'
                    : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
                )}
              >
                {isImporting
                  ? 'Importando...'
                  : mode === 'students'
                  ? `Confirmar Importação (${validStudentsCount} alunos)`
                  : `Atualizar Boletins (${validGradesCount} linhas)`}
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="flex w-full justify-end">
              <button
                type="button"
                onClick={onClose}
                className={cn(
                  'rounded-xl bg-blue-600 px-6 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer',
                  isMobileLayout && 'w-full min-h-[44px]'
                )}
              >
                Concluir
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
