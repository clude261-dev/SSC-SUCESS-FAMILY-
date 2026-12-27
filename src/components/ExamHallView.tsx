import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  Plus,
  Trash2,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CLASS_LABELS_BN,
  DEFAULT_SUBJECT,
  SUBJECTS,
  SUGGESTION_CLASS_OPTIONS,
  formatTimestampBn,
} from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { isSafePhotoUrl } from '../lib/imageCompress';
import { getOfflineQuizQuestions } from '../lib/quizBank';
import {
  ExamItem,
  ExamSubmission,
  FIELD_LIMITS,
  QuizQuestion,
  SuggestionClassFilter,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { useMemberDirectory } from './MemberDirectoryContext';

interface ExamHallViewProps {
  onOpenPracticeQuiz: () => void;
  onSelectProfile: (uid: string) => void;
}

function parseQuestions(raw: string): QuizQuestion[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (q): q is QuizQuestion =>
        typeof q?.question === 'string' &&
        Array.isArray(q?.options) &&
        q.options.length >= 2 &&
        typeof q?.correctIndex === 'number'
    );
  } catch {
    return [];
  }
}

function formatTimer(totalSec: number): string {
  const s = Math.max(0, totalSec);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function ExamHallView({ onOpenPracticeQuiz, onSelectProfile }: ExamHallViewProps) {
  const { user, profile, isAdmin } = useAuth();
  const { resolveMember } = useMemberDirectory();

  const [exams, setExams] = useState<ExamItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [mySubmissions, setMySubmissions] = useState<Map<string, ExamSubmission>>(new Map());
  const [classFilter, setClassFilter] = useState<SuggestionClassFilter>('All Classes');

  // Active exam view state
  const [activeExam, setActiveExam] = useState<ExamItem | null>(null);
  const [examQuestions, setExamQuestions] = useState<QuizQuestion[]>([]);
  const [mode, setMode] = useState<'list' | 'taking' | 'result'>('list');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [startedAtMs, setStartedAtMs] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [activeSubmission, setActiveSubmission] = useState<ExamSubmission | null>(null);
  const [meritList, setMeritList] = useState<ExamSubmission[]>([]);
  const [loadingMerit, setLoadingMerit] = useState(false);

  // Admin Create Exam Modal
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSubject, setNewSubject] = useState(DEFAULT_SUBJECT);
  const [newClass, setNewClass] = useState<SuggestionClassFilter>('SSC Batch');
  const [newDuration, setNewDuration] = useState(10);
  const [newPassPercent, setNewPassPercent] = useState(40);
  const [draftQuestions, setDraftQuestions] = useState<QuizQuestion[]>([
    { question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' },
  ]);
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  // Load exams live
  useEffect(() => {
    if (!user) {
      setExams([]);
      return;
    }
    setLoading(true);
    const q = query(collection(db, 'exams'), where('visibility', '==', 'group'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ExamItem);
        list.sort((a, b) => {
          if (a.status !== b.status) return a.status === 'live' ? -1 : 1;
          return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
        });
        setExams(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'exams');
      }
    );
    return unsub;
  }, [user]);

  // Check my submission status per exam
  useEffect(() => {
    if (!user || exams.length === 0) return;
    let cancelled = false;
    Promise.all(
      exams.map(async (ex) => {
        try {
          const snap = await getDocs(
            query(collection(db, 'exams', ex.id, 'submissions'), where('userId', '==', user.uid), limit(1))
          );
          if (!snap.empty) return [ex.id, snap.docs[0].data() as ExamSubmission] as const;
          return null;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      const map = new Map<string, ExamSubmission>();
      for (const pair of pairs) {
        if (pair) map.set(pair[0], pair[1]);
      }
      setMySubmissions(map);
    });
    return () => {
      cancelled = true;
    };
  }, [user, exams.length]);

  // Countdown timer during active exam
  useEffect(() => {
    if (mode !== 'taking' || submitting || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, submitting, secondsLeft]);

  // Safely auto-submit once when timer hits zero (never inside state updater)
  useEffect(() => {
    if (mode === 'taking' && secondsLeft === 0 && !submitting && activeExam && examQuestions.length > 0) {
      void submitExamNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, secondsLeft, submitting]);

  async function loadMeritList(examId: string) {
    setLoadingMerit(true);
    try {
      const snap = await getDocs(query(collection(db, 'exams', examId, 'submissions'), limit(500)));
      const list = snap.docs.map((d) => d.data() as ExamSubmission);
      list.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (a.durationSeconds ?? 99999) - (b.durationSeconds ?? 99999);
      });
      setMeritList(list);
    } finally {
      setLoadingMerit(false);
    }
  }

  function startExam(exam: ExamItem) {
    const qs = parseQuestions(exam.questionsJson);
    if (qs.length === 0) return;
    const existing = mySubmissions.get(exam.id);
    if (existing) {
      setActiveExam(exam);
      setExamQuestions(qs);
      setActiveSubmission(existing);
      setMode('result');
      void loadMeritList(exam.id);
      return;
    }
    if (exam.status !== 'live') {
      setActiveExam(exam);
      setExamQuestions(qs);
      setActiveSubmission(null);
      setMode('result');
      void loadMeritList(exam.id);
      return;
    }
    setActiveExam(exam);
    setExamQuestions(qs);
    setAnswers(new Array(qs.length).fill(null));
    setCurrentIdx(0);
    setSecondsLeft(exam.durationMinutes * 60);
    setStartedAtMs(Date.now());
    setConfirmSubmitOpen(false);
    setMode('taking');
  }

  async function submitExamNow() {
    if (!user || !activeExam || submitting) return;
    setSubmitting(true);
    setConfirmSubmitOpen(false);

    const qs = examQuestions;
    let score = 0;
    qs.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) score += 1;
    });
    const totalQuestions = qs.length;
    const percentage = Math.round((score / totalQuestions) * 100);
    const passed = percentage >= activeExam.passPercent;
    const durationSeconds = Math.max(1, Math.min(18000, Math.round((Date.now() - startedAtMs) / 1000)));
    const answersJson = JSON.stringify(answers).slice(0, FIELD_LIMITS.EXAM_ANSWERS_JSON_MAX);

    const submission: ExamSubmission = {
      id: user.uid,
      examId: activeExam.id,
      userId: user.uid,
      userName: (profile?.displayName || user.displayName || 'সদস্য').slice(0, 80),
      userPhoto: (profile?.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
      studentClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
      score,
      totalQuestions,
      percentage,
      passed,
      durationSeconds,
      answersJson,
      createdAt: { seconds: Math.floor(Date.now() / 1000) },
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'exams', activeExam.id, 'submissions', user.uid), {
        ...submission,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'exams', activeExam.id), {
        submissionsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setMySubmissions((prev) => {
        const next = new Map(prev);
        next.set(activeExam.id, submission);
        return next;
      });
      setActiveSubmission(submission);
      setMode('result');
      void loadMeritList(activeExam.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `exams/${activeExam.id}/submissions/${user.uid}`);
    } finally {
      setSubmitting(false);
    }
  }

  function handleAutoFillFromBank() {
    const bankQs = getOfflineQuizQuestions(newSubject, '', 'Bangla', 5);
    setDraftQuestions(
      bankQs.map((q) => ({
        question: q.question,
        options: [...q.options.slice(0, 4)],
        correctIndex: q.correctIndex,
        explanation: q.explanation,
      }))
    );
    if (!newTitle.trim()) {
      setNewTitle(`${newSubject} — মডেল টেস্ট`);
    }
  }

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !isAdmin || creating) return;
    const cleanTitle = newTitle.trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);
    if (cleanTitle.length < FIELD_LIMITS.EXAM_TITLE_MIN) {
      setCreateError('পরীক্ষার শিরোনাম অন্তত ৩ অক্ষরের হতে হবে।');
      return;
    }

    const validQs = draftQuestions
      .map((q) => ({
        question: q.question.trim(),
        options: q.options.map((o) => o.trim()).filter(Boolean),
        correctIndex: q.correctIndex,
        explanation: q.explanation.trim(),
      }))
      .filter((q) => q.question && q.options.length >= 2 && q.correctIndex < q.options.length);

    if (validQs.length === 0) {
      setCreateError('অন্তত ১টি পূর্ণ প্রশ্ন ও উত্তর অপশন যোগ করো।');
      return;
    }

    const questionsJson = JSON.stringify(validQs);
    if (questionsJson.length > FIELD_LIMITS.EXAM_QUESTIONS_JSON_MAX) {
      setCreateError('প্রশ্নগুলো অনেক বড় হয়ে গেছে—কিছু প্রশ্ন কমিয়ে দাও।');
      return;
    }

    setCreating(true);
    setCreateError('');
    const examId = generateSafeId('exam');
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'exams', examId), {
        id: examId,
        title: cleanTitle,
        description: newDesc.trim().slice(0, FIELD_LIMITS.EXAM_DESC_MAX),
        subject: newSubject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
        studentClass: newClass,
        durationMinutes: Math.max(1, Math.min(180, Number(newDuration) || 10)),
        passPercent: Math.max(0, Math.min(100, Number(newPassPercent) || 40)),
        questionCount: validQs.length,
        questionsJson,
        status: 'live',
        submissionsCount: 0,
        authorId: user.uid,
        authorName: (profile?.displayName || user.displayName || 'অ্যাডমিন').slice(0, 80),
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setShowCreate(false);
      setNewTitle('');
      setNewDesc('');
      setDraftQuestions([{ question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' }]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `exams/${examId}`);
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleStatus(exam: ExamItem) {
    if (!isAdmin) return;
    const nextStatus = exam.status === 'live' ? 'closed' : 'live';
    try {
      await updateDoc(doc(db, 'exams', exam.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `exams/${exam.id}`);
    }
  }

  async function handleDeleteExam(exam: ExamItem) {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'exams', exam.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `exams/${exam.id}`);
    }
  }

  const filteredExams = useMemo(() => {
    return exams.filter((ex) => {
      if (classFilter === 'All Classes') return true;
      return ex.studentClass === classFilter || ex.studentClass === 'All Classes';
    });
  }, [exams, classFilter]);

  // --- Mode: Taking Exam ---
  if (mode === 'taking' && activeExam && examQuestions[currentIdx]) {
    const q = examQuestions[currentIdx];
    const answeredCount = answers.filter((a) => a !== null).length;
    const urgent = secondsLeft <= 30;
    const warn = secondsLeft <= 120 && !urgent;

    return (
      <div className="mx-auto max-w-3xl px-3 sm:px-6 py-4 sm:py-6 pb-20 space-y-4">
        {/* Sticky Timer Header */}
        <div className="sticky top-[calc(6.25rem+env(safe-area-inset-top,0px))] md:top-16 z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 shadow-xs">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{activeExam.title}</p>
            <p className="text-[11px] text-slate-500">
              উত্তর দেওয়া হয়েছে <span className="font-mono-num font-bold">{answeredCount}</span>/{examQuestions.length}
            </p>
          </div>
          <div
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono-num text-sm font-bold shrink-0 ${
              urgent
                ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                : warn
                ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                : 'bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-300'
            }`}
          >
            <Clock className="h-4 w-4" />
            {formatTimer(secondsLeft)}
          </div>
        </div>

        {/* Question Navigator */}
        <div className="flex flex-wrap gap-1.5">
          {examQuestions.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setCurrentIdx(i)}
              className={`h-9 w-9 rounded-lg text-xs font-bold font-mono-num cursor-pointer transition-colors ${
                i === currentIdx
                  ? 'bg-teal-700 text-white'
                  : answers[i] !== null
                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>

        {/* Current Question Card */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 space-y-5">
          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
            প্রশ্ন {currentIdx + 1} / {examQuestions.length}
          </p>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
            {q.question}
          </h2>

          <div className="space-y-2.5">
            {q.options.map((opt, optIdx) => {
              const selected = answers[currentIdx] === optIdx;
              const label = ['ক', 'খ', 'গ', 'ঘ'][optIdx] || String(optIdx + 1);
              return (
                <button
                  key={optIdx}
                  type="button"
                  onClick={() =>
                    setAnswers((prev) => {
                      const next = [...prev];
                      next[currentIdx] = optIdx;
                      return next;
                    })
                  }
                  className={`w-full flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-100'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-800 dark:text-slate-100 hover:border-teal-500'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold shrink-0 ${
                      selected
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {label}
                  </span>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" /> আগেরটি
            </button>

            {currentIdx < examQuestions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.min(examQuestions.length - 1, i + 1))}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                পরবর্তী <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-xs font-bold text-white hover:bg-emerald-800 cursor-pointer"
              >
                <ClipboardCheck className="h-4 w-4" /> পরীক্ষা জমা দাও
              </button>
            )}
          </div>
        </section>

        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setConfirmSubmitOpen(true)}
            className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
          >
            এখনই পরীক্ষা জমা দাও ({answeredCount}/{examQuestions.length} উত্তর দেওয়া হয়েছে)
          </button>
        </div>

        {/* Confirm Submit Modal */}
        {confirmSubmitOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xl text-center">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">পরীক্ষা জমা দেবে?</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                তুমি <strong className="font-mono-num">{answeredCount}/{examQuestions.length}</strong>টি প্রশ্নের উত্তর দিয়েছ। জমা দিলে আর পরিবর্তন করা যাবে না।
              </p>
              <div className="flex gap-2 justify-center">
                <button
                  type="button"
                  onClick={() => setConfirmSubmitOpen(false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  ফিরে যাও
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitExamNow()}
                  className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer"
                >
                  {submitting ? 'জমা হচ্ছে...' : 'হ্যাঁ, জমা দাও'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- Mode: Result & Merit List ---
  if (mode === 'result' && activeExam) {
    let pickedAnswers: Array<number | null> = [];
    if (activeSubmission?.answersJson) {
      try {
        pickedAnswers = JSON.parse(activeSubmission.answersJson) as Array<number | null>;
      } catch {
        pickedAnswers = [];
      }
    }

    return (
      <div className="mx-auto max-w-4xl px-3 sm:px-6 py-6 pb-20 space-y-6">
        <button
          type="button"
          onClick={() => {
            setMode('list');
            setActiveExam(null);
            setActiveSubmission(null);
          }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" /> এক্সাম হলে ফিরে যাও
        </button>

        {/* Score Summary Card */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-500">
              {activeExam.subject} · {CLASS_LABELS_BN[activeExam.studentClass] || activeExam.studentClass}
            </p>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              {activeExam.title}
            </h1>
            {activeSubmission ? (
              <p className={`text-sm font-bold inline-flex items-center gap-1.5 pt-1 ${activeSubmission.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                {activeSubmission.passed ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                {activeSubmission.passed ? 'অভিনন্দন! তুমি উত্তীর্ণ হয়েছ' : 'আরো একটু অনুশীলন করো — পরের বার ভালো করবে'}
              </p>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold pt-1">
                এই পরীক্ষাটি বন্ধ রয়েছে — নিচে মেধা তালিকা দেখো।
              </p>
            )}
          </div>

          {activeSubmission && (
            <div className="flex items-center gap-5 shrink-0">
              <div className="text-center">
                <p className="font-display text-3xl font-extrabold font-mono-num text-teal-700 dark:text-teal-400">
                  {activeSubmission.score}/{activeSubmission.totalQuestions}
                </p>
                <p className="text-[11px] text-slate-500">প্রাপ্ত নম্বর ({activeSubmission.percentage}%)</p>
              </div>
              <div className="text-center">
                <p className="font-mono-num text-lg font-bold text-slate-900 dark:text-slate-100">
                  {formatTimer(activeSubmission.durationSeconds)}
                </p>
                <p className="text-[11px] text-slate-500">মোট সময়</p>
              </div>
            </div>
          )}
        </section>

        {/* Live Merit List */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-600" />
              মেধা তালিকা ({meritList.length} জন পরীক্ষার্থী)
            </h2>
          </div>
          {loadingMerit ? (
            <p className="p-6 text-center text-xs text-slate-500">মেধা তালিকা লোড হচ্ছে...</p>
          ) : meritList.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">এখনো কেউ পরীক্ষা জমা দেয়নি।</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {meritList.map((sub, idx) => {
                const m = resolveMember(sub.userId, sub.userName, sub.userPhoto);
                return (
                  <button
                    key={sub.userId}
                    type="button"
                    onClick={() => onSelectProfile(sub.userId)}
                    className={`w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer ${
                      sub.userId === user?.uid ? 'bg-teal-50/60 dark:bg-teal-950/30' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-7 text-center font-mono-num text-sm font-bold shrink-0 ${idx < 3 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`}>
                        #{idx + 1}
                      </span>
                      {m.photoURL && isSafePhotoUrl(m.photoURL) ? (
                        <img src={m.photoURL} alt={m.displayName} className="h-8 w-8 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold shrink-0">
                          {m.displayName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {m.displayName}
                          {sub.userId === user?.uid ? ' (তুমি)' : ''}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          সময়: {formatTimer(sub.durationSeconds)} · {sub.passed ? 'উত্তীর্ণ' : 'অনুত্তীর্ণ'}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-num text-sm font-bold text-teal-700 dark:text-teal-400 shrink-0">
                      {sub.score}/{sub.totalQuestions}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Answer Review */}
        {activeSubmission && examQuestions.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">উত্তরপত্র পর্যালোচনা</h2>
            {examQuestions.map((q, idx) => {
              const picked = pickedAnswers[idx];
              const isRight = picked === q.correctIndex;
              return (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
                >
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {idx + 1}. {q.question}
                  </p>
                  <p className={`text-xs font-semibold ${isRight ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                    তোমার উত্তর: {picked !== null && picked !== undefined ? q.options[picked] || '—' : 'দেওয়া হয়নি'}
                    {!isRight ? ` · সঠিক উত্তর: ${q.options[q.correctIndex] || '—'}` : ''}
                  </p>
                  {q.explanation && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{q.explanation}</p>
                  )}
                </div>
              );
            })}
          </section>
        )}
      </div>
    );
  }

  // --- Mode: Exam Hall List ---
  return (
    <div className="mx-auto max-w-6xl px-3 sm:px-6 lg:px-8 py-4 sm:py-8 pb-16 md:pb-12 space-y-5 sm:space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-teal-700 via-teal-800 to-slate-900 p-4 sm:p-8 text-white flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5">
        <div className="space-y-1.5 sm:space-y-2 max-w-2xl">
          <p className="text-xs font-semibold text-teal-200">SSC Success Point Family · লাইভ পরীক্ষা কক্ষ</p>
          <h1 className="font-display text-2xl sm:text-4xl font-bold leading-tight">
            এক্সাম হল (Exam Hall)
          </h1>
          <p className="text-xs sm:text-sm text-teal-100 leading-relaxed">
            নির্ধারিত সময়ের মধ্যে সবাই একসাথে পরীক্ষা দাও, পরীক্ষা শেষে সাথে সাথে নম্বর, সঠিক উত্তর ও মেধা তালিকা দেখে নাও। নতুন পরীক্ষা শুধু ওনার ও অ্যাডমিন তৈরি করতে পারবেন।
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-teal-900 hover:bg-teal-50 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              নতুন পরীক্ষা তৈরি করো
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPracticeQuiz}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/20 cursor-pointer"
          >
            <Trophy className="h-4 w-4" />
            ফ্রি কুইজ প্র্যাকটিস
          </button>
        </div>
      </section>

      {/* Class Filter */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
          সকল পরীক্ষা ({filteredExams.length})
        </p>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value as SuggestionClassFilter)}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
        >
          {SUGGESTION_CLASS_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {CLASS_LABELS_BN[c]}
            </option>
          ))}
        </select>
      </div>

      {/* Exams Grid */}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">পরীক্ষা লোড হচ্ছে...</p>
      ) : filteredExams.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <ClipboardCheck className="h-10 w-10 mx-auto text-teal-700/60 dark:text-teal-400/60" />
          <p className="font-bold text-slate-900 dark:text-slate-100">এখনো কোনো লাইভ পরীক্ষা চালু নেই</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isAdmin
              ? 'উপরের "নতুন পরীক্ষা তৈরি করো" বাটনে ট্যাপ করে প্রথম পরীক্ষাটি প্রকাশ করো (চাইলে প্রশ্ন ব্যাংক থেকে অটো যোগ করা যাবে)।'
              : 'ওনার বা অ্যাডমিন নতুন পরীক্ষা প্রকাশ করলেই এখানে সবাই একসাথে পরীক্ষা দিতে পারবে। ততক্ষণ ফ্রি কুইজ প্র্যাকটিস করো!'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredExams.map((exam) => {
            const mySub = mySubmissions.get(exam.id);
            const isLive = exam.status === 'live';

            return (
              <article
                key={exam.id}
                className="flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
              >
                <div className="space-y-1.5 flex-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isLive ? 'চলমান পরীক্ষা' : 'সমাপ্ত পরীক্ষা'} · {CLASS_LABELS_BN[exam.studentClass] || exam.studentClass} · {exam.subject}
                  </p>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {exam.title}
                  </h2>
                  {exam.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{exam.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-3">
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Clock className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                    {exam.durationMinutes} মিনিট
                  </span>
                  <span className="font-mono-num">{exam.questionCount}টি প্রশ্ন</span>
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    {exam.submissionsCount}
                  </span>
                </div>

                {mySub && (
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    তোমার ফলাফল: {mySub.score}/{mySub.totalQuestions} ({mySub.percentage}%)
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => startExam(exam)}
                    className={`flex-1 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      mySub || !isLive
                        ? 'border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-teal-600'
                        : 'bg-teal-700 text-white hover:bg-teal-800'
                    }`}
                  >
                    {mySub ? 'ফলাফল ও মেধা তালিকা' : isLive ? 'পরীক্ষা শুরু করো' : 'মেধা তালিকা দেখো'}
                  </button>

                  {isAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(exam)}
                        className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
                        title={isLive ? 'পরীক্ষা বন্ধ করো' : 'পরীক্ষা আবার চালু করো'}
                      >
                        <Lock className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteExam(exam)}
                        className="h-10 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="মুছে ফেলো"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
                <p className="text-[10px] text-slate-400">
                  প্রকাশ করেছেন: {resolveMember(exam.authorId, exam.authorName).displayName} · {formatTimestampBn(exam.createdAt)}
                </p>
              </article>
            );
          })}
        </div>
      )}

      {/* Admin Create Exam Modal */}
      {showCreate && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4" role="dialog" aria-modal="true">
          <div className="animate-pop-in w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">নতুন পরীক্ষা তৈরি করো</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateExam(e)} className="flex-1 min-h-0 overflow-y-auto scroll-touch p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">পরীক্ষার শিরোনাম</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="যেমন: গণিত অধ্যায় ২ — সাপ্তাহিক মডেল টেস্ট"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">বিষয় / বই</label>
                  <select
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base sm:text-sm"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">শ্রেণি / ব্যাচ</label>
                  <select
                    value={newClass}
                    onChange={(e) => setNewClass(e.target.value as SuggestionClassFilter)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base sm:text-sm"
                  >
                    {SUGGESTION_CLASS_OPTIONS.map((c) => (
                      <option key={c} value={c}>{CLASS_LABELS_BN[c]}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">সময় (মিনিট)</label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm font-mono-num"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">পাস নম্বর (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newPassPercent}
                    onChange={(e) => setNewPassPercent(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm font-mono-num"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  প্রশ্নসমূহ ({draftQuestions.length})
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAutoFillFromBank}
                    className="rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                  >
                    প্রশ্ন ব্যাংক থেকে অটো যোগ করো
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftQuestions((prev) => [
                        ...prev,
                        { question: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' },
                      ])
                    }
                    className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    + প্রশ্ন যোগ করো
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {draftQuestions.map((dq, qIdx) => (
                  <div key={qIdx} className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">প্রশ্ন #{qIdx + 1}</span>
                      {draftQuestions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setDraftQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                          className="text-xs text-rose-600 cursor-pointer"
                        >
                          সরাও
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={dq.question}
                      onChange={(e) =>
                        setDraftQuestions((prev) =>
                          prev.map((item, i) => (i === qIdx ? { ...item, question: e.target.value } : item))
                        )
                      }
                      placeholder="প্রশ্নটি লিখো..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {dq.options.map((opt, optIdx) => (
                        <div key={optIdx} className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={`correct_${qIdx}`}
                            checked={dq.correctIndex === optIdx}
                            onChange={() =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) => (i === qIdx ? { ...item, correctIndex: optIdx } : item))
                              )
                            }
                            aria-label={`সঠিক অপশন ${optIdx + 1}`}
                          />
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === qIdx
                                    ? {
                                        ...item,
                                        options: item.options.map((o, oi) => (oi === optIdx ? e.target.value : o)),
                                      }
                                    : item
                                )
                              )
                            }
                            placeholder={`অপশন ${optIdx + 1}`}
                            className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-base sm:text-xs"
                          />
                        </div>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={dq.explanation}
                      onChange={(e) =>
                        setDraftQuestions((prev) =>
                          prev.map((item, i) => (i === qIdx ? { ...item, explanation: e.target.value } : item))
                        )
                      }
                      placeholder="সংক্ষিপ্ত ব্যাখ্যা (ঐচ্ছিক)"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-base sm:text-xs"
                    />
                  </div>
                ))}
              </div>

              {createError && <p className="text-xs font-medium text-rose-600">{createError}</p>}

              <div className="flex flex-wrap justify-end gap-2 pt-3 pb-1 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'প্রকাশ হচ্ছে...' : 'পরীক্ষা প্রকাশ করো'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
