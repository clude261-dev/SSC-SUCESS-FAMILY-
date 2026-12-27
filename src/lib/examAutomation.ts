import { ExamAiGradeItem, ExamAiReport, ExamAnswerFile, ExamItem, ExamSubmission, QuizQuestion } from '../types';

export interface AnswerKeyEntry {
  number: number;
  label: string;
  acceptedAnswers: string[];
  marks: number;
}

export interface AutomationBotStep {
  id: 'observer' | 'parser' | 'checker' | 'collector' | 'rechecker' | 'calculator' | 'announcer' | 'points';
  botNo: number;
  name: string;
  role: string;
  status: 'ok' | 'warn';
  detail: string;
}

export interface AutomationPipelineResult {
  report: ExamAiReport;
  botSteps: AutomationBotStep[];
  warnings: string[];
  percentage: number;
  passed: boolean;
  gradeLetter: string;
  computedPoints: number;
  announcementText: string;
  mentionPointText: string;
}

const BENGALI_TO_ENG_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const MCQ_LETTER_MAP: Record<string, string> = {
  'ক': 'ক',
  'খ': 'খ',
  'গ': 'গ',
  'ঘ': 'ঘ',
  a: 'ক',
  b: 'খ',
  c: 'গ',
  d: 'ঘ',
  '1': 'ক',
  '2': 'খ',
  '3': 'গ',
  '4': 'ঘ',
  'i': 'ক',
  'ii': 'খ',
  'iii': 'গ',
  'iv': 'ঘ',
};

const KEY_MARKER_PREFIX = '__KEY__:';

export function toEnglishDigits(input: string): string {
  return (input || '').replace(/[০-৯]/g, (ch) => BENGALI_TO_ENG_DIGITS[ch] ?? ch);
}

export function normalizeAnswerToken(raw: string): string {
  const cleaned = toEnglishDigits(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\(\)\[\]\{\}"'`।,;:!?_]/g, '')
    .replace(/\s+/g, ' ');
  return cleaned;
}

function normalizeMcqChoice(raw: string): string | null {
  const cleaned = normalizeAnswerToken(raw).replace(/\.$/, '');
  if (!cleaned) return null;
  if (MCQ_LETTER_MAP[cleaned]) return MCQ_LETTER_MAP[cleaned];
  const firstWord = cleaned.split(/\s+/)[0];
  if (firstWord && MCQ_LETTER_MAP[firstWord]) return MCQ_LETTER_MAP[firstWord];
  return null;
}

export function buildMentionTag(displayName: string, username?: string): string {
  const cleanUser = (username || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (cleanUser.length >= 2) return `@${cleanUser}`;
  const firstWord = (displayName || 'বন্ধু').trim().split(/\s+/)[0].replace(/[@,.:;!?]/g, '');
  return `@${firstWord || 'বন্ধু'}`;
}

export function computeGradeLetter(percentage: number, passed: boolean): string {
  if (!passed) return 'F';
  if (percentage >= 80) return 'A+';
  if (percentage >= 70) return 'A';
  if (percentage >= 60) return 'A-';
  if (percentage >= 50) return 'B';
  if (percentage >= 40) return 'C';
  return 'D';
}

export function computeExamPoints(percentage: number, passed: boolean, rank?: number): number {
  const base = Math.round(Math.max(0, Math.min(100, percentage)) / 10) * 2; // 0..20
  const passBonus = passed ? 5 : 0;
  const rankBonus = rank === 1 ? 10 : rank === 2 ? 7 : rank === 3 ? 5 : 0;
  return base + passBonus + rankBonus;
}

/**
 * Parse admin Answer Key text like:
 *   1. ক
 *   ২) খ
 *   3: ঢাকা | dhaka (2)
 *   4. 42 [3]
 */
export function parseAnswerKeyText(rawText: string): AnswerKeyEntry[] {
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const entries: AnswerKeyEntry[] = [];
  lines.forEach((line, idx) => {
    const normalizedLine = toEnglishDigits(line);
    const numMatch = normalizedLine.match(/^(?:q|প্রশ্ন)?\s*(\d{1,3})\s*[\.\)\:\-–]\s*(.+)$/i);
    const number = numMatch ? Math.max(1, Number(numMatch[1])) : idx + 1;
    let body = (numMatch ? numMatch[2] : line).trim();

    // Optional trailing marks like (2) or [5]
    let marks = 1;
    const markMatch = body.match(/[\(\[]\s*(\d{1,2})\s*(?:ম|নম্বর|marks?|pt)?\s*[\)\]]\s*$/i);
    if (markMatch) {
      marks = Math.max(1, Math.min(25, Number(markMatch[1]) || 1));
      body = body.slice(0, markMatch.index).trim();
    }

    const acceptedAnswers = body
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);

    if (acceptedAnswers.length === 0) return;
    entries.push({
      number,
      label: `প্রশ্ন ${number}`,
      acceptedAnswers,
      marks,
    });
  });
  return entries.slice(0, 50);
}

