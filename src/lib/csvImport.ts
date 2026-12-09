import { Student, SubjectGrade } from '../types';

export type ImportMode = 'students' | 'grades';

export interface ParsedSpreadsheet {
  headers: string[];
  rows: string[][];
  delimiter: string;
}

export type StudentTargetField =
  | 'ignore'
  | 'name'
  | 'class'
  | 'birthDate'
  | 'phone'
  | 'studentEmail'
  | 'address'
  | 'motherName'
  | 'motherPhone'
  | 'fatherName'
  | 'fatherPhone'
  | 'parentEmails'
  | 'academicYear';

export type GradeTargetField =
  | 'ignore'
  | 'studentName'
  | 'studentClass'
  | 'subject'
  | 'q1'
  | 'q2'
  | 'q3'
  | 'q4'
  | 'attendance';

export interface MappedStudentImportRow {
  rowIndex: number;
  status: 'valid' | 'duplicate' | 'error';
  errorMessage?: string;
  studentData: Partial<Student>;
  matchedExistingId?: string;
}

export interface MappedGradeImportRow {
  rowIndex: number;
  status: 'valid' | 'unmatched' | 'error';
  errorMessage?: string;
  studentId?: string;
  studentName: string;
  studentClass: string;
  subject: string;
  grades: Partial<SubjectGrade>;
  attendance?: number;
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function normalizeStudentKey(name: string, className?: string): string {
  const cleanName = (name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  const cleanClass = (className || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  return cleanClass ? `${cleanName}::${cleanClass}` : cleanName;
}

export function detectDelimiter(sampleText: string): string {
  const firstLines = sampleText.split(/\r?\n/).slice(0, 5).join('\n');
  const counts: Record<string, number> = {
    ';': (firstLines.match(/;/g) || []).length,
    ',': (firstLines.match(/,/g) || []).length,
    '\t': (firstLines.match(/\t/g) || []).length
  };
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? best[0] : ';';
}

export function parseSpreadsheetText(rawText: string): ParsedSpreadsheet {
  const cleanedText = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleanedText) {
    return { headers: [], rows: [], delimiter: ';' };
  }

  const delimiter = detectDelimiter(cleanedText);
  const matrix: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanedText.length; i++) {
    const char = cleanedText[i];
    const nextChar = cleanedText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') i++;
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== '')) {
        matrix.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += char;
    }
  }

  if (currentCell !== '' || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c !== '')) {
      matrix.push(currentRow);
    }
  }

  if (matrix.length === 0) {
    return { headers: [], rows: [], delimiter };
  }

  const headers = matrix[0].map((h, idx) => h || `Coluna ${idx + 1}`);
  const rows = matrix.slice(1).map((row) =>
    headers.map((_, idx) => (row[idx] || '').trim())
  );

  return { headers, rows, delimiter };
}

export function autoMapStudentColumns(headers: string[]): StudentTargetField[] {
  return headers.map((header) => {
    const h = normalizeHeader(header);
    if (['nome', 'nomedoaluno', 'aluno', 'estudante', 'nomecompleto'].includes(h)) return 'name';
    if (['turma', 'serie', 'classe', 'anoserie', 'turmaserie'].includes(h)) return 'class';
    if (['datanascimento', 'nascimento', 'dtnasc', 'birthdate'].includes(h)) return 'birthDate';
    if (['telefone', 'celular', 'whatsapp', 'tel', 'fone', 'contato'].includes(h)) return 'phone';
    if (['email', 'emailaluno', 'emaildoestudante', 'emailinstitucional'].includes(h)) return 'studentEmail';
    if (['endereco', 'enderecoresidencial', 'logradouro', 'rua'].includes(h)) return 'address';
    if (['mae', 'nomedamae', 'responsavel1'].includes(h)) return 'motherName';
    if (['telefonemae', 'celulardamae', 'contatomae', 'telmae'].includes(h)) return 'motherPhone';
    if (['pai', 'nomedopai', 'responsavel2'].includes(h)) return 'fatherName';
    if (['telefonepai', 'celulardopai', 'contatopai', 'telpai'].includes(h)) return 'fatherPhone';
    if (['emailresponsavel', 'emailsresponsaveis', 'emailpais', 'parentemails'].includes(h)) return 'parentEmails';
    if (['ano', 'anoletivo', 'academicyear'].includes(h)) return 'academicYear';
    return 'ignore';
  });
}

