import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Clock,
  Mail,
  Megaphone,
  MessageSquare,
  Newspaper,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ASSETS,
  CATEGORY_LABELS_BN,
  CLASS_LABELS_BN,
  DEFAULT_SUBJECT,
  PREVIEW_NOTICES,
  PREVIEW_SUGGESTIONS,
  SUBJECTS,
  formatTimestampBn,
} from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  AppTab,
  FIELD_LIMITS,
  Notice,
  NoticePriority,
  StudyTask,
  Suggestion,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { useMemberDirectory } from './MemberDirectoryContext';
import { SafeImage } from './SafeImage';
import { StudyToolsSection } from './StudyToolsSection';

interface HomeViewProps {
  onSelectTab: (tab: AppTab) => void;
  examDate: string;
  onExamDateChange: (val: string) => void;
}

export function HomeView({ onSelectTab, examDate, onExamDateChange }: HomeViewProps) {
  const { user, profile, authReady, isAdmin, signInWithGoogle } = useAuth();
  const { members } = useMemberDirectory();

  // Stats & Notices from Firestore (when signed in)
  const [membersCount, setMembersCount] = useState<number | null>(null);
  const [suggestionsCount, setSuggestionsCount] = useState<number | null>(null);
  const [recentSuggestions, setRecentSuggestions] = useState<Suggestion[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loadingNotices, setLoadingNotices] = useState(false);

  // Admin Notice Modal
  const [showNoticeModal, setShowNoticeModal] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticePriority, setNoticePriority] = useState<NoticePriority>('Important');
  const [savingNotice, setSavingNotice] = useState(false);

  // Personal Study Checklist (Firestore for signed-in, local fallback for guests)
  const [tasks, setTasks] = useState<StudyTask[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskSubject, setTaskSubject] = useState(DEFAULT_SUBJECT);

  // SSC Exam Countdown (synced with global Settings)
  const [daysLeft, setDaysLeft] = useState(0);

  // Pomodoro Focus Timer (25 min study / 5 min break)
  const [timerMode, setTimerMode] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  useEffect(() => {
    const target = new Date(`${examDate}T09:00:00`).getTime();
    const diff = Math.max(0, Math.ceil((target - Date.now()) / (1000 * 60 * 60 * 24)));
    setDaysLeft(diff);
  }, [examDate]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          const nextMode = timerMode === 'focus' ? 'break' : 'focus';
          setTimerMode(nextMode);
          return nextMode === 'focus' ? 25 * 60 : 5 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, timerMode]);

  useEffect(() => {
    if (!authReady || !user) {
      setMembersCount(null);
      setSuggestionsCount(null);
      setRecentSuggestions([]);
      setNotices([]);
      setTasks([]);
      return;
    }

    let cancelled = false;
    async function loadDashboard() {
      setLoadingNotices(true);
      try {
        const [mCount, sCount, nSnap, tSnap, sugSnap] = await Promise.all([
          getCountFromServer(query(collection(db, 'users'), where('visibility', '==', 'group'))),
          getCountFromServer(
            query(collection(db, 'suggestions'), where('visibility', '==', 'group'))
          ),
          getDocs(
            query(collection(db, 'notices'), where('visibility', '==', 'group'), limit(12))
          ),
          getDocs(
            query(
              collection(db, 'users', user!.uid, 'tasks'),
              where('ownerId', '==', user!.uid),
              limit(30)
            )
          ),
          getDocs(
            query(collection(db, 'suggestions'), where('visibility', '==', 'group'), limit(10))
          ),
        ]);

        if (cancelled) return;
        setMembersCount(mCount.data().count);
        setSuggestionsCount(sCount.data().count);

        const loadedNotices = nSnap.docs.map((d) => d.data() as Notice);
        loadedNotices.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setNotices(loadedNotices);

        const loadedTasks = tSnap.docs.map((d) => d.data() as StudyTask);
        loadedTasks.sort((a, b) => Number(a.completed) - Number(b.completed));
        setTasks(loadedTasks);

        const loadedSugs = sugSnap.docs.map((d) => d.data() as Suggestion);
        loadedSugs.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
        });
        setRecentSuggestions(loadedSugs.slice(0, 4));
      } catch (error) {
        console.error('Dashboard load error:', error);
      } finally {
        if (!cancelled) setLoadingNotices(false);
      }
    }

    void loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  async function handleAddTask(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const clean = taskTitle.trim().slice(0, FIELD_LIMITS.TASK_TITLE_MAX);
    if (!clean) return;
    const id = generateSafeId('task');
    setTaskTitle('');

    const path = `users/${user.uid}/tasks/${id}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'tasks', id), {
        id,
        ownerId: user.uid,
        title: clean,
        subject: taskSubject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
        completed: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTasks((prev) => [{ id, ownerId: user.uid, title: clean, subject: taskSubject, completed: false }, ...prev]);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async function handleToggleTask(task: StudyTask) {
    if (!user) return;
    const nextDone = !task.completed;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completed: nextDone } : t)));
    try {
      await updateDoc(doc(db, 'users', user.uid, 'tasks', task.id), {
        title: task.title,
        subject: task.subject,
        completed: nextDone,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}/tasks/${task.id}`);
    }
  }

  async function handleDeleteTask(taskId: string) {
    if (!user) return;
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'tasks', taskId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/tasks/${taskId}`);
    }
  }

  async function handleCreateNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !isAdmin) return;
    const cleanTitle = noticeTitle.trim().slice(0, FIELD_LIMITS.NOTICE_TITLE_MAX);
    const cleanBody = noticeBody.trim().slice(0, FIELD_LIMITS.NOTICE_BODY_MAX);
    if (cleanTitle.length < FIELD_LIMITS.NOTICE_TITLE_MIN || cleanBody.length < FIELD_LIMITS.NOTICE_BODY_MIN) {
      return;
    }
    setSavingNotice(true);
    const id = generateSafeId('notice');
    try {
      await setDoc(doc(db, 'notices', id), {
        id,
        authorId: user.uid,
        authorName: (profile?.displayName || user.displayName || 'Admin').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        title: cleanTitle,
        body: cleanBody,
        priority: noticePriority,
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNotices((prev) => [
        {
          id,
          authorId: user.uid,
          authorName: profile?.displayName || user.displayName || 'Admin',
          title: cleanTitle,
          body: cleanBody,
          priority: noticePriority,
          visibility: 'group',
          createdAt: { seconds: Math.floor(Date.now() / 1000) },
        },
        ...prev,
      ]);
      setNoticeTitle('');
      setNoticeBody('');
      setShowNoticeModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `notices/${id}`);
    } finally {
      setSavingNotice(false);
    }
  }

  async function handleDeleteNotice(id: string) {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'notices', id));
      setNotices((prev) => prev.filter((n) => n.id !== id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `notices/${id}`);
    }
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-6 sm:space-y-10 pb-16 md:pb-12">
      {/* Hero Split (balanced 2-column grid with items-stretch) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-5 sm:space-y-6">
          <h1
            className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.2]"
            style={{ textWrap: 'balance' }}
          >
            প্রস্তুতি হোক গোছানো, ফলাফল হোক অসাধারণ।
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
            প্রতিটি বিষয়ের রেডিমেড নোটস ও PDF, কমিউনিটি পোস্ট ফিড, বন্ধুদের সাথে @মেনশনসহ লাইভ আলোচনা এবং ডেইলি MCQ কুইজ—সাফল্যের পথে তোমার প্রতিদিনের সঙ্গী।
          </p>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
            {user ? (
              <button
                type="button"
                onClick={() => onSelectTab(isAdmin ? 'admin' : 'suggestions')}
                className="col-span-2 sm:col-auto inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 sm:px-6 py-2.5 sm:py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAdmin ? <BookOpen className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
                {isAdmin ? 'অ্যাডমিন প্যানেল খোলো' : 'নোটস ও সাজেশন দেখো'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="col-span-2 sm:col-auto inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 sm:px-6 py-2.5 sm:py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                গুগল দিয়ে যুক্ত হও
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectTab('exam')}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg bg-amber-600 px-3 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-white hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ClipboardCheck className="h-4 w-4 shrink-0" />
              এক্সাম হল
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('feed')}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 dark:hover:border-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Newspaper className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
              কমিউনিটি ফিড
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('inbox')}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 dark:hover:border-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mail className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
              ইনবক্স
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('quiz')}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 dark:hover:border-teal-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trophy className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              MCQ কুইজ খেলো
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative h-72 sm:h-96 lg:h-full min-h-[320px] w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
            <SafeImage
              src={ASSETS.heroStudy}
              alt="SSC Success Point Family শিক্ষার্থীরা একসাথে পড়ালেখা করছে"
              fallbackTitle="SSC Success Point Family"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent" />
            <div className="absolute bottom-5 left-5 right-5 text-white">
              <p className="text-xs font-medium text-teal-100">
                নোটস · আলোচনা · কুইজ · ফোকাস
              </p>
              <p className="text-lg font-bold mt-0.5">
                SSC Success Point Family
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Full-width 4-column overview & exam countdown strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-5 min-w-0">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
            পরীক্ষার বাকি সময়
          </p>
          <p className="font-mono-num text-2xl sm:text-3xl font-bold text-teal-700 dark:text-teal-400 mt-1">
            {daysLeft} <span className="text-sm sm:text-base font-sans font-semibold text-slate-600 dark:text-slate-300">দিন</span>
          </p>
          <label className="mt-2 flex flex-wrap items-center gap-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            <span>তারিখ:</span>
            <input
              type="date"
              value={examDate}
              onChange={(e) => onExamDateChange(e.target.value)}
              className="bg-transparent max-w-full min-w-0 text-[11px] sm:text-xs font-mono-num text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
            />
          </label>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-5 min-w-0">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
            ফ্যামিলি সদস্য
          </p>
          <p className="font-mono-num text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {members.length > 0 ? members.length : membersCount !== null ? membersCount : '—'}
          </p>
          <p className="mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {user ? 'নিবন্ধিত শিক্ষার্থী' : 'লগইন করলে দেখা যাবে'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-5 min-w-0">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
            শেয়ার করা সাজেশন
          </p>
          <p className="font-mono-num text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {suggestionsCount !== null ? suggestionsCount : '—'}
          </p>
          <p className="mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {user ? 'সকল বিষয়ের নোট ও সূত্র' : 'সাজেশন হাবে ব্রাউজ করো'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-5 min-w-0">
          <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
            আমার কুইজ পয়েন্ট
          </p>
          <p className="font-mono-num text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-400 mt-1">
            {profile?.points ?? 0}
          </p>
          <p className="mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {profile ? `${profile.quizzesCompleted}টি কুইজ সম্পন্ন` : 'কুইজ খেলে পয়েন্ট জেতো'}
          </p>
        </div>
      </section>

      {/* Main Workspace: Notice Board + Study Checklist + Focus Timer */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Notice Board */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-teal-700 dark:text-teal-400" />
                গ্রুপ নোটিশ বোর্ড
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                গুরুত্বপূর্ণ ঘোষণা ও পরীক্ষার আপডেট
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowNoticeModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                নতুন নোটিশ
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {loadingNotices ? (
              <p className="py-6 text-sm text-slate-500">নোটিশ লোড হচ্ছে...</p>
            ) : user && notices.length > 0 ? (
              notices.map((n) => (
                <article key={n.id} className="py-4 first:pt-1 last:pb-1 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {n.priority === 'Exam'
                          ? 'পরীক্ষা আপডেট'
                          : n.priority === 'Important'
                          ? 'জরুরি ঘোষণা'
                          : 'সাধারণ নোটিশ'}{' '}
                        · {n.authorName} · {formatTimestampBn(n.createdAt)}
                      </p>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                        {n.title}
                      </h3>
                    </div>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteNotice(n.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                        aria-label="নোটিশ মুছুন"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {n.body}
                  </p>
                </article>
              ))
            ) : (
              PREVIEW_NOTICES.map((n) => (
                <article key={n.title} className="py-4 first:pt-1 last:pb-1 space-y-1.5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {n.priority === 'Important' ? 'জরুরি ঘোষণা' : 'সাধারণ নোটিশ'} · SSC Success Point Family
                  </p>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{n.title}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {n.body}
                  </p>
                </article>
              ))
            )}
          </div>
        </div>

        {/* Daily Study Checklist */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              আজকের পড়ার তালিকা
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {user ? 'তোমার অ্যাকাউন্টে নিরাপদে সেভ থাকে' : 'লগইন করলে সব ডিভাইসে সিঙ্ক থাকবে'}
            </p>
          </div>

          <form onSubmit={handleAddTask} className="space-y-2.5">
            <input
              type="text"
              maxLength={FIELD_LIMITS.TASK_TITLE_MAX}
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="যেমন: গণিত অধ্যায় ৩.২ অনুশীলন"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 sm:py-2 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
            <div className="flex items-center gap-2">
              <select
                value={taskSubject}
                onChange={(e) => setTaskSubject(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2.5 sm:py-2 text-sm sm:text-xs text-slate-800 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
              >
                {SUBJECTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-white hover:bg-teal-800 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                যোগ করো
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto scroll-touch">
            {tasks.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                এখনো কোনো পড়ার টাস্ক যোগ করা হয়নি।
              </p>
            ) : (
              tasks.map((task) => (
                <div key={task.id} className="flex items-start justify-between gap-2 py-3">
                  <button
                    type="button"
                    onClick={() => void handleToggleTask(task)}
                    className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    {task.completed ? (
                      <CheckCircle2 className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm leading-snug ${
                          task.completed
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'font-medium text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {task.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {task.subject}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteTask(task.id)}
                    className="p-1 text-slate-400 hover:text-rose-600 transition-colors shrink-0 cursor-pointer"
                    aria-label="টাস্ক মুছুন"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Pomodoro Focus Timer */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4 sm:space-y-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Clock className="h-5 w-5 text-amber-700 dark:text-amber-400" />
              ফোকাস টাইমার
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              পোমোডোরো পদ্ধতিতে মনোযোগ বাড়ান
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerMode('focus');
                setSecondsLeft(25 * 60);
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                timerMode === 'focus'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              পড়া (২৫ মি.)
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerMode('break');
                setSecondsLeft(5 * 60);
              }}
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                timerMode === 'break'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              বিরতি (৫ মি.)
            </button>
          </div>

          <div className="text-center py-4 rounded-xl bg-slate-50 dark:bg-slate-800/60">
            <p className="font-mono-num text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {mm}:{ss}
            </p>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-2">
              {timerRunning
                ? timerMode === 'focus'
                  ? 'মনোযোগ দিয়ে পড়ো...'
                  : 'একটু বিশ্রাম নাও...'
                : timerMode === 'focus'
                ? 'শুরু করার জন্য প্রস্তুত'
                : 'বিরতি নিতে প্রস্তুত'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
            >
              {timerRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {timerRunning ? 'বিরতি' : 'শুরু করো'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setSecondsLeft(timerMode === 'focus' ? 25 * 60 : 5 * 60);
              }}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 p-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="রিসেট করো"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Feature Showcase Section (Suggestions, AI Tutor, Quiz Arena) */}
      <section className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              পড়ালেখার সব আয়োজন এক জায়গায়
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              যেকোনো ফিচারে ক্লিক করে সরাসরি কাজ শুরু করো
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <button
            type="button"
            onClick={() => onSelectTab('suggestions')}
            className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-teal-600 dark:hover:border-teal-500 transition-colors cursor-pointer"
          >
            <div className="h-44 overflow-hidden bg-slate-100 dark:bg-slate-800">
              <SafeImage
                src={ASSETS.suggestionsLibrary}
                alt="সাজেশন ও নোটস লাইব্রেরি"
                fallbackTitle="সাজেশন ও নোটস"
                className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </div>
            <div className="p-5 space-y-2">
              <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                ক্লাস ৬–১০ · অধ্যায়ভিত্তিক
              </p>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BookOpen className="h-4 w-4 shrink-0" />
                সাজেশন ও নোটস হাব
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                গ্রুপের সব ফাইনাল সাজেশন, সূত্রাবলি, মডেল টেস্ট ও গুরুত্বপূর্ণ CQ/MCQ একসাথে খুঁজো ও শেয়ার করো।
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('feed')}
            className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-teal-600 dark:hover:border-teal-500 transition-colors cursor-pointer"
          >
            <div className="h-44 overflow-hidden bg-slate-100 dark:bg-slate-800">
              <SafeImage
                src={ASSETS.heroStudy}
                alt="কমিউনিটি পোস্ট ফিড"
                fallbackTitle="কমিউনিটি ফিড"
                className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </div>
            <div className="p-5 space-y-2">
              <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                ছবি · ভিডিও · ফাইল · লাইক ও কমেন্ট
              </p>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Newspaper className="h-4 w-4 shrink-0" />
                কমিউনিটি পোস্ট ফিড
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                খাতার ছবি, ভিডিও ও নোট পোস্ট করো, বন্ধুদের সাথে লাইক-কমেন্টে আলোচনা করো এবং কে লাইক দিল সরাসরি দেখো।
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('quiz')}
            className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-teal-600 dark:hover:border-teal-500 transition-colors cursor-pointer"
          >
            <div className="h-44 overflow-hidden bg-slate-100 dark:bg-slate-800">
              <SafeImage
                src={ASSETS.quizArena}
                alt="MCQ কুইজ ও লিডারবোর্ড"
                fallbackTitle="MCQ কুইজ"
                className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </div>
            <div className="p-5 space-y-2">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                লাইভ লিডারবোর্ড · ব্যাখ্যাসহ উত্তর
              </p>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Trophy className="h-4 w-4 shrink-0" />
                ডেইলি MCQ কুইজ
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                যেকোনো অধ্যায়ের উপর তাৎক্ষণিক কুইজ খেলো, ব্যাখ্যা দেখো এবং গ্রুপ লিডারবোর্ডে এগিয়ে থাকো।
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Smart Study Tools: GPA Calculator, Routine Builder, Formula Flashcards */}
      <StudyToolsSection />

      {/* Popular Suggestion Highlights (live public Owner/Admin suggestions when signed in) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {user && recentSuggestions.length > 0
              ? 'সর্বশেষ প্রকাশিত সাজেশন ও নোটস'
              : 'জনপ্রিয় সাজেশন ও সূত্রাবলি'}
          </h2>
          <button
            type="button"
            onClick={() => onSelectTab('suggestions')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            সবগুলো দেখো
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {user && recentSuggestions.length > 0
            ? recentSuggestions.map((item) => (
                <div
                  key={item.id}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 max-w-2xl">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {item.pinned ? 'পিন করা · ' : ''}
                      {CLASS_LABELS_BN[item.studentClass] || item.studentClass} · {item.subject} ·{' '}
                      {CATEGORY_LABELS_BN[item.category]}
                      {item.pdfUrl ? ' · PDF' : ''}
                    </p>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
                      {item.content.replace(/[#*_`]/g, '')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectTab('suggestions')}
                    className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    পড়ো
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            : PREVIEW_SUGGESTIONS.map((item) => (
                <div
                  key={item.title}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 max-w-2xl">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {item.studentClass} · {item.subject} · {item.category}
                    </p>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{item.excerpt}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectTab('suggestions')}
                    className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    পড়ো
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
        </div>
      </section>

      {/* Admin Notice Creation Modal */}
      {showNoticeModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-pop-in w-full max-w-md max-h-[90dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 sm:py-4 shrink-0">
              <h3 className="font-bold text-slate-900 dark:text-slate-100">নতুন নোটিশ প্রকাশ করো</h3>
              <button
                type="button"
                onClick={() => setShowNoticeModal(false)}
                className="p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateNotice} className="p-4 sm:p-6 space-y-4 overflow-y-auto scroll-touch">
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  শিরোনাম
                </label>
                <input
                  type="text"
                  required
                  minLength={FIELD_LIMITS.NOTICE_TITLE_MIN}
                  maxLength={FIELD_LIMITS.NOTICE_TITLE_MAX}
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  গুরুত্ব
                </label>
                <select
                  value={noticePriority}
                  onChange={(e) => setNoticePriority(e.target.value as NoticePriority)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                >
                  <option value="Important">জরুরি ঘোষণা</option>
                  <option value="Exam">পরীক্ষা আপডেট</option>
                  <option value="Normal">সাধারণ নোটিশ</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  বিস্তারিত বার্তা
                </label>
                <textarea
                  required
                  rows={4}
                  minLength={FIELD_LIMITS.NOTICE_BODY_MIN}
                  maxLength={FIELD_LIMITS.NOTICE_BODY_MAX}
                  value={noticeBody}
                  onChange={(e) => setNoticeBody(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNoticeModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingNotice}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingNotice ? 'প্রকাশ হচ্ছে...' : 'প্রকাশ করো'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
