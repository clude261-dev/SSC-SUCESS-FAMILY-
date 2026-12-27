import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  History,
  RotateCcw,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ASSETS,
  CLASS_LABELS_BN,
  DEFAULT_SUBJECT,
  STUDENT_CLASSES,
  SUBJECTS,
  formatTimestampBn,
} from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { getOfflineQuizQuestions } from '../lib/quizBank';
import {
  FIELD_LIMITS,
  QuizQuestion,
  QuizResult,
  StudentClass,
  UserProfile,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { SafeImage } from './SafeImage';

export function QuizView() {
  const { user, profile, authReady, refreshProfile } = useAuth();

  // Setup config
  const [studentClass, setStudentClass] = useState<StudentClass>(profile?.studentClass || 'Class 10');
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [topic, setTopic] = useState('গুরুত্বপূর্ণ অধ্যায়সমূহ');
  const [language, setLanguage] = useState<'Bangla' | 'English'>('Bangla');
  const [questionCount, setQuestionCount] = useState(10);
  const [customCountInput, setCustomCountInput] = useState('10');
  const [timerMinutes, setTimerMinutes] = useState<number>(10); // 0 = no limit
  const [customMinutesInput, setCustomMinutesInput] = useState('10');

  // Quiz state
  const [phase, setPhase] = useState<'setup' | 'playing' | 'summary'>('setup');
  const [generating, setGenerating] = useState(false);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(600);
  const [timedOut, setTimedOut] = useState(false);
  const [score, setScore] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedPointsNote, setSavedPointsNote] = useState('');
  const [savingResult, setSavingResult] = useState(false);

  // Leaderboard & History
  const [leaderboard, setLeaderboard] = useState<UserProfile[]>([]);
  const [myHistory, setMyHistory] = useState<QuizResult[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(false);

  useEffect(() => {
    if (!authReady || !user) {
      setLeaderboard([]);
      setMyHistory([]);
      return;
    }
    let cancelled = false;
    async function loadBoardAndHistory() {
      setLoadingBoard(true);
      try {
        const [boardSnap, histSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), where('visibility', '==', 'group'), limit(500))),
          getDocs(
            query(
              collection(db, 'quizResults'),
              where('visibility', '==', 'group'),
              where('userId', '==', user!.uid),
              limit(8)
            )
          ),
        ]);
        if (cancelled) return;
        const list = boardSnap.docs
          .map((d) => d.data() as UserProfile)
          .filter((m) => m.status !== 'removed');
        list.sort((a, b) => (b.points || 0) - (a.points || 0));
        setLeaderboard(list.slice(0, 20));

        const hist = histSnap.docs.map((d) => d.data() as QuizResult);
        hist.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setMyHistory(hist);
      } catch (error) {
        console.error('Leaderboard load error:', error);
      } finally {
        if (!cancelled) setLoadingBoard(false);
      }
    }
    void loadBoardAndHistory();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, phase]);

  // Whole-quiz countdown timer in minutes (displayed as MM:SS)
  useEffect(() => {
    if (phase !== 'playing' || timerMinutes === 0 || timeLeftSec <= 0) return;
    const id = window.setInterval(() => {
      setTimeLeftSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, timerMinutes, timeLeftSec]);

  // Auto-finish safely once when the total minute timer hits zero
  useEffect(() => {
    if (phase === 'playing' && timerMinutes > 0 && timeLeftSec === 0 && !savingResult && questions.length > 0) {
      setTimedOut(true);
      void finishQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, timerMinutes, timeLeftSec]);

  function formatQuizClock(totalSec: number): string {
    const s = Math.max(0, totalSec);
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }

  async function startQuiz(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    setErrorMsg('');
    setSavedPointsNote('');
    setTimedOut(false);

    try {
      const safeCount = Math.min(Math.max(Math.round(Number(questionCount) || 10), 1), 30);
      const safeMinutes =
        timerMinutes === 0 ? 0 : Math.min(Math.max(Math.round(Number(timerMinutes) || 10), 1), 120);
      setQuestionCount(safeCount);
      setCustomCountInput(String(safeCount));
      setTimerMinutes(safeMinutes);
      setCustomMinutesInput(safeMinutes === 0 ? '' : String(safeMinutes));

      const bankQuestions = getOfflineQuizQuestions(
        subject,
        topic.trim() || 'গুরুত্বপূর্ণ অধ্যায়সমূহ',
        language,
        safeCount
      );
      if (bankQuestions.length === 0) {
        setErrorMsg('কুইজ প্রশ্ন লোড করা যায়নি। আবার চেষ্টা করো।');
        return;
      }
      setQuestions(bankQuestions);
      setCurrentIdx(0);
      setSelectedOption(null);
      setAnswers(new Array(bankQuestions.length).fill(null));
      setTimeLeftSec(safeMinutes * 60);
      setScore(0);
      setPhase('playing');
    } catch {
      setErrorMsg('কুইজ শুরু করতে সমস্যা হয়েছে। আবার চেষ্টা করো।');
    } finally {
      setGenerating(false);
    }
  }

  function handleSelectOption(idx: number) {
    if (selectedOption !== null) return;
    setSelectedOption(idx);
    setAnswers((arr) => {
      const next = [...arr];
      next[currentIdx] = idx;
      return next;
    });
    if (idx === questions[currentIdx].correctIndex) {
      setScore((prev) => prev + 1);
    }
  }

  async function finishQuiz() {
    if (savingResult) return;
    setSavingResult(true);
    setPhase('summary');

    const finalScore = score;
    const pointsEarned = finalScore * 10;
    if (user && profile) {
      const resultId = generateSafeId('quiz');
      try {
        await setDoc(doc(db, 'quizResults', resultId), {
          id: resultId,
          userId: user.uid,
          userName: (profile.displayName || user.displayName || 'Student').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
          studentClass: CLASS_LABELS_BN[profile.studentClass || 'Class 10'] || '১০ম শ্রেণি',
          subject: subject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
          score: finalScore,
          totalQuestions: questions.length,
          pointsEarned,
          visibility: 'group',
          createdAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'users', user.uid), {
          points: increment(pointsEarned),
          quizzesCompleted: increment(1),
          updatedAt: serverTimestamp(),
        });

        await refreshProfile();
        setSavedPointsNote(`তোমার অ্যাকাউন্টে +${pointsEarned} পয়েন্ট যোগ হয়েছে!`);
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `quizResults/${resultId}`);
      } finally {
        setSavingResult(false);
      }
    } else {
      setSavingResult(false);
    }
  }

  async function handleNext() {
    if (currentIdx < questions.length - 1) {
      setCurrentIdx((prev) => prev + 1);
      setSelectedOption(null);
      return;
    }
    await finishQuiz();
  }

  const currentQuestion = questions[currentIdx];

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-8 pb-16 md:pb-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        {/* Main Quiz Arena */}
        <section className="lg:col-span-8 space-y-6">
          {phase === 'setup' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="h-44 overflow-hidden bg-slate-100 dark:bg-slate-800 relative">
                <SafeImage
                  src={ASSETS.quizArena}
                  alt="ডেইলি MCQ কুইজ এরিনা"
                  fallbackTitle="MCQ কুইজ এরিনা"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
                <div className="absolute bottom-5 left-6 right-6 text-white">
                  <p className="text-xs font-medium text-amber-200">
                    প্রতিটি সঠিক উত্তরে +১০ পয়েন্ট
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1">
                    ডেইলি MCQ কুইজ চ্যালেঞ্জ
                  </h1>
                </div>
              </div>

              <form onSubmit={startQuiz} className="p-4 sm:p-6 space-y-4 sm:space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                      শ্রেণি
                    </label>
                    <select
                      value={studentClass}
                      onChange={(e) => setStudentClass(e.target.value as StudentClass)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm"
                    >
                      {STUDENT_CLASSES.map((c) => (
                        <option key={c} value={c}>
                          {CLASS_LABELS_BN[c]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                      বিষয়
                    </label>
                    <select
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm"
                    >
                      {SUBJECTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    নির্দিষ্ট অধ্যায় বা টপিক
                  </label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="যেমন: অধ্যায় ৯ ত্রিকোণমিতি অথবা গতির সমীকরণ"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    সম্পূর্ণ ফ্রি ও ইনস্ট্যান্ট SSC MCQ প্রশ্নব্যাংক থেকে প্রশ্ন আসবে—কোনো চার্জ নেই!
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                      প্রশ্নের ভাষা
                    </label>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                      <button
                        type="button"
                        onClick={() => setLanguage('Bangla')}
                        className={`flex-1 rounded-md py-2 text-xs font-semibold cursor-pointer ${
                          language === 'Bangla'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        বাংলা
                      </button>
                      <button
                        type="button"
                        onClick={() => setLanguage('English')}
                        className={`flex-1 rounded-md py-2 text-xs font-semibold cursor-pointer ${
                          language === 'English'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        English
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                      প্রশ্ন সংখ্যা: <span className="font-mono-num text-teal-700 dark:text-teal-400">{questionCount}</span>টি
                    </label>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                      {[10, 20, 30].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => {
                            setQuestionCount(n);
                            setCustomCountInput(String(n));
                          }}
                          className={`flex-1 rounded-md py-2 text-xs font-bold font-mono-num transition-colors cursor-pointer ${
                            questionCount === n
                              ? 'bg-teal-700 text-white shadow-xs'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700'
                          }`}
                        >
                          {n}টি
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">কাস্টম (১–৩০):</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={customCountInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setCustomCountInput(raw);
                          const num = Number(raw);
                          if (Number.isFinite(num) && num >= 1 && num <= 30) {
                            setQuestionCount(Math.round(num));
                          }
                        }}
                        onBlur={() => {
                          const clamped = Math.min(Math.max(Math.round(Number(customCountInput) || 10), 1), 30);
                          setQuestionCount(clamped);
                          setCustomCountInput(String(clamped));
                        }}
                        className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-base sm:text-xs font-mono-num font-bold text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-sm font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                      মোট সময়সীমা (মিনিট)
                    </label>
                    <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                      {timerMinutes === 0
                        ? 'সময়সীমা নেই'
                        : `মোট সময়: ${timerMinutes} মিনিট`}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                    {[
                      { val: 5, label: '৫ মিনিট' },
                      { val: 10, label: '১০ মিনিট' },
                      { val: 15, label: '১৫ মিনিট' },
                      { val: 20, label: '২০ মিনিট' },
                      { val: 30, label: '৩০ মিনিট' },
                      { val: 0, label: 'সময় নেই' },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => {
                          setTimerMinutes(opt.val);
                          setCustomMinutesInput(opt.val === 0 ? '' : String(opt.val));
                        }}
                        className={`rounded-md px-2 py-2 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                          timerMinutes === opt.val
                            ? 'bg-violet-600 text-white shadow-xs'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">কাস্টম সময় (১–১২০ মিনিট):</span>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      placeholder="যেমন: 12"
                      value={customMinutesInput}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setCustomMinutesInput(raw);
                        if (!raw.trim()) {
                          setTimerMinutes(0);
                          return;
                        }
                        const num = Number(raw);
                        if (Number.isFinite(num) && num >= 1 && num <= 120) {
                          setTimerMinutes(Math.round(num));
                        }
                      }}
                      onBlur={() => {
                        if (!customMinutesInput.trim()) {
                          setTimerMinutes(0);
                          return;
                        }
                        const clamped = Math.min(Math.max(Math.round(Number(customMinutesInput) || 10), 1), 120);
                        setTimerMinutes(clamped);
                        setCustomMinutesInput(String(clamped));
                      }}
                      className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-base sm:text-xs font-mono-num font-bold text-slate-900 dark:text-slate-100 focus:border-violet-600 focus:outline-none"
                    />
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      মিনিট (খালি রাখলে সময়সীমা থাকবে না)
                    </span>
                  </div>
                </div>

                {errorMsg && (
                  <p className="text-sm font-medium text-rose-700 dark:text-rose-400">{errorMsg}</p>
                )}

                <button
                  type="submit"
                  disabled={generating}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {generating ? 'কুইজ প্রশ্ন তৈরি হচ্ছে...' : 'কুইজ শুরু করো'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </div>
          )}

          {phase === 'playing' && currentQuestion && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 space-y-5 sm:space-y-6">
              <div className="flex flex-wrap items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 gap-2">
                <span>
                  প্রশ্ন <span className="font-mono-num">{currentIdx + 1}</span> /{' '}
                  <span className="font-mono-num">{questions.length}</span>
                </span>
                {timerMinutes > 0 && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono-num font-bold ${
                      timeLeftSec <= 60
                        ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        : timeLeftSec <= 180
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                        : 'bg-violet-50 dark:bg-violet-950 text-violet-700 dark:text-violet-300'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {formatQuizClock(timeLeftSec)} মিনিট
                  </span>
                )}
                <span>
                  সঠিক উত্তর: <span className="font-mono-num text-teal-700 dark:text-teal-400">{score}</span>
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-teal-700 transition-all duration-300"
                  style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
                />
              </div>

              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-50 leading-relaxed">
                {currentQuestion.question}
              </h2>

              <div className="space-y-3">
                {currentQuestion.options.map((opt, idx) => {
                  const isAnswered = selectedOption !== null;
                  const isCorrect = idx === currentQuestion.correctIndex;
                  const isChosen = idx === selectedOption;

                  let style =
                    'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-teal-600';
                  if (isAnswered) {
                    if (isCorrect) {
                      style =
                        'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100';
                    } else if (isChosen) {
                      style =
                        'border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-rose-950 dark:text-rose-100';
                    } else {
                      style = 'border-slate-200 dark:border-slate-800 opacity-60';
                    }
                  }

                  return (
                    <button
                      key={`${currentIdx}-${idx}`}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => handleSelectOption(idx)}
                      className={`w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-sm font-medium transition-colors cursor-pointer disabled:cursor-default ${style}`}
                    >
                      <span>{opt}</span>
                      {isAnswered && isCorrect && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="h-4 w-4" />
                          সঠিক
                        </span>
                      )}
                      {isAnswered && isChosen && !isCorrect && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400 shrink-0">
                          <XCircle className="h-4 w-4" />
                          ভুল
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-1.5">
                  <p className="text-xs font-bold text-teal-800 dark:text-teal-300">ব্যাখ্যা</p>
                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    {currentQuestion.explanation}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void finishQuiz()}
                  className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  এখনই কুইজ শেষ করো
                </button>
                <button
                  type="button"
                  disabled={selectedOption === null}
                  onClick={() => void handleNext()}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
                >
                  {currentIdx < questions.length - 1 ? 'পরবর্তী প্রশ্ন' : 'ফলাফল দেখো'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {phase === 'summary' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-8 text-center space-y-4 sm:space-y-5">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-400">
                <Trophy className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                  {timedOut ? 'সময় শেষ — কুইজ জমা হয়েছে!' : 'দারুণ খেলেছো!'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {subject} · {topic}
                </p>
              </div>

              <p className="font-mono-num text-5xl font-bold text-teal-700 dark:text-teal-400">
                {score} / {questions.length}
              </p>

              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {savedPointsNote ||
                  (user
                    ? `অর্জিত পয়েন্ট: +${score * 10}`
                    : 'পয়েন্ট লিডারবোর্ডে সেভ করতে গুগল দিয়ে লগইন করো!')}
              </p>

              <button
                type="button"
                onClick={() => setPhase('setup')}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                আরেকটি কুইজ খেলো
              </button>

              {/* Full Answer Review List */}
              {questions.length > 0 && (
                <div className="mt-6 pt-6 border-t border-slate-200 dark:border-slate-800 text-left space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    সব প্রশ্ন ও সঠিক উত্তরের রিভিউ
                  </h3>
                  <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                    {questions.map((q, idx) => {
                      const picked = answers[idx];
                      const ok = picked === q.correctIndex;
                      return (
                        <div
                          key={idx}
                          className={`rounded-lg border p-3.5 text-xs space-y-1.5 ${
                            ok
                              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30'
                              : 'border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/30'
                          }`}
                        >
                          <p className="font-bold text-slate-900 dark:text-slate-100">
                            {idx + 1}. {q.question}
                          </p>
                          <p className="text-emerald-800 dark:text-emerald-300 font-semibold">
                            সঠিক উত্তর: {q.options[q.correctIndex]}
                          </p>
                          {!ok && (
                            <p className="text-rose-700 dark:text-rose-400">
                              তোমার উত্তর: {picked === -1 || picked === null ? 'সময় শেষ / উত্তর দাওনি' : q.options[picked]}
                            </p>
                          )}
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {q.explanation}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Live Leaderboard Sidebar */}
        <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Trophy className="h-5 w-5 text-amber-700 dark:text-amber-400" />
              গ্রুপ লিডারবোর্ড
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              সর্বোচ্চ কুইজ পয়েন্টধারী সদস্যরা
            </p>
          </div>

          {!user ? (
            <p className="py-6 text-sm text-slate-500 dark:text-slate-400">
              সদস্যদের লাইভ র‍্যাংকিং দেখতে গুগল দিয়ে লগইন করো।
            </p>
          ) : loadingBoard ? (
            <p className="py-6 text-sm text-slate-500">লিডারবোর্ড লোড হচ্ছে...</p>
          ) : leaderboard.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">এখনো কোনো পয়েন্ট জমা হয়নি।</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {leaderboard.map((m, idx) => (
                <div
                  key={m.uid}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`font-mono-num w-6 text-sm font-bold shrink-0 ${
                        idx === 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {m.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {CLASS_LABELS_BN[m.studentClass] || m.studentClass} ·{' '}
                        <span className="font-mono-num">{m.quizzesCompleted}</span> কুইজ
                      </p>
                    </div>
                  </div>
                  <span className="font-mono-num text-sm font-bold text-teal-700 dark:text-teal-400 shrink-0">
                    {m.points}
                  </span>
                </div>
              ))}
            </div>
          )}

          {user && myHistory.length > 0 && (
            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <History className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                আমার সাম্প্রতিক কুইজ
              </h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {myHistory.slice(0, 5).map((h) => (
                  <div key={h.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{h.subject}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{formatTimestampBn(h.createdAt)}</p>
                    </div>
                    <span className="font-mono-num font-bold text-teal-700 dark:text-teal-400 shrink-0">
                      {h.score}/{h.totalQuestions}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