export function autoMapGradeColumns(headers: string[]): GradeTargetField[] {
  return headers.map((header) => {
    const h = normalizeHeader(header);
    if (['nome', 'nomedoaluno', 'aluno', 'estudante', 'nomecompleto'].includes(h)) return 'studentName';
    if (['turma', 'serie', 'classe', 'anoserie', 'turmaserie'].includes(h)) return 'studentClass';
    if (['disciplina', 'materia', 'componentecurricular', 'componente'].includes(h)) return 'subject';
    if (['1bim', '1bimestre', 'b1', 'q1', 'nota1', '1b'].includes(h)) return 'q1';
    if (['2bim', '2bimestre', 'b2', 'q2', 'nota2', '2b'].includes(h)) return 'q2';
    if (['3bim', '3bimestre', 'b3', 'q3', 'nota3', '3b'].includes(h)) return 'q3';
    if (['4bim', '4bimestre', 'b4', 'q4', 'nota4', '4b'].includes(h)) return 'q4';
    if (['frequencia', 'freq', 'assiduidade', 'attendance', 'presenca'].includes(h)) return 'attendance';
    return 'ignore';
  });
}

function parseBrazilianDate(raw: string): string | undefined {
  const clean = (raw || '').trim();
  if (!clean) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const brMatch = clean.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (brMatch) {
    const day = brMatch[1].padStart(2, '0');
    const month = brMatch[2].padStart(2, '0');
    const year = brMatch[3].length === 2 ? `20${brMatch[3]}` : brMatch[3];
    return `${year}-${month}-${day}`;
  }
  return clean;
}

function parseNumberFlexible(raw: string, min = 0, max = 10): number | undefined {
  const clean = (raw || '').trim().replace('%', '').replace(',', '.');
  if (!clean) return undefined;
  const parsed = Number(clean);
  if (isNaN(parsed)) return undefined;
  return Math.max(min, Math.min(max, Number(parsed.toFixed(1))));
}

