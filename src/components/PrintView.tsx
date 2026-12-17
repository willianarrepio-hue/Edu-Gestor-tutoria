import React, { useEffect } from 'react';
import { useDocument } from 'react-firebase-hooks/firestore';
import { doc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Student, TutoringEvolution, AcademicTracking, AgreementLog } from '../types';
import { cn, safeFormatDate } from '../lib/utils';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { QRCodeSVG } from 'qrcode.react';
import { Calendar, User, Phone, Trophy, Star, Award, Medal, Zap, TrendingDown, Printer } from 'lucide-react';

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

const PrintField: React.FC<{ label: string; value?: string; isLong?: boolean }> = ({ label, value, isLong }) => (
  <div className={cn("border-b border-slate-100 pb-2", isLong && "col-span-2")}>
    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{label}</p>
    <p className="text-sm font-bold text-slate-700">{value || 'N/A'}</p>
  </div>
);

const PrintTriple: React.FC<{ title: string; values?: string[] | string }> = ({ title, values }) => {
  const safeValues = Array.isArray(values) ? values : (typeof values === 'string' ? [values] : []);
  const filtered = safeValues.filter(v => v && typeof v === 'string' && v.trim() !== '');
  return (
    <div className="space-y-2">
      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-1">{title}</p>
      {filtered.length > 0 ? (
        <ul className="space-y-1">
          {filtered.map((v, i) => (
            <li key={i} className="text-xs font-bold text-slate-700 flex gap-2">
              <span className="text-blue-500 font-black">{i + 1}.</span> {v}
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-slate-300 italic">Sem registros</p>}
    </div>
  );
};

export const PrintView: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const studentId = params.get('id');

  const [studentDoc, studentLoading, studentError] = useDocument(studentId ? doc(db, 'students', studentId) : null);
  const [evolutionDoc, evolutionLoading, evolutionError] = useDocument(studentId ? doc(db, `students/${studentId}/evolution/current`) : null);
  const [academicDoc, academicLoading, academicError] = useDocument(studentId ? doc(db, `students/${studentId}/academic/current`) : null);
  const [agreementsDoc, agreementsLoading, agreementsError] = useDocument(studentId ? doc(db, `students/${studentId}/agreements/history`) : null);

  useEffect(() => {
    if (studentError) handleFirestoreError(studentError, OperationType.GET, `students/${studentId}`);
    if (evolutionError) handleFirestoreError(evolutionError, OperationType.GET, `students/${studentId}/evolution/current`);
    if (academicError) handleFirestoreError(academicError, OperationType.GET, `students/${studentId}/academic/current`);
    if (agreementsError) handleFirestoreError(agreementsError, OperationType.GET, `students/${studentId}/agreements/history`);
  }, [studentError, evolutionError, academicError, agreementsError, studentId]);

  if (studentLoading || evolutionLoading || academicLoading || agreementsLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-white">
        <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm font-bold text-slate-400 uppercase tracking-widest">Preparando Relatório...</p>
      </div>
    );
  }

  if (!studentId || !studentDoc?.exists()) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-white text-slate-400">
        <p className="text-lg font-bold">Estudante não encontrado.</p>
      </div>
    );
  }

  const currentStudent = { id: studentDoc.id, ...studentDoc.data() } as Student;
  const evolution = evolutionDoc?.data() as TutoringEvolution | undefined;
  const academic = academicDoc?.data() as AcademicTracking | undefined;
  const agreements = (agreementsDoc?.data()?.list || []) as AgreementLog[];

  return (
    <div className="p-8 bg-white min-h-screen font-sans text-slate-900 mx-auto max-w-[210mm]">
      {/* Document Header */}
      <div className="border-b-4 border-slate-900 pb-6 mb-8 flex justify-between items-start">
        <div className="flex-1 flex items-start gap-4">
          {currentStudent.photoUrl ? (
            <img 
              src={currentStudent.photoUrl} 
              alt={currentStudent.name} 
              className="w-16 h-16 rounded-full object-cover border-2 border-slate-900 shrink-0 mt-1 shadow-sm" 
            />
          ) : null}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <div className="w-8 h-8 bg-slate-900 rounded-lg" />
              <h1 className="text-xl font-black uppercase tracking-tight">RELATÓRIO DE ACOMPANHAMENTO INDIVIDUAL</h1>
            </div>
            <h2 className="text-3xl font-black uppercase tracking-tighter text-blue-800">{currentStudent.name}</h2>
            <div className="flex flex-wrap gap-x-6 gap-y-2 mt-4 text-sm font-bold text-slate-600">
               <p className="flex items-center gap-1.5"><Calendar size={14} className="text-slate-400" /> Turma: <span className="text-slate-900">{currentStudent.class}</span></p>
               <p className="flex items-center gap-1.5"><User size={14} className="text-slate-400" /> Tutor(a): <span className="text-slate-900">{currentStudent.tutorName}</span></p>
               {currentStudent.tutorContact && <p className="flex items-center gap-1.5"><Phone size={14} className="text-slate-400" /> <span className="text-slate-900">{currentStudent.tutorContact}</span></p>}
            </div>
          </div>
        </div>
        <div className="text-right flex flex-col items-end">
          <QRCodeSVG value={`${window.location.origin}${import.meta.env.BASE_URL}?family=${currentStudent.id}`} size={64} level="M" />
          <p className="text-[8px] font-black uppercase mt-2 text-slate-400">Portal do Estudante</p>
          <p className="text-xs font-bold text-slate-500 mt-2">Emissão: {format(new Date(), "dd/MM/yyyy")}</p>
        </div>
      </div>

      <div className="space-y-10">
        {/* I. DADOS DO ESTUDANTE E CONTEXTO */}
        <section className="page-break-inside-avoid">
          <h3 className="text-base font-black bg-slate-900 text-white px-4 py-1.5 uppercase tracking-widest mb-4 inline-block">I. DADOS DO ESTUDANTE E CONTEXTO</h3>
          <div className="grid grid-cols-2 gap-x-12 gap-y-4 mb-6">
            <div className="space-y-3">
              <PrintField label="1. Nome Completo" value={currentStudent.name} />
              <PrintField label="2. Turma Atual" value={currentStudent.class} />
              <PrintField label="3. Data de Nascimento" value={safeFormatDate(currentStudent.birthDate, "dd/MM/yyyy")} />
              <PrintField label="4. Telefone de Contato" value={currentStudent.phone} />
              <PrintField label="5. Endereço Residencial" value={currentStudent.address} />
            </div>
            <div className="space-y-3">
              <PrintField label="6. Responsáveis" value={`${currentStudent.family?.fatherName || ''} / ${currentStudent.family?.motherName || ''}`} />
              <PrintField label="Responsável Fone" value={`${currentStudent.family?.fatherPhone || ''} ${currentStudent.family?.motherPhone ? '/ ' + currentStudent.family.motherPhone : ''}`} />
              <PrintField label="E-mails Cadastrados" value={currentStudent.parentEmails?.join(', ')} />
              <PrintField label="Contexto Familiar" value={currentStudent.family?.history} isLong />
            </div>
          </div>
          
          <div className="grid grid-cols-2 gap-8 pt-4 border-t border-slate-100">
             <div>
               <p className="text-[10px] font-black text-slate-400 uppercase mb-3">Sonhos e Aspirações (Visão de Futuro)</p>
               <div className="space-y-2">
                 {(currentStudent.visionOfFuture?.dreams?.length ? currentStudent.visionOfFuture.dreams : ['-']).map((v, i) => (
                   <p key={i} className="text-sm font-bold text-slate-700 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100">• {v}</p>
                 ))}
               </div>
             </div>
             <div>
               <p className="text-[10px] font-black text-slate-400 uppercase mb-3">Projeto de Vida (Foco Atual)</p>
               <div className="space-y-2">
                 {(currentStudent.visionOfFuture?.lifeProject?.length ? currentStudent.visionOfFuture.lifeProject : ['-']).map((v, i) => (
                   <p key={i} className="text-sm font-bold text-slate-700 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-100">• {v}</p>
                 ))}
               </div>
             </div>
          </div>
        </section>

        {/* II. POTENCIALIDADES E DESENVOLVIMENTO */}
        <section className="page-break-inside-avoid">
          <h3 className="text-base font-black bg-blue-800 text-white px-4 py-1.5 uppercase tracking-widest mb-4 inline-block">II. POTENCIALIDADES E DESENVOLVIMENTO</h3>
          <div className="grid grid-cols-3 gap-6 mb-6">
            <PrintTriple title="7. Gostos e Preferências" values={evolution?.preferences} />
            <PrintTriple title="8. Virtudes" values={evolution?.virtues} />
            <PrintTriple title="9. Habilidades" values={evolution?.skills} />
          </div>
          <div className="grid grid-cols-2 gap-x-8 gap-y-6 pt-4 border-t border-slate-100">
            <PrintTriple title="10. Pontos Positivos Atuais" values={evolution?.positivePoints} />
            <PrintTriple title="11. Sugestões de Ação Positiva" values={evolution?.positiveActions} />
            <PrintTriple title="12. Fragilidades / Vulnerabilidades" values={evolution?.fragilities} />
            <PrintTriple title="13. Principais Pontos de Atenção" values={evolution?.attentionPoints} />
            <PrintTriple title="14. O que Fazer (Ações de Suporte)" values={evolution?.attentionActions} />
            <PrintTriple title="15. O que NÃO Fazer" values={evolution?.attentionDontDo} />
          </div>
        </section>

        {/* III. COMPROMISSOS E REGISTROS */}
        <section className="page-break-inside-avoid">
          <h3 className="text-base font-black bg-indigo-700 text-white px-4 py-1.5 uppercase tracking-widest mb-6 inline-block">III. COMPROMISSOS E REGISTROS DE TUTORIA</h3>
          <div className="grid grid-cols-2 gap-8 mb-8">
             <PrintTriple title="16. Combinados Gerais (A Fazer)" values={evolution?.agreementsToDo} />
             <PrintTriple title="17. Combinados Restritivos (Não Fazer)" values={evolution?.agreementsNotToDo} />
          </div>
          <div className="mb-10 page-break-inside-avoid">
            <p className="text-[10px] font-black text-slate-400 uppercase mb-3">18. Registros, Encaminhamentos e Histórico Cronológico</p>
            <div className="space-y-3">
               {evolution?.schoolOccurrences && (
                 <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 mb-6">
                   <p className="text-[9px] font-black text-slate-400 uppercase mb-2">Síntese de Ocorrências e Observações</p>
                   <p className="text-sm font-medium text-slate-700 leading-relaxed text-justify">
                     {Array.isArray(evolution.schoolOccurrences) ? evolution.schoolOccurrences.join(' | ') : evolution.schoolOccurrences}
                   </p>
                 </div>
               )}
               <div className="space-y-4">
                 {[
                   ...agreements.map(a => ({ ...a, timelineKind: 'agreement' as const })),
                   ...(academic?.achievements || []).map(a => ({ ...a, timelineKind: 'achievement' as const }))
                 ]
                 .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                 .map((item) => (
                   <div key={item.id} className="p-4 rounded-xl border border-slate-100 bg-white shadow-sm flex flex-col gap-2">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-2">
                           <span className={cn(
                             "text-[7px] font-black uppercase px-2 py-0.5 rounded",
                             item.timelineKind === 'achievement' ? "bg-amber-100 text-amber-700" : (
                               item.type === 'registro' ? "bg-blue-100 text-blue-700" :
                               item.type === 'ocorrencia' ? "bg-indigo-100 text-indigo-700" :
                               item.type === 'fazer' ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"
                             )
                           )}>
                             {item.timelineKind === 'achievement' ? `Destaque: ${item.type}` : item.type.toUpperCase()}
                           </span>
                           {item.timelineKind === 'agreement' && (item as any).category && <span className="text-[7px] font-bold text-slate-400 uppercase tracking-widest">• {(item as any).category}</span>}
                        </div>
                        <p className="text-[9px] font-black text-slate-400 font-mono tracking-tighter">{format(new Date(item.date), "dd/MM/yyyy")}</p>
                      </div>
                      {item.timelineKind === 'achievement' ? (
                        <p className="text-xs font-bold text-slate-800"><span className="text-amber-600 font-black">★ {item.title}:</span> {item.description}</p>
                      ) : (
                        <p className="text-xs font-medium text-slate-700 leading-relaxed italic">"{item.content}"</p>
                      )}
                   </div>
                 ))}
               </div>
            </div>
          </div>
        </section>

        {/* IV. PLANEJAMENTO E METAS */}
        <section className="page-break-inside-avoid">
          <h3 className="text-base font-black bg-blue-900 text-white px-4 py-1.5 uppercase tracking-widest mb-6 inline-block">IV. PLANEJAMENTO E METAS ESTRATÉGICAS</h3>
          <div className="grid grid-cols-2 gap-8">
            <div className="space-y-6">
              <PrintTriple title="19. Prioridades Acadêmicas de Curto Prazo" values={evolution?.academicPriorities} />
              <PrintTriple title="20. Combinados Acadêmicos" values={evolution?.academicAgreements} />
            </div>
            <div className="space-y-6">
              <PrintTriple title="21. Prioridades de Protagonismo" values={evolution?.protagonismPriorities} />
              <PrintTriple title="22. Combinados de Protagonismo" values={evolution?.protagonismAgreements} />
            </div>
          </div>
        </section>

        {/* V. DESEMPENHO ACADÊMICO */}
        <section className="page-break-inside-avoid">
          <h3 className="text-base font-black bg-emerald-700 text-white px-4 py-1.5 uppercase tracking-widest mb-8 inline-block">V. DESEMPENHO ACADÊMICO E FREQUÊNCIA</h3>
          <div className="grid grid-cols-4 gap-6 mb-10">
            <div className="col-span-1 p-6 bg-slate-50 rounded-2xl border-2 border-slate-200 text-center flex flex-col justify-center">
               <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-2 font-mono">Frequência Geral</p>
               <p className="text-5xl font-black text-slate-900 leading-none">{academic?.attendance || 0}<span className="text-2xl text-slate-400">%</span></p>
            </div>
            <div className="col-span-3">
               <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200">
                       <tr>
                         <th className="px-4 py-3 text-left font-black uppercase text-slate-500 tracking-widest">Matéria / Disciplina</th>
                         <th className="px-3 py-3 text-center font-black uppercase text-slate-400">B1</th>
                         <th className="px-3 py-3 text-center font-black uppercase text-slate-400">B2</th>
                         <th className="px-3 py-3 text-center font-black uppercase text-slate-400">B3</th>
                         <th className="px-3 py-3 text-center font-black uppercase text-slate-400">B4</th>
                         <th className="px-4 py-3 text-center font-black uppercase text-blue-600 bg-blue-50/50">Média</th>
                       </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                       {academic?.grades && Object.entries(academic.grades).length > 0 ? Object.entries(academic.grades).map(([name, g]: [string, any]) => (
                         <tr key={name} className="hover:bg-slate-50/50">
                           <td className="px-4 py-2.5 font-bold text-slate-800">{name}</td>
                           <td className={cn("px-3 py-2.5 text-center font-black", (g.q1 || 0) < 5 ? "text-red-600" : "text-slate-600")}>{g.q1 ?? '-'}</td>
                           <td className={cn("px-3 py-2.5 text-center font-black", (g.q2 || 0) < 5 ? "text-red-600" : "text-slate-600")}>{g.q2 ?? '-'}</td>
                           <td className={cn("px-3 py-2.5 text-center font-black", (g.q3 || 0) < 5 ? "text-red-600" : "text-slate-600")}>{g.q3 ?? '-'}</td>
                           <td className={cn("px-3 py-2.5 text-center font-black", (g.q4 || 0) < 5 ? "text-red-600" : "text-slate-600")}>{g.q4 ?? '-'}</td>
                           <td className="px-4 py-2.5 text-center font-black text-blue-700 bg-blue-50/20">{g.final?.toFixed(1) || '-'}</td>
                         </tr>
                       )) : (
                         <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400 italic">Sem notas registradas para o período.</td></tr>
                       )}
                    </tbody>
                  </table>
               </div>
            </div>
          </div>
        </section>
      </div>

      <div className="mt-20 pt-10 border-t-2 border-slate-900 flex justify-between items-end">
         <div className="space-y-1">
           <p className="text-[10px] font-black text-slate-900 uppercase">Assinatura do Tutor Responsável</p>
           <p className="text-xl font-black text-slate-400">__________________________________________</p>
           <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{currentStudent.tutorName}</p>
         </div>
         <div className="text-right">
           <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-2">EduManage Framework</p>
           <p className="text-[9px] font-bold text-slate-400">Pressione Ctrl+P para imprimir</p>
         </div>
      </div>

      {/* Floating Action Button for actual printing */}
      <div className="fixed bottom-8 right-8 print:hidden flex flex-col items-center gap-2">
        <button 
          onClick={() => window.print()}
          className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-600 text-white shadow-2xl shadow-blue-200 hover:bg-blue-700 hover:scale-110 active:scale-95 transition-all group"
          title="Imprimir Agora"
        >
          <Printer size={24} className="group-hover:animate-bounce" />
        </button>
        <span className="text-[10px] font-black uppercase text-blue-700 bg-blue-50 px-2 py-1 rounded-lg border border-blue-100">Imprimir</span>
      </div>
    </div>
  );
};
