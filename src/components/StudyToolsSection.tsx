import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  Check,
  Copy,
  Layers,
  RotateCcw,
  Shuffle,
} from 'lucide-react';

type StudyToolTab = 'gpa' | 'routine' | 'flashcards';
type SscGroup = 'Science' | 'Commerce' | 'Humanities';

interface SubjectMarkRow {
  id: string;
  name: string;
  marks: string;
  isFourth?: boolean;
}

const GROUP_SUBJECTS: Record<SscGroup, SubjectMarkRow[]> = {
  Science: [
    { id: 'ban', name: 'বাংলা (১ম ও ২য়)', marks: '82' },
    { id: 'eng', name: 'ইংরেজি (১ম ও ২য়)', marks: '80' },
    { id: 'math', name: 'সাধারণ গণিত', marks: '85' },
    { id: 'rel', name: 'ধর্ম ও নৈতিক শিক্ষা', marks: '88' },
    { id: 'ict', name: 'তথ্য ও যোগাযোগ প্রযুক্তি', marks: '84' },
    { id: 'bgs', name: 'বাংলাদেশ ও বিশ্বপরিচয়', marks: '80' },
    { id: 'phy', name: 'পদার্থবিজ্ঞান', marks: '83' },
    { id: 'che', name: 'রসায়ন', marks: '81' },
    { id: 'bio', name: 'জীববিজ্ঞান', marks: '86' },
    { id: 'opt', name: 'উচ্চতর গণিত (৪র্থ বিষয়)', marks: '84', isFourth: true },
  ],
  Commerce: [
    { id: 'ban', name: 'বাংলা (১ম ও ২য়)', marks: '80' },
    { id: 'eng', name: 'ইংরেজি (১ম ও ২য়)', marks: '78' },
    { id: 'math', name: 'সাধারণ গণিত', marks: '75' },
    { id: 'rel', name: 'ধর্ম ও নৈতিক শিক্ষা', marks: '86' },
    { id: 'ict', name: 'তথ্য ও যোগাযোগ প্রযুক্তি', marks: '82' },
    { id: 'sci', name: 'সাধারণ বিজ্ঞান', marks: '79' },
    { id: 'acc', name: 'হিসাববিজ্ঞান', marks: '85' },
    { id: 'fin', name: 'ফিন্যান্স ও ব্যাংকিং', marks: '82' },
    { id: 'ent', name: 'ব্যবসায় উদ্যোগ', marks: '84' },
    { id: 'opt', name: 'কৃষি শিক্ষা (৪র্থ বিষয়)', marks: '85', isFourth: true },
  ],
  Humanities: [
    { id: 'ban', name: 'বাংলা (১ম ও ২য়)', marks: '81' },
    { id: 'eng', name: 'ইংরেজি (১ম ও ২য়)', marks: '76' },
    { id: 'math', name: 'সাধারণ গণিত', marks: '72' },
    { id: 'rel', name: 'ধর্ম ও নৈতিক শিক্ষা', marks: '88' },
    { id: 'ict', name: 'তথ্য ও যোগাযোগ প্রযুক্তি', marks: '80' },
    { id: 'sci', name: 'সাধারণ বিজ্ঞান', marks: '78' },
    { id: 'his', name: 'বাংলাদেশের ইতিহাস', marks: '82' },
    { id: 'geo', name: 'ভূগোল ও পরিবেশ', marks: '84' },
    { id: 'civ', name: 'পৌরনীতি ও নাগরিকতা', marks: '80' },
    { id: 'opt', name: 'কৃষি শিক্ষা (৪র্থ বিষয়)', marks: '85', isFourth: true },
  ],
};

function marksToGradePoint(marks: number): { gp: number; letter: string } {
  if (marks >= 80) return { gp: 5.0, letter: 'A+' };
  if (marks >= 70) return { gp: 4.0, letter: 'A' };
  if (marks >= 60) return { gp: 3.5, letter: 'A-' };
  if (marks >= 50) return { gp: 3.0, letter: 'B' };
  if (marks >= 40) return { gp: 2.0, letter: 'C' };
  if (marks >= 33) return { gp: 1.0, letter: 'D' };
  return { gp: 0.0, letter: 'F' };
}

