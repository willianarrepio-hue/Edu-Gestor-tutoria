import React from 'react';
import { Student } from '../types';
import { X, Save, User, GraduationCap, Users, Target } from 'lucide-react';
import { motion } from 'motion/react';
import { doc, collection } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { safeSetDoc, safeAddDoc } from '../lib/offlineSync';
import { cn } from '../lib/utils';
import { useDeviceMode } from '../contexts/DeviceModeContext';
import { extractValidEmails } from '../lib/notificationService';
import { StudentPhotoManager } from './StudentPhotoManager';

interface StudentFormProps {
  onClose: () => void;
  student?: Student;
}

export const StudentForm: React.FC<StudentFormProps> = ({ onClose, student }) => {
  const { isMobileLayout } = useDeviceMode();
  const currentYear = new Date().getFullYear();
  const [formData, setFormData] = React.useState<Partial<Student>>(student || {
    name: '',
    class: '',
    academicYear: currentYear,
    isArchived: false,
    tutorId: auth.currentUser?.uid || '',
    tutorName: auth.currentUser?.displayName || '',
    tutorContact: auth.currentUser?.email?.trim().toLowerCase() || '',
    visionOfFuture: { dreams: [], lifeProject: [] },
    family: {},
    familyAccessStatus: 'approved',
    createdBy: auth.currentUser?.email?.trim().toLowerCase() || ''
  });

  const [parentEmailsText, setParentEmailsText] = React.useState<string>(
    student?.parentEmails?.join(', ') || ''
  );

  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.name?.trim()) newErrors.name = 'O nome é obrigatório';
    if (!formData.class?.trim()) newErrors.class = 'A turma é obrigatória';
    if (!formData.tutorName?.trim()) newErrors.tutorName = 'O nome do tutor é obrigatório';
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const capitalize = (str: string) => {
    return str.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    
    try {
      const rawTutorContact = formData.tutorContact?.trim() || '';
      const normalizedTutorContact = rawTutorContact.includes('@')
        ? rawTutorContact.toLowerCase()
        : rawTutorContact;

      const normalizedParentEmails = extractValidEmails(parentEmailsText);
      const normalizedStudentEmail = (formData.studentEmail || formData.email || '').trim().toLowerCase();

      const studentData = {
        ...formData,
        studentEmail: normalizedStudentEmail || undefined,
        email: normalizedStudentEmail || undefined,
        parentEmails: normalizedParentEmails,
        name: formData.name ? capitalize(formData.name) : '',
        tutorName: formData.tutorName ? capitalize(formData.tutorName) : '',
        tutorContact: normalizedTutorContact,
        updatedAt: new Date().toISOString(),
        createdBy: student?.id 
          ? (formData.createdBy || student.createdBy || auth.currentUser?.email || '').trim().toLowerCase()
          : (formData.createdBy || auth.currentUser?.email || '').trim().toLowerCase()
      };

      if (student?.id) {
        await safeSetDoc(
          doc(db, 'students', student.id),
          studentData,
          undefined,
          `Atualização do aluno ${studentData.name || ''}`
        );
      } else {
        await safeAddDoc(
          collection(db, 'students'),
          studentData,
          `Cadastro do aluno ${studentData.name || ''}`
        );
      }
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'students');
    }
  };

  const setNestedField = (path: string, value: any) => {
    const keys = path.split('.');
    setFormData(prev => {
      const next = { ...prev };
      let current: any = next;
      for (let i = 0; i < keys.length - 1; i++) {
        current[keys[i]] = { ...current[keys[i]] };
        current = current[keys[i]];
      }
      current[keys[keys.length - 1]] = value;
      return next;
    });
  };

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex justify-center bg-slate-900/60 backdrop-blur-sm',
        isMobileLayout ? 'items-end p-0' : 'items-center p-4'
      )}
    >
      <motion.div
        initial={{ scale: isMobileLayout ? 1 : 0.95, opacity: 0, y: 24 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        className={cn(
          'flex w-full flex-col overflow-hidden bg-white dark:bg-slate-900 shadow-2xl border border-slate-200 dark:border-slate-800',
          isMobileLayout
            ? 'h-[94dvh] max-h-[94dvh] rounded-t-3xl'
            : 'max-h-[90vh] max-w-2xl rounded-2xl'
        )}
      >
        <div
          className={cn(
            'flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/80 shrink-0',
            isMobileLayout ? 'px-5 py-4' : 'px-8 py-6'
          )}
        >
          <div>
            <h2 className={cn('font-black text-slate-800 dark:text-slate-100 tracking-tight', isMobileLayout ? 'text-lg' : 'text-xl')}>
              {student ? 'Editar Cadastro' : 'Novo Aluno'}
            </h2>
            <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mt-0.5">
              Preencha todos os campos obrigatórios
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 dark:text-slate-500 hover:bg-white dark:hover:bg-slate-800 hover:shadow-sm border border-transparent hover:border-slate-200 dark:hover:border-slate-700 transition-all cursor-pointer"
            title="Fechar"
          >
            <X size={20} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className={cn(
            'flex-1 overflow-y-auto touch-scroll',
            isMobileLayout ? 'px-5 py-5' : 'px-8 py-8'
          )}
        >
          <div className={cn(isMobileLayout ? 'space-y-8' : 'space-y-10')}>
            {/* Seção 1: Básico */}
            <div>
              <SectionHeader title="Identificação Básica" />
              <div className={cn('mt-5 grid gap-4 sm:gap-6', isMobileLayout ? 'grid-cols-1' : 'sm:grid-cols-2')}>
                <Input 
                  label="Nome Completo" 
                  value={formData.name || ''} 
                  onChange={v => setFormData({ ...formData, name: v })} 
                  required 
                  error={errors.name}
                />
                <Input 
                  label="Turma / Série" 
                  value={formData.class || ''} 
                  onChange={v => setFormData({ ...formData, class: v })} 
                  required 
                  error={errors.class}
                />
                <div>
                  <label className="mb-2 block text-[11px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
                    Ano Letivo da Tutoria <span className="text-blue-500 font-black">*</span>
                  </label>
                  <select
                    className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-base sm:text-sm font-bold text-slate-800 dark:text-slate-100 outline-none transition-all focus:border-blue-300 dark:focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40"
                    value={formData.academicYear || currentYear}
                    onChange={e => setFormData({ ...formData, academicYear: parseInt(e.target.value, 10) })}
                  >
                    {[currentYear + 1, currentYear, currentYear - 1, currentYear - 2, currentYear - 3, currentYear - 4].map(y => (
                      <option key={y} value={y}>
                        {y} {y === currentYear ? '(Ano Atual)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-2 block text-[11px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
                    Status do Aluno
                  </label>
                  <select
                    className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-base sm:text-sm font-bold text-slate-800 dark:text-slate-100 outline-none transition-all focus:border-blue-300 dark:focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40"
                    value={formData.isArchived ? 'archived' : 'active'}
                    onChange={e => {
                      const isArch = e.target.value === 'archived';
                      setFormData({ 
                        ...formData, 
                        isArchived: isArch,
                        archivedAt: isArch ? (formData.archivedAt || new Date().toISOString()) : undefined
                      });
                    }}
                  >
                    <option value="active">🟢 Ativo no Ano Letivo</option>
                    <option value="archived">📁 Arquivado (Histórico)</option>
                  </select>
                </div>
                <Input label="Data de Nascimento" type="date" value={formData.birthDate || ''} onChange={v => setFormData({ ...formData, birthDate: v })} />
                <Input label="Celular / WhatsApp" value={formData.phone || ''} onChange={v => setFormData({ ...formData, phone: v })} />
                <div className={isMobileLayout ? '' : 'sm:col-span-2'}>
                  <Input 
                    label="E-mail do Estudante (Institucional ou Pessoal)" 
                    type="email" 
                    value={formData.studentEmail || formData.email || ''} 
                    onChange={v => setFormData({ ...formData, studentEmail: v.trim().toLowerCase(), email: v.trim().toLowerCase() })} 
                  />
                </div>
                <div className={isMobileLayout ? '' : 'sm:col-span-2'}>
                  <Input label="Endereço Residencial" value={formData.address || ''} onChange={v => setFormData({ ...formData, address: v })} />
                </div>
                <div className={cn(isMobileLayout ? '' : 'sm:col-span-2', 'p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-col items-center sm:items-start gap-2.5')}>
                  <div>
                    <label className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Foto do Estudante e Ponto de Atenção
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Clique no avatar circular ou no ícone azul de câmera para tirar foto, carregar da galeria e escolher a borda de atenção.
                    </p>
                  </div>
                  <div className="pt-1">
                    <StudentPhotoManager
                      photoUrl={formData.photoUrl}
                      attentionBorderColor={formData.attentionBorderColor}
                      studentName={formData.name || 'Novo Aluno'}
                      size="lg"
                      showAttentionBadge={true}
                      onChangePhoto={url => setFormData({ ...formData, photoUrl: url })}
                      onChangeBorderColor={col => setFormData({ ...formData, attentionBorderColor: col })}
                    />
                  </div>
                </div>
                <div className={isMobileLayout ? '' : 'sm:col-span-2'}>
                  <Input 
                    label="E-mails dos Responsáveis (separe por vírgula)" 
                    value={parentEmailsText} 
                    onChange={v => {
                      setParentEmailsText(v);
                      setFormData(prev => ({ ...prev, parentEmails: extractValidEmails(v) }));
                    }} 
                  />
                </div>
                <div className={isMobileLayout ? '' : 'sm:col-span-2'}>
                  <Input 
                    label="Senha de Acesso da Família" 
                    value={formData.familyPassword || ''} 
                    onChange={v => setFormData({ ...formData, familyPassword: v })} 
                  />
                  <p className="mt-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500 leading-snug">
                    Esta senha será necessária para que a família consulte os dados (padrão: 123456).
                  </p>
                </div>
              </div>
            </div>

            {/* Seção 2: Tutoria */}
            <div>
              <SectionHeader title="Responsável pela Tutoria" />
              <div className={cn('mt-5 grid gap-4 sm:gap-6', isMobileLayout ? 'grid-cols-1' : 'sm:grid-cols-2')}>
                <Input 
                  label="Nome do Tutor" 
                  value={formData.tutorName || ''} 
                  onChange={v => setFormData({ ...formData, tutorName: v })} 
                  required 
                  error={errors.tutorName}
                />
                <Input label="Contato do Tutor" value={formData.tutorContact || ''} onChange={v => setFormData({ ...formData, tutorContact: v })} />
              </div>
            </div>

            {/* Seção 3: Família */}
            <div>
              <SectionHeader title="Núcleo Familiar" />
              <div className={cn('mt-5 grid gap-4 sm:gap-6', isMobileLayout ? 'grid-cols-1' : 'sm:grid-cols-2')}>
                <Input label="Nome do Pai" value={formData.family?.fatherName || ''} onChange={v => setNestedField('family.fatherName', v)} />
                <Input label="Contato do Pai" value={formData.family?.fatherPhone || ''} onChange={v => setNestedField('family.fatherPhone', v)} />
                <Input label="Nome da Mãe" value={formData.family?.motherName || ''} onChange={v => setNestedField('family.motherName', v)} />
                <Input label="Contato da Mãe" value={formData.family?.motherPhone || ''} onChange={v => setNestedField('family.motherPhone', v)} />
                <div className={isMobileLayout ? '' : 'sm:col-span-2'}>
                  <Input label="Irmãos e Coabitantes" value={formData.family?.siblings || ''} onChange={v => setNestedField('family.siblings', v)} />
                </div>
                <div className={isMobileLayout ? '' : 'sm:col-span-2'}>
                  <label className="mb-2 block text-[11px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">Contexto Familiar</label>
                  <textarea 
                    placeholder="Breve resumo sobre a situação familiar..."
                    className="w-full h-32 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-4 text-base sm:text-sm font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-900/40 focus:border-blue-300 dark:focus:border-blue-500 outline-none transition-all"
                    value={formData.family?.history || ''}
                    onChange={e => setNestedField('family.history', e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Seção 3: Visão de Futuro */}
            <div>
              <SectionHeader title="Projeto de Vida" />
              <div className="mt-6 space-y-6">
                <Input 
                  label="Sonhos (separe por vírgula)" 
                  value={formData.visionOfFuture?.dreams?.join(', ') || ''} 
                  onChange={v => setNestedField('visionOfFuture.dreams', v.split(',').map(s => s.trim()))} 
                />
                <Input 
                  label="Objetivos Atuais" 
                  value={formData.visionOfFuture?.lifeProject?.join(', ') || ''} 
                  onChange={v => setNestedField('visionOfFuture.lifeProject', v.split(',').map(s => s.trim()))} 
                />
              </div>
            </div>
          </div>
        </form>

        <div
          className={cn(
            'border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 shrink-0',
            isMobileLayout ? 'p-4 pb-safe' : 'p-6 sm:p-8'
          )}
        >
          <button
            type="button"
            onClick={handleSubmit}
            className="flex w-full min-h-[48px] items-center justify-center gap-3 rounded-xl bg-blue-600 py-3.5 font-black text-white shadow-lg shadow-blue-200 dark:shadow-none transition-all hover:bg-blue-700 active:scale-[0.98] cursor-pointer"
          >
            <Save size={20} />
            FINALIZAR CADASTRO
          </button>
        </div>
      </motion.div>
    </div>
  );
};

const SectionHeader: React.FC<{ title: string }> = ({ title }) => (
  <div className="flex items-center space-x-3">
    <div className="h-0.5 flex-1 bg-slate-100 dark:bg-slate-800" />
    <h3 className="font-black text-[11px] text-blue-600 dark:text-blue-400 uppercase tracking-[0.2em]">{title}</h3>
    <div className="h-0.5 flex-1 bg-slate-100 dark:bg-slate-800" />
  </div>
);

const Input: React.FC<{ label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; error?: string }> = ({ label, value, onChange, type = 'text', required, error }) => (
  <div>
    <label className="mb-2 block text-[11px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
      {label} {required && <span className="text-blue-500 font-black">*</span>}
    </label>
    <input
      type={type}
      required={required}
      className={cn(
        'w-full min-h-[46px] rounded-xl border bg-slate-50 dark:bg-slate-800 px-4 py-3 text-base sm:text-sm font-bold text-slate-800 dark:text-slate-100 outline-none transition-all',
        'border-slate-200 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-blue-50 dark:focus:ring-blue-900/40 focus:border-blue-300 dark:focus:border-blue-500',
        error && 'border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950/40 focus:ring-red-50 dark:focus:ring-red-900/40 focus:border-red-400'
      )}
      value={value}
      onChange={e => onChange(e.target.value)}
    />
    {error && <p className="mt-1 text-[10px] font-bold text-red-500 dark:text-red-400 tracking-wide uppercase">{error}</p>}
  </div>
);