export function formatAnswerKeyToText(entries: AnswerKeyEntry[]): string {
  return entries
    .map((e) => {
      const markSuffix = e.marks > 1 ? ` (${e.marks})` : '';
      return `${e.number}. ${e.acceptedAnswers.join(' | ')}${markSuffix}`;
    })
    .join('\n');
}

/**
 * Store written Answer Key cleanly inside exam.questionsJson so zero Firestore rule changes are required.
 */
export function encodeAnswerKeyIntoQuestionsJson(entries: AnswerKeyEntry[]): string {
  const packed: QuizQuestion[] = entries.map((e) => ({
    question: String(e.number),
    options: e.acceptedAnswers.slice(0, 6),
    correctIndex: 0,
    explanation: `${KEY_MARKER_PREFIX}${e.marks}`,
  }));
  return JSON.stringify(packed);
}

export function decodeAnswerKeyFromExam(exam: ExamItem, mcqQuestions: QuizQuestion[]): AnswerKeyEntry[] {
  if (exam.examMode !== 'written' && mcqQuestions.length > 0) {
    return mcqQuestions.map((q, idx) => {
      const correctText = q.options[q.correctIndex] || '';
      const letter = ['ক', 'খ', 'গ', 'ঘ'][q.correctIndex] || '';
      const accepted = [correctText, letter].filter(Boolean);
      return {
        number: idx + 1,
        label: `প্রশ্ন ${idx + 1}`,
        acceptedAnswers: accepted,
        marks: 1,
      };
    });
  }

  try {
    const parsed = JSON.parse(exam.questionsJson || '[]');
    if (!Array.isArray(parsed)) return [];
    const entries: AnswerKeyEntry[] = [];
    parsed.forEach((row, idx) => {
      if (!row || typeof row !== 'object') return;
      const exp = typeof row.explanation === 'string' ? row.explanation : '';
      if (!exp.startsWith(KEY_MARKER_PREFIX)) return;
      const num = Math.max(1, Number(toEnglishDigits(String(row.question || idx + 1))) || idx + 1);
      const marks = Math.max(1, Math.min(25, Number(exp.slice(KEY_MARKER_PREFIX.length)) || 1));
      const opts = Array.isArray(row.options)
        ? row.options.filter((o: unknown): o is string => typeof o === 'string' && o.trim().length > 0)
        : [];
      if (opts.length === 0) return;
      entries.push({
        number: num,
        label: `প্রশ্ন ${num}`,
        acceptedAnswers: opts,
        marks,
      });
    });
    return entries;
  } catch {
    return [];
  }
}

/**
 * Bot 2 helper: Smartly parse numbered or line-by-line answers written by students.
 */
export function parseStudentWrittenAnswers(rawText: string): Map<number, string> {
  const map = new Map<number, string>();
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let foundNumbered = false;
  for (const line of lines) {
    const norm = toEnglishDigits(line);
    // Support inline comma-separated MCQ format like "1.ক, 2.খ, 3.গ"
    if (/[,\u0964;]\s*\d{1,3}\s*[\.\)\:\-–]/.test(norm)) {
      const parts = norm.split(/[,\u0964;]+/).map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        const m = part.match(/^(?:q|প্রশ্ন)?\s*(\d{1,3})\s*[\.\)\:\-–]\s*(.+)$/i);
        if (m) {
          foundNumbered = true;
          map.set(Math.max(1, Number(m[1])), m[2].trim());
        }
      }
      continue;
    }

    const m = norm.match(/^(?:q|প্রশ্ন)?\s*(\d{1,3})\s*[\.\)\:\-–]\s*(.+)$/i);
    if (m) {
      foundNumbered = true;
      map.set(Math.max(1, Number(m[1])), m[2].trim());
    }
  }

  // Fallback: if student wrote plain answers line-by-line with no numbers
  if (!foundNumbered && lines.length > 0) {
    lines.forEach((line, idx) => {
      map.set(idx + 1, line);
    });
  }
  return map;
}