function gpaToLetter(gpa: number): string {
  if (gpa >= 5.0) return 'A+';
  if (gpa >= 4.0) return 'A';
  if (gpa >= 3.5) return 'A-';
  if (gpa >= 3.0) return 'B';
  if (gpa >= 2.0) return 'C';
  if (gpa >= 1.0) return 'D';
  return 'F';
}

interface RoutineDay {
  day: string;
  morning: string;
  evening: string;
  night: string;
}

const ROUTINE_PRESETS: Record<SscGroup, RoutineDay[]> = {
  Science: [
    { day: 'শনিবার', morning: 'গণিত (অধ্যায় অনুশীলন)', evening: 'পদার্থবিজ্ঞান', night: 'বাংলা ১ম ও ২য়' },
    { day: 'রবিবার', morning: 'ইংরেজি গ্রামার', evening: 'রসায়ন', night: 'জীববিজ্ঞান' },
    { day: 'সোমবার', morning: 'উচ্চতর গণিত', evening: 'গণিত (CQ/MCQ)', night: 'ICT' },
    { day: 'মঙ্গলবার', morning: 'পদার্থবিজ্ঞান (ম্যাথ)', evening: 'বাংলাদেশ ও বিশ্বপরিচয়', night: 'ইংরেজি রাইটিং' },
    { day: 'বুধবার', morning: 'রসায়ন (সমীকরণ)', evening: 'জীববিজ্ঞান (চিত্র)', night: 'ধর্ম ও নৈতিক' },
    { day: 'বৃহস্পতিবার', morning: 'মডেল টেস্ট রিভিশন', evening: 'দুর্বল টপিক চর্চা', night: 'কুইজ প্র্যাকটিস' },
    { day: 'শুক্রবার', morning: 'পূর্ণাঙ্গ পরীক্ষা', evening: 'বিশ্রাম ও ভুল সংশোধন', night: 'আগামী সপ্তাহের পরিকল্পনা' },
  ],
  Commerce: [
    { day: 'শনিবার', morning: 'হিসাববিজ্ঞান', evening: 'সাধারণ গণিত', night: 'বাংলা ১ম ও ২য়' },
    { day: 'রবিবার', morning: 'ইংরেজি গ্রামার', evening: 'ফিন্যান্স ও ব্যাংকিং', night: 'ব্যবসায় উদ্যোগ' },
    { day: 'সোমবার', morning: 'হিসাববিজ্ঞান (ম্যাথ)', evening: 'ICT', night: 'সাধারণ বিজ্ঞান' },
    { day: 'মঙ্গলবার', morning: 'গণিত (MCQ/CQ)', evening: 'ফিন্যান্স (অংক)', night: 'ইংরেজি রাইটিং' },
    { day: 'বুধবার', morning: 'ব্যবসায় উদ্যোগ', evening: 'বাংলা ব্যাকরণ', night: 'ধর্ম ও নৈতিক' },
    { day: 'বৃহস্পতিবার', morning: 'মডেল টেস্ট রিভিশন', evening: 'দুর্বল অধ্যায়', night: 'কুইজ প্র্যাকটিস' },
    { day: 'শুক্রবার', morning: 'সাপ্তাহিক পরীক্ষা', evening: 'বিশ্রাম ও রিভিউ', night: 'নোট সাজানো' },
  ],
  Humanities: [
    { day: 'শনিবার', morning: 'সাধারণ গণিত', evening: 'বাংলাদেশের ইতিহাস', night: 'বাংলা ১ম ও ২য়' },
    { day: 'রবিবার', morning: 'ইংরেজি গ্রামার', evening: 'ভূগোল ও পরিবেশ', night: 'পৌরনীতি' },
    { day: 'সোমবার', morning: 'সাধারণ বিজ্ঞান', evening: 'ইতিহাস (CQ)', night: 'ICT' },
    { day: 'মঙ্গলবার', morning: 'গণিত চর্চা', evening: 'পৌরনীতি ও নাগরিকতা', night: 'ইংরেজি রাইটিং' },
    { day: 'বুধবার', morning: 'ভূগোল (মানচিত্র)', evening: 'বাংলা ব্যাকরণ', night: 'ধর্ম ও নৈতিক' },
    { day: 'বৃহস্পতিবার', morning: 'মডেল টেস্ট রিভিশন', evening: 'সাজেশন পড়া', night: 'কুইজ প্র্যাকটিস' },
    { day: 'শুক্রবার', morning: 'সাপ্তাহিক পরীক্ষা', evening: 'বিশ্রাম ও ভুল সংশোধন', night: 'পরের সপ্তাহের টার্গেট' },
  ],
};