function capitalizeName(str: string): string {
  return str
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function buildStudentImportPreview(params: {
  rows: string[][];
  mapping: StudentTargetField[];
  existingStudents: Student[];
  currentUser: { uid: string; displayName?: string | null; email?: string | null };
  defaultAcademicYear: number;
}): MappedStudentImportRow[] {
  const { rows, mapping, existingStudents, currentUser, defaultAcademicYear } = params;
  const existingByKey = new Map<string, Student>();
  existingStudents.forEach((s) => {
    existingByKey.set(normalizeStudentKey(s.name, s.class), s);
  });

  const seenInBatch = new Set<string>();
  const normalizedUserEmail = (currentUser.email || '').trim().toLowerCase();

  return rows.map((row, idx) => {
    const values: Partial<Record<StudentTargetField, string>> = {};
    mapping.forEach((field, colIdx) => {
      if (field !== 'ignore' && row[colIdx]) {
        values[field] = row[colIdx].trim();
      }
    });

    const rawName = values.name || '';
    const rawClass = values.class || '';

    if (!rawName) {
      return {
        rowIndex: idx + 1,
        status: 'error',
        errorMessage: 'Nome do estudante ausente.',
        studentData: {}
      };
    }

    if (!rawClass) {
      return {
        rowIndex: idx + 1,
        status: 'error',
        errorMessage: 'Turma/Série ausente.',
        studentData: { name: capitalizeName(rawName) }
      };
    }

    const formattedName = capitalizeName(rawName);
    const key = normalizeStudentKey(formattedName, rawClass);
    const existingMatch = existingByKey.get(key);
    const isDuplicateInBatch = seenInBatch.has(key);
    seenInBatch.add(key);

    const parsedYear = values.academicYear ? parseInt(values.academicYear, 10) : defaultAcademicYear;
    const parentEmailsList = (values.parentEmails || '')
      .split(/[;,]/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@'));

    const studentEmail = values.studentEmail?.toLowerCase() || '';

    const studentData: Partial<Student> = {
      name: formattedName,
      class: rawClass.trim(),
      academicYear: !isNaN(parsedYear) && parsedYear > 2000 ? parsedYear : defaultAcademicYear,
      isArchived: false,
      isActive: true,
      tutorId: currentUser.uid,
      tutorName: capitalizeName(currentUser.displayName || 'Tutor Responsável'),
      tutorContact: normalizedUserEmail,
      createdBy: normalizedUserEmail,
      birthDate: parseBrazilianDate(values.birthDate || ''),
      phone: values.phone || '',
      studentEmail: studentEmail || undefined,
      email: studentEmail || undefined,
      address: values.address || '',
      parentEmails: parentEmailsList.length > 0 ? parentEmailsList : undefined,
      familyPassword: '123456',
      familyAccessStatus: 'approved',
      visionOfFuture: { dreams: [], lifeProject: [] },
      family: {
        motherName: values.motherName ? capitalizeName(values.motherName) : '',
        motherPhone: values.motherPhone || '',
        fatherName: values.fatherName ? capitalizeName(values.fatherName) : '',
        fatherPhone: values.fatherPhone || ''
      },
      updatedAt: new Date().toISOString()
    };

    if (existingMatch || isDuplicateInBatch) {
      return {
        rowIndex: idx + 1,
        status: 'duplicate',
        errorMessage: existingMatch
          ? 'Estudante já cadastrado nesta turma.'
          : 'Linha duplicada nesta mesma planilha.',
        studentData,
        matchedExistingId: existingMatch?.id
      };
    }

    return {
      rowIndex: idx + 1,
      status: 'valid',
      studentData
    };
  });
}

export function buildGradeImportPreview(params: {
  rows: string[][];
  mapping: GradeTargetField[];
  existingStudents: Student[];
}): MappedGradeImportRow[] {
  const { rows, mapping, existingStudents } = params;

  const byNameAndClass = new Map<string, Student>();
  const byNameOnly = new Map<string, Student[]>();

  existingStudents.forEach((s) => {
    byNameAndClass.set(normalizeStudentKey(s.name, s.class), s);
    const nameOnlyKey = normalizeStudentKey(s.name);
    const list = byNameOnly.get(nameOnlyKey) || [];
    list.push(s);
    byNameOnly.set(nameOnlyKey, list);
  });

  return rows.map((row, idx) => {
    const values: Partial<Record<GradeTargetField, string>> = {};
    mapping.forEach((field, colIdx) => {
      if (field !== 'ignore' && row[colIdx]) {
        values[field] = row[colIdx].trim();
      }
    });

    const studentName = values.studentName || '';
    const studentClass = values.studentClass || '';
    const subject = values.subject || '';

    if (!studentName) {
      return {
        rowIndex: idx + 1,
        status: 'error',
        errorMessage: 'Nome do estudante ausente.',
        studentName: '',
        studentClass,
        subject,
        grades: {}
      };
    }

    const q1 = parseNumberFlexible(values.q1 || '', 0, 10);
    const q2 = parseNumberFlexible(values.q2 || '', 0, 10);
    const q3 = parseNumberFlexible(values.q3 || '', 0, 10);
    const q4 = parseNumberFlexible(values.q4 || '', 0, 10);
    const attendance = parseNumberFlexible(values.attendance || '', 0, 100);

    const hasAnyGrade = [q1, q2, q3, q4].some((n) => n !== undefined);

    if (!subject && hasAnyGrade) {
      return {
        rowIndex: idx + 1,
        status: 'error',
        errorMessage: 'Disciplina não informada para as notas.',
        studentName,
        studentClass,
        subject: '',
        grades: {}
      };
    }

    if (!hasAnyGrade && attendance === undefined) {
      return {
        rowIndex: idx + 1,
        status: 'error',
        errorMessage: 'Nenhuma nota ou frequência informada.',
        studentName,
        studentClass,
        subject,
        grades: {}
      };
    }

    let matched: Student | undefined;
    if (studentClass) {
      matched = byNameAndClass.get(normalizeStudentKey(studentName, studentClass));
    }
    if (!matched) {
      const candidates = byNameOnly.get(normalizeStudentKey(studentName)) || [];
      if (candidates.length === 1) {
        matched = candidates[0];
      }
    }

    if (!matched) {
      return {
        rowIndex: idx + 1,
        status: 'unmatched',
        errorMessage: 'Estudante não localizado na sua lista vinculada.',
        studentName,
        studentClass,
        subject,
        grades: { q1, q2, q3, q4 },
        attendance
      };
    }

    return {
      rowIndex: idx + 1,
      status: 'valid',
      studentId: matched.id,
      studentName: matched.name,
      studentClass: matched.class,
      subject: subject ? capitalizeName(subject) : '',
      grades: { q1, q2, q3, q4 },
      attendance
    };
  });
}

export function downloadStudentTemplateCsv() {
  const header = 'Nome;Turma;Data Nascimento;Telefone;E-mail Aluno;Nome da Mãe;Telefone Mãe;Nome do Pai;Telefone Pai;E-mails Responsáveis;Ano Letivo';
  const sample = 'Ana Clara Souza;3º Ano A;15/03/2009;(11) 99999-1111;ana@aluno.educacao.sp.gov.br;Maria Souza;(11) 98888-2222;Carlos Souza;(11) 97777-3333;maria.souza@email.com;2026';
  const csv = '\uFEFF' + `${header}\r\n${sample}`;
  triggerCsvDownload(csv, 'modelo_importacao_alunos_edumanage.csv');
}

export function downloadGradesTemplateCsv() {
  const header = 'Nome;Turma;Disciplina;1º Bim;2º Bim;3º Bim;4º Bim;Frequência (%)';
  const sample = 'Ana Clara Souza;3º Ano A;Matemática;7,5;8,0;;;92';
  const csv = '\uFEFF' + `${header}\r\n${sample}`;
  triggerCsvDownload(csv, 'modelo_importacao_notas_edumanage.csv');
}

function triggerCsvDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