function compareWrittenAnswer(studentRaw: string, acceptedAnswers: string[]): 'correct' | 'partial' | 'wrong' {
  const studentNorm = normalizeAnswerToken(studentRaw);
  if (!studentNorm) return 'wrong';

  const studentMcq = normalizeMcqChoice(studentRaw);

  for (const expRaw of acceptedAnswers) {
    const expNorm = normalizeAnswerToken(expRaw);
    if (!expNorm) continue;

    // 1. Exact normalized match
    if (studentNorm === expNorm) return 'correct';

    // 2. MCQ letter equivalent match (ক == A == 1, etc.)
    const expMcq = normalizeMcqChoice(expRaw);
    if (expMcq && studentMcq && expMcq === studentMcq && expNorm.length <= 2) {
      return 'correct';
    }

    // 3. Direct containment for short keywords (avoid matching single letters accidentally)
    if (expNorm.length >= 3 && (studentNorm.includes(expNorm) || expNorm.includes(studentNorm))) {
      return studentNorm.length >= Math.ceil(expNorm.length * 0.7) ? 'correct' : 'partial';
    }

    // 4. Token overlap for multi-word descriptive answers
    const expTokens = expNorm.split(/\s+/).filter((t) => t.length >= 2);
    if (expTokens.length >= 2) {
      const stuSet = new Set(studentNorm.split(/\s+/).filter(Boolean));
      const matched = expTokens.filter((t) => stuSet.has(t)).length;
      const ratio = matched / expTokens.length;
      if (ratio >= 0.75) return 'correct';
      if (ratio >= 0.4) return 'partial';
    }
  }

  return 'wrong';
}