interface Flashcard {
  id: string;
  subject: string;
  front: string;
  back: string;
  tip: string;
}

const SSC_FLASHCARDS: Flashcard[] = [
  {
    id: 'm1',
    subject: 'গণিত',
    front: 'sin²θ + cos²θ = ?',
    back: '1 (এবং sec²θ - tan²θ = 1, cosec²θ - cot²θ = 1)',
    tip: 'ত্রিকোণমিতিক প্রমাণে বামপক্ষকে sin ও cos-এ নিলে দ্রুত মেলে।',
  },
  {
    id: 'm2',
    subject: 'গণিত',
    front: '(a + b)³ এর মান নির্ণয়ের সূত্র কী?',
    back: 'a³ + b³ + 3ab(a + b)',
    tip: 'মান নির্ণয়ে a³ + b³ = (a+b)³ - 3ab(a+b) বেশি আসে।',
  },
  {
    id: 'm3',
    subject: 'গণিত',
    front: 'সিলিন্ডারের বক্রতলের ক্ষেত্রফল কত?',
    back: '2πrh (এবং সম্পূর্ণ তলের ক্ষেত্রফল 2πr(r + h))',
    tip: 'আয়তন = πr²h; পরিমিতির প্রশ্নে একক (cm/m) চেক করো।',
  },
  {
    id: 'p1',
    subject: 'পদার্থবিজ্ঞান',
    front: 'গতির ৪টি প্রধান সমীকরণ কী কী?',
    back: 'v = u + at · s = ut + ½at² · v² = u² + 2as · s = ((u+v)/2)t',
    tip: 'স্থির অবস্থান থেকে যাত্রা করলে u = 0 বসাবে।',
  },
  {
    id: 'p2',
    subject: 'পদার্থবিজ্ঞান',
    front: 'ওহমের সূত্র (Ohm’s Law) ও ক্ষমতা (P)?',
    back: 'V = IR · P = VI = I²R = V²/R',
    tip: 'শ্রেণি বর্তনীতে I সমান থাকে, সমান্তরালে V সমান থাকে।',
  },
  {
    id: 'c1',
    subject: 'রসায়ন',
    front: 'মোল সংখ্যা (n) নির্ণয়ের ৩টি সূত্র কী?',
    back: 'n = W/M = V(লিটারে)/22.4 = N/(6.023×10²³)',
    tip: 'STP-তে যেকোনো গ্যাসের ১ মোলের আয়তন 22.4 লিটার।',
  },
  {
    id: 'c2',
    subject: 'রসায়ন',
    front: 'pH স্কেলে এসিড, ক্ষার ও নিরপেক্ষ মান কত?',
    back: 'pH < 7 এসিড · pH = 7 নিরপেক্ষ · pH > 7 ক্ষার',
    tip: 'pH যত কম, এসিডের তীব্রতা তত বেশি।',
  },
  {
    id: 'b1',
    subject: 'বাংলা',
    front: 'সমাস মোট কয় প্রকার ও কী কী?',
    back: '৬ প্রকার: দ্বন্দ্ব, কর্মধারয়, তৎপুরুষ, বহুব্রীহি, দ্বিগু, অব্যয়ীভাব।',
    tip: 'পূর্বপদ প্রধান = অব্যয়ীভাব; উভয়পদ প্রধান = দ্বন্দ্ব; অন্যপদ প্রধান = বহুব্রীহি।',
  },
  {
    id: 'e1',
    subject: 'ইংরেজি',
    front: 'No sooner had ... এর সাথে কোন Conjunction বসে?',
    back: 'than (Hardly/Scarcely had ... when)',
    tip: 'had এর পর V3 এবং than/when এর পর V2 (Past Indefinite) বসে।',
  },
  {
    id: 'i1',
    subject: 'ICT',
    front: 'বুলিয়ান অ্যালজেব্রায় ডি-মরগানের ২টি সূত্র কী?',
    back: '(A + B)′ = A′ · B′  এবং  (A · B)′ = A′ + B′',
    tip: 'বার (′) ভাঙলে চিহ্ন বদলে যায় (+ থেকে · এবং · থেকে +)।',
  },
];