function parseFiles(raw?: string): ExamAnswerFile[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function parsePickedMcq(raw?: string): Array<number | null> {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

/**
 * Full 8-Bot Deterministic Exam Automation Pipeline (Zero API Keys, Zero Cost, Instant)
 */
export function runExamAutomationPipeline(params: {
  exam: ExamItem;
  submission: ExamSubmission;
  mcqQuestions: QuizQuestion[];
  answerKey: AnswerKeyEntry[];
  studentName: string;
  studentUsername?: string;
  manualScoreOverride?: number | null;
  rank?: number;
}): AutomationPipelineResult {
  const { exam, submission, mcqQuestions, answerKey, studentName, studentUsername, manualScoreOverride, rank } = params;
  const isWritten = exam.examMode === 'written';
  const totalMarks = Math.max(1, Math.min(100, submission.totalQuestions || exam.questionCount || 20));
  const files = parseFiles(submission.answerFilesJson);
  const answerText = (submission.answerText || '').trim();
  const pickedMcq = parsePickedMcq(submission.answersJson);
  const warnings: string[] = [];
  const botSteps: AutomationBotStep[] = [];

  // --- BOT 1: পর্যবেক্ষক (Observer / দেখবে) ---
  const obsNotes: string[] = [];
  if (!isWritten) {
    const pickedCount = pickedMcq.filter((v) => v !== null && v !== undefined).length;
    obsNotes.push(`MCQ উত্তর ${pickedCount}/${mcqQuestions.length}টি`);
  }
  if (answerText) obsNotes.push(`লিখিত টেক্সট ${answerText.length} অক্ষর`);
  if (files.length > 0) obsNotes.push(`ছবি/ফাইল ${files.length}টি`);
  const hasAnything = obsNotes.length > 0;
  botSteps.push({
    id: 'observer',
    botNo: 1,
    name: 'পর্যবেক্ষক বট',
    role: 'দেখছে',
    status: hasAnything ? 'ok' : 'warn',
    detail: hasAnything ? obsNotes.join(' · ') : 'কোনো উত্তর বা ছবি পাওয়া যায়নি',
  });
  if (!hasAnything) warnings.push('কোনো লিখিত উত্তর বা ছবি সংযুক্ত নেই।');

  // --- BOT 2: পাঠক (Parser / বুঝবে) ---
  const parsedWrittenMap = parseStudentWrittenAnswers(answerText);
  if (isWritten) {
    botSteps.push({
      id: 'parser',
      botNo: 2,
      name: 'পাঠক বট',
      role: 'বুঝছে',
      status: parsedWrittenMap.size > 0 ? 'ok' : 'warn',
      detail:
        parsedWrittenMap.size > 0
          ? `${parsedWrittenMap.size}টি প্রশ্নের উত্তর শনাক্ত হয়েছে`
          : files.length > 0
          ? 'ছবি/PDF জমা আছে (টেক্সট না থাকায় উত্তরমালা মেলানো যায়নি)'
          : 'শনাক্ত করার মতো লিখিত উত্তর নেই',
    });
  } else {
    botSteps.push({
      id: 'parser',
      botNo: 2,
      name: 'পাঠক বট',
      role: 'বুঝছে',
      status: 'ok',
      detail: `${mcqQuestions.length}টি MCQ প্রশ্নের অপশন সাজানো হয়েছে`,
    });
  }

  // --- BOT 3: যাচাইকারী (Checker / যাচাই করবে) ---
  const items: ExamAiGradeItem[] = [];
  let correctCount = 0;
  let wrongCount = 0;
  let partialCount = 0;
  let earnedRaw = 0;
  let keyMaxMarks = 0;

  if (!isWritten && mcqQuestions.length > 0) {
    mcqQuestions.forEach((q, idx) => {
      keyMaxMarks += 1;
      const picked = pickedMcq[idx];
      const expectedText = q.options[q.correctIndex] || '—';
      if (picked === null || picked === undefined) {
        wrongCount += 1;
        items.push({
          questionLabel: `প্রশ্ন ${idx + 1}`,
          status: 'unanswered',
          studentAnswer: 'উত্তর দেওয়া হয়নি',
          expectedAnswer: expectedText,
          feedback: 'এই প্রশ্নটি ফাঁকা ছিল।',
        });
      } else if (picked === q.correctIndex) {
        correctCount += 1;
        earnedRaw += 1;
        items.push({
          questionLabel: `প্রশ্ন ${idx + 1}`,
          status: 'correct',
          studentAnswer: q.options[picked] || '—',
          expectedAnswer: expectedText,
          feedback: 'সঠিক উত্তর! (+১)',
        });
      } else {
        wrongCount += 1;
        items.push({
          questionLabel: `প্রশ্ন ${idx + 1}`,
          status: 'wrong',
          studentAnswer: q.options[picked] || '—',
          expectedAnswer: expectedText,
          feedback: q.explanation ? q.explanation.slice(0, 140) : 'ভুল উত্তর।',
        });
      }
    });
  } else if (answerKey.length > 0) {
    answerKey.forEach((entry) => {
      keyMaxMarks += entry.marks;
      const stuAns = parsedWrittenMap.get(entry.number) || '';
      const expectedText = entry.acceptedAnswers.join(' / ');
      if (!stuAns) {
        wrongCount += 1;
        items.push({
          questionLabel: entry.label,
          status: 'unanswered',
          studentAnswer: files.length > 0 ? 'খাতার ছবি দেখুন' : 'উত্তর নেই',
          expectedAnswer: expectedText,
          feedback: files.length > 0 ? 'লিখিত টেক্সটে নেই — ছবি মিলিয়ে দেখুন।' : 'এই প্রশ্নের উত্তর পাওয়া যায়নি।',
        });
        return;
      }
      const verdict = compareWrittenAnswer(stuAns, entry.acceptedAnswers);
      if (verdict === 'correct') {
        correctCount += 1;
        earnedRaw += entry.marks;
        items.push({
          questionLabel: entry.label,
          status: 'correct',
          studentAnswer: stuAns.slice(0, 180),
          expectedAnswer: expectedText.slice(0, 180),
          feedback: `সঠিক উত্তর! (+${entry.marks})`,
        });
      } else if (verdict === 'partial') {
        partialCount += 1;
        const half = entry.marks * 0.5;
        earnedRaw += half;
        items.push({
          questionLabel: entry.label,
          status: 'partial',
          studentAnswer: stuAns.slice(0, 180),
          expectedAnswer: expectedText.slice(0, 180),
          feedback: `আংশিক মিলেছে (+${half})`,
        });
      } else {
        wrongCount += 1;
        items.push({
          questionLabel: entry.label,
          status: 'wrong',
          studentAnswer: stuAns.slice(0, 180),
          expectedAnswer: expectedText.slice(0, 180),
          feedback: 'উত্তরমালার সাথে মেলেনি।',
        });
      }
    });
  } else {
    warnings.push('লিখিত পরীক্ষার উত্তরমালা (Answer Key) সেট করা নেই — হাতে নম্বর দিয়ে সেভ করতে পারবে।');
  }

  botSteps.push({
    id: 'checker',
    botNo: 3,
    name: 'যাচাইকারী বট',
    role: 'যাচাই করছে',
    status: items.length > 0 ? 'ok' : 'warn',
    detail:
      items.length > 0
        ? `সঠিক ${correctCount}টি · ভুল/বাকি ${wrongCount}টি${partialCount > 0 ? ` · আংশিক ${partialCount}টি` : ''}`
        : 'উত্তরমালা না থাকায় অটো ম্যাচ করা যায়নি',
  });

  // --- BOT 4: সংগ্রাহক (Collector / সবগুলোর তথ্য নেবে) ---
  const durationMin = Math.floor((submission.durationSeconds || 0) / 60);
  const durationSec = (submission.durationSeconds || 0) % 60;
  botSteps.push({
    id: 'collector',
    botNo: 4,
    name: 'তথ্য সংগ্রাহক বট',
    role: 'তথ্য নিচ্ছে',
    status: 'ok',
    detail: `মোট প্রশ্ন ${items.length || totalMarks} · সময় ${durationMin} মি. ${durationSec} সে. · ফাইল ${files.length}টি`,
  });

  // --- BOT 5: রিসেক (Rechecker / রিসেক করবে) ---
  let autoScore = 0;
  if (manualScoreOverride !== null && manualScoreOverride !== undefined && Number.isFinite(manualScoreOverride)) {
    autoScore = Math.round(manualScoreOverride);
  } else if (keyMaxMarks > 0) {
    // Scale proportionally only if answer key total differs from exam totalMarks
    autoScore =
      keyMaxMarks === totalMarks
        ? Math.round(earnedRaw)
        : Math.round((earnedRaw / keyMaxMarks) * totalMarks);
  } else {
    autoScore = Math.round(submission.score || 0);
  }
  const clampedScore = Math.max(0, Math.min(totalMarks, autoScore));

  if (clampedScore !== autoScore) {
    warnings.push(`নম্বর সীমার বাইরে ছিল — রিসেক করে ${clampedScore}/${totalMarks} করা হয়েছে।`);
  }
  if (isWritten && files.length > 0 && parsedWrittenMap.size === 0) {
    warnings.push('ছবি/PDF খাতা আছে — নম্বর চূড়ান্ত করার আগে ছবিটি একবার দেখে নাও।');
  }
  const unansweredCount = items.filter((i) => i.status === 'unanswered').length;
  if (unansweredCount > 0) {
    warnings.push(`${unansweredCount}টি প্রশ্নের উত্তর ফাঁকা ছিল।`);
  }
  if (answerKey.length > 0 && keyMaxMarks !== totalMarks && isWritten) {
    warnings.push(`উত্তরমালার মোট মান ${keyMaxMarks}, স্কেল করে পূর্ণমান ${totalMarks}-এ হিসাব হয়েছে।`);
  }
  botSteps.push({
    id: 'rechecker',
    botNo: 5,
    name: 'রিসেক বট',
    role: 'রিসেক করছে',
    status: warnings.length === 0 ? 'ok' : 'warn',
    detail: warnings.length === 0 ? 'সব হিসাব সঠিক — কোনো অসঙ্গতি নেই!' : `${warnings.length}টি সতর্কতা পাওয়া গেছে`,
  });

  // --- BOT 6: যোগকারী (Calculator / ফাইনাল যোগ করবে) ---
  const percentage = Math.round((clampedScore / totalMarks) * 100);
  const passed = percentage >= (exam.passPercent ?? 40);
  const gradeLetter = computeGradeLetter(percentage, passed);
  botSteps.push({
    id: 'calculator',
    botNo: 6,
    name: 'যোগকারী বট',
    role: 'ফাইনাল যোগ',
    status: 'ok',
    detail: `চূড়ান্ত: ${clampedScore}/${totalMarks} (${percentage}%) · গ্রেড ${gradeLetter} · ${passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}`,
  });

  // --- BOT 7: ঘোষক (Announcer / বলবে) ---
  const wrongLabels = items
    .filter((i) => i.status === 'wrong' || i.status === 'unanswered')
    .map((i) => i.questionLabel)
    .slice(0, 8);
  const summaryParts = [
    `অটো যাচাই সম্পন্ন: সঠিক ${correctCount}টি, ভুল/বাকি ${wrongCount}টি${partialCount > 0 ? `, আংশিক ${partialCount}টি` : ''}।`,
    `চূড়ান্ত: ${clampedScore}/${totalMarks} (${percentage}%, গ্রেড ${gradeLetter})।`,
  ];
  if (wrongLabels.length > 0) {
    summaryParts.push(`ভুল/বাকি: ${wrongLabels.join(', ')}।`);
  }
  const summary = summaryParts.join(' ');
  const announcementText = `📋 "${exam.title}" — ${studentName}: ${clampedScore}/${totalMarks} (${percentage}%, গ্রেড ${gradeLetter}) · ${passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}`;
  botSteps.push({
    id: 'announcer',
    botNo: 7,
    name: 'ঘোষক বট',
    role: 'বলবে',
    status: 'ok',
    detail: 'ফলাফল বার্তা ও চ্যাট ঘোষণা প্রস্তুত',
  });

  // --- BOT 8: পয়েন্ট ও মেনশন বট (Point & Mention Bot) ---
  const computedPoints = computeExamPoints(percentage, passed, rank);
  const tag = buildMentionTag(studentName, studentUsername);
  const mentionPointText =
    `🎉 ${tag} (${studentName}) — "${exam.title}" এর ফলাফল প্রকাশ!\n` +
    `📊 নম্বর: ${clampedScore}/${totalMarks} (${percentage}%) · গ্রেড: ${gradeLetter} · ${passed ? '✅ উত্তীর্ণ' : '❌ অনুত্তীর্ণ'}\n` +
    `✔️ সঠিক: ${correctCount} | ❌ ভুল/বাকি: ${wrongCount}${partialCount > 0 ? ` | ⚠️ আংশিক: ${partialCount}` : ''}\n` +
    `⭐ অর্জিত পয়েন্ট: +${computedPoints} পয়েন্ট!`;
  botSteps.push({
    id: 'points',
    botNo: 8,
    name: 'পয়েন্ট ও মেনশন বট',
    role: 'মেনশন + পয়েন্ট',
    status: 'ok',
    detail: `${tag} → +${computedPoints} পয়েন্ট ঘোষণা প্রস্তুত`,
  });

  const report: ExamAiReport = {
    totalMarks,
    suggestedScore: clampedScore,
    correctCount,
    wrongCount,
    partialCount,
    summary,
    items: items.slice(0, 20),
  };

  return {
    report,
    botSteps,
    warnings,
    percentage,
    passed,
    gradeLetter,
    computedPoints,
    announcementText,
    mentionPointText,
  };
}

export function buildBatchPointsAnnouncement(params: {
  exam: ExamItem;
  rows: Array<{
    displayName: string;
    username?: string;
    score: number;
    totalMarks: number;
    percentage: number;
    passed: boolean;
    gradeLetter: string;
    points: number;
    rank: number;
  }>;
}): string {
  const { exam, rows } = params;
  const header = `🏆 এক্সাম ফলাফল ও পয়েন্ট ঘোষণা — "${exam.title}" (মোট ${rows.length} জন)`;
  const lines = rows.slice(0, 15).map((r) => {
    const medal = r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : `#${r.rank}`;
    const tag = buildMentionTag(r.displayName, r.username);
    return `${medal} ${tag} (${r.displayName}) — ${r.score}/${r.totalMarks} (${r.percentage}%, ${r.gradeLetter}) · +${r.points} পয়েন্ট`;
  });
  if (rows.length > 15) {
    lines.push(`...এবং আরও ${rows.length - 15} জন পরীক্ষার্থী!`);
  }
  return [header, ...lines].join('\n');
}