const ROUTINE_STORAGE_KEY = 'ssc_weekly_routine_v1';

export function StudyToolsSection() {
  const [tab, setTab] = useState<StudyToolTab>('gpa');

  // --- GPA Calculator State ---
  const [group, setGroup] = useState<SscGroup>('Science');
  const [rows, setRows] = useState<SubjectMarkRow[]>(GROUP_SUBJECTS.Science);

  function switchGroup(nextGroup: SscGroup) {
    setGroup(nextGroup);
    setRows(GROUP_SUBJECTS[nextGroup].map((r) => ({ ...r })));
  }

  const gpaResult = useMemo(() => {
    const compulsory = rows.filter((r) => !r.isFourth);
    const fourth = rows.find((r) => r.isFourth);

    let failed = false;
    let compulsoryPoints = 0;
    let totalMarks = 0;
    let aPlusCount = 0;

    for (const r of compulsory) {
      const m = Math.max(0, Math.min(100, Number(r.marks) || 0));
      totalMarks += m;
      const { gp } = marksToGradePoint(m);
      if (gp === 0) failed = true;
      if (gp === 5) aPlusCount += 1;
      compulsoryPoints += gp;
    }

    let bonus = 0;
    if (fourth) {
      const fm = Math.max(0, Math.min(100, Number(fourth.marks) || 0));
      totalMarks += fm;
      const { gp: fgp } = marksToGradePoint(fm);
      if (fgp === 5) aPlusCount += 1;
      bonus = Math.max(0, fgp - 2.0);
    }

    if (failed) {
      return { gpa: 0, letter: 'F', totalMarks, avgMarks: totalMarks / rows.length, aPlusCount, failed: true, bonus };
    }
    const rawGpa = (compulsoryPoints + bonus) / compulsory.length;
    const gpa = Math.min(5.0, rawGpa);
    return {
      gpa,
      letter: gpaToLetter(gpa),
      totalMarks,
      avgMarks: totalMarks / rows.length,
      aPlusCount,
      failed: false,
      bonus,
    };
  }, [rows]);

  // --- Weekly Routine State ---
  const [routine, setRoutine] = useState<RoutineDay[]>(() => {
    try {
      const saved = localStorage.getItem(ROUTINE_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as RoutineDay[];
    } catch {
      // ignore storage errors
    }
    return ROUTINE_PRESETS.Science;
  });
  const [copiedRoutine, setCopiedRoutine] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(ROUTINE_STORAGE_KEY, JSON.stringify(routine));
    } catch {
      // ignore storage errors
    }
  }, [routine]);

  function updateRoutineCell(idx: number, field: 'morning' | 'evening' | 'night', value: string) {
    setRoutine((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)));
  }

  async function copyRoutine() {
    const lines = [
      'SSC Success Point Family — আমার সাপ্তাহিক পড়ার রুটিন:',
      ...routine.map((r) => `• ${r.day}: সকাল (${r.morning}) | বিকেল (${r.evening}) | রাত (${r.night})`),
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    setCopiedRoutine(true);
    window.setTimeout(() => setCopiedRoutine(false), 2000);
  }

  // --- Flashcards State ---
  const [fcSubject, setFcSubject] = useState<string>('সব');
  const [deck, setDeck] = useState<Flashcard[]>(SSC_FLASHCARDS);
  const [fcIdx, setFcIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [knownIds, setKnownIds] = useState<Set<string>>(new Set());

  const filteredDeck = useMemo(
    () => (fcSubject === 'সব' ? deck : deck.filter((c) => c.subject === fcSubject)),
    [deck, fcSubject]
  );
  const activeCard = filteredDeck[fcIdx % Math.max(1, filteredDeck.length)];

  const fcSubjects = ['সব', 'গণিত', 'পদার্থবিজ্ঞান', 'রসায়ন', 'বাংলা', 'ইংরেজি', 'ICT'];

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header & Tool Switcher */}
      <div className="border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-4 sm:py-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            স্মার্ট স্টাডি টুলস
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            বোর্ড GPA হিসাব, সাপ্তাহিক পড়ার রুটিন ও গুরুত্বপূর্ণ সূত্র ফ্ল্যাশকার্ড
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto no-scrollbar scroll-touch max-w-full">
          <button
            type="button"
            onClick={() => setTab('gpa')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === 'gpa'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            GPA ক্যালকুলেটর
          </button>
          <button
            type="button"
            onClick={() => setTab('routine')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === 'routine'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            পড়ার রুটিন
          </button>
          <button
            type="button"
            onClick={() => setTab('flashcards')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === 'flashcards'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            সূত্র ফ্ল্যাশকার্ড
          </button>
        </div>
      </div>

      {/* TAB 1: SSC GPA Calculator */}
      {tab === 'gpa' && (
        <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 max-w-full overflow-x-auto no-scrollbar scroll-touch">
                {(['Science', 'Commerce', 'Humanities'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => switchGroup(g)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                      group === g
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {g === 'Science' ? 'বিজ্ঞান' : g === 'Commerce' ? 'ব্যবসায় শিক্ষা' : 'মানবিক'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => switchGroup(group)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                রিসেট
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {rows.map((row) => {
                const m = Math.max(0, Math.min(100, Number(row.marks) || 0));
                const { letter, gp } = marksToGradePoint(m);
                return (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5"
                  >
                    <label
                      htmlFor={`gpa-${row.id}`}
                      className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate flex-1"
                    >
                      {row.name}
                    </label>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        id={`gpa-${row.id}`}
                        type="number"
                        min={0}
                        max={100}
                        value={row.marks}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, marks: val } : r))
                          );
                        }}
                        className="w-14 sm:w-16 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 sm:px-2 py-1 text-center font-mono-num text-base sm:text-sm font-semibold focus:border-teal-600 focus:outline-none"
                      />
                      <span
                        className={`w-11 sm:w-12 text-right font-mono-num text-[11px] sm:text-xs font-bold ${
                          gp === 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : gp === 5
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {letter} ({gp.toFixed(1)})
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-6 text-center space-y-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              বাংলাদেশ বোর্ড নিয়মে আনুমানিক ফলাফল
            </p>
            <div>
              <p
                className={`font-mono-num text-5xl font-bold ${
                  gpaResult.failed
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-teal-700 dark:text-teal-400'
                }`}
              >
                {gpaResult.gpa.toFixed(2)}
              </p>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-1">
                গ্রেড: {gpaResult.letter}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200 dark:border-slate-700 text-xs">
              <div>
                <p className="font-mono-num text-base font-bold text-slate-900 dark:text-slate-100">
                  {gpaResult.totalMarks}
                </p>
                <p className="text-slate-500 dark:text-slate-400">মোট নম্বর</p>
              </div>
              <div>
                <p className="font-mono-num text-base font-bold text-teal-700 dark:text-teal-400">
                  {gpaResult.aPlusCount}
                </p>
                <p className="text-slate-500 dark:text-slate-400">A+ বিষয়</p>
              </div>
              <div>
                <p className="font-mono-num text-base font-bold text-amber-700 dark:text-amber-400">
                  +{gpaResult.bonus.toFixed(1)}
                </p>
                <p className="text-slate-500 dark:text-slate-400">৪র্থ বোনাস</p>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              ৪র্থ বিষয়ের প্রাপ্ত পয়েন্ট থেকে ২.০০ বাদ দিয়ে বাকিটা যোগ হয় (সর্বোচ্চ ৫.০০)।
            </p>
          </div>
        </div>
      )}

      {/* TAB 2: Weekly Study Routine */}
      {tab === 'routine' && (
        <div className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">রেডি রুটিন:</span>
              {(['Science', 'Commerce', 'Humanities'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setRoutine(ROUTINE_PRESETS[g].map((r) => ({ ...r })))}
                  className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600 cursor-pointer"
                >
                  {g === 'Science' ? 'বিজ্ঞান' : g === 'Commerce' ? 'ব্যবসায়' : 'মানবিক'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void copyRoutine()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              {copiedRoutine ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedRoutine ? 'কপি হয়েছে!' : 'চ্যাটে শেয়ার করতে কপি করো'}
            </button>
          </div>

          <div className="overflow-x-auto scroll-touch rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 sm:px-4 py-3 font-semibold whitespace-nowrap">দিন</th>
                  <th className="px-3 py-3 font-semibold">সকাল</th>
                  <th className="px-3 py-3 font-semibold">বিকেল / সন্ধ্যা</th>
                  <th className="px-3 py-3 font-semibold">রাত</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {routine.map((r, idx) => (
                  <tr key={r.day}>
                    <td className="px-3 sm:px-4 py-2.5 font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {r.day}
                    </td>
                    {(['morning', 'evening', 'night'] as const).map((field) => (
                      <td key={field} className="px-2 py-1.5 min-w-[140px]">
                        <input
                          type="text"
                          value={r[field]}
                          onChange={(e) => updateRoutineCell(idx, field, e.target.value)}
                          className="w-full rounded-md bg-transparent px-2 py-1.5 text-base sm:text-xs text-slate-700 dark:text-slate-200 focus:bg-slate-100 dark:focus:bg-slate-800 focus:outline-none"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            যেকোনো ঘরে ক্লিক করে নিজের মতো পরিবর্তন করো—রুটিনটি তোমার ডিভাইসে স্বয়ংক্রিয়ভাবে সেভ থাকে।
          </p>
        </div>
      )}

      {/* TAB 3: Formula Flashcards */}
      {tab === 'flashcards' && activeCard && (
        <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto no-scrollbar scroll-touch max-w-full">
              {fcSubjects.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setFcSubject(s);
                    setFcIdx(0);
                    setFlipped(false);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    fcSubject === s
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>মনে আছে: {knownIds.size}/{SSC_FLASHCARDS.length}</span>
              <button
                type="button"
                onClick={() => {
                  setDeck((prev) => [...prev].sort(() => Math.random() - 0.5));
                  setFcIdx(0);
                  setFlipped(false);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600 cursor-pointer"
              >
                <Shuffle className="h-3 w-3" />
                এলোমেলো
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="w-full min-h-[175px] sm:min-h-[210px] rounded-xl border-2 border-dashed border-teal-600/40 dark:border-teal-500/40 bg-slate-50 dark:bg-slate-800/50 hover:border-teal-600 p-5 sm:p-8 flex flex-col items-center justify-center text-center gap-3 transition-colors cursor-pointer"
          >
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
              {activeCard.subject} · {flipped ? 'উত্তর ও সূত্র' : 'প্রশ্ন (উত্তর দেখতে ক্লিক করো)'}
            </p>
            <p className="font-display text-lg sm:text-2xl font-bold text-slate-900 dark:text-slate-50 max-w-xl leading-snug">
              {flipped ? activeCard.back : activeCard.front}
            </p>
            {flipped && (
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md pt-2 border-t border-slate-200 dark:border-slate-700">
                টিপস: {activeCard.tip}
              </p>
            )}
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <span className="font-mono-num text-xs font-semibold text-slate-500 dark:text-slate-400">
              কার্ড {(fcIdx % filteredDeck.length) + 1} / {filteredDeck.length}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setKnownIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(activeCard.id)) next.delete(activeCard.id);
                    else next.add(activeCard.id);
                    return next;
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                  knownIds.has(activeCard.id)
                    ? 'bg-emerald-700 text-white'
                    : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                {knownIds.has(activeCard.id) ? 'মনে আছে!' : 'মনে আছে চিহ্নিত করো'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFcIdx((i) => (i + 1) % filteredDeck.length);
                  setFlipped(false);
                }}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                পরের কার্ড
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
