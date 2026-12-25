import React, { useRef, useState } from 'react';
import {
  BookmarkPlus,
  Bot,
  Image as ImageIcon,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ASSETS,
  CLASS_LABELS_BN,
  DEFAULT_SUBJECT,
  STARTER_AI_PROMPTS,
  STUDENT_CLASSES,
  SUBJECTS,
} from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { FIELD_LIMITS, StudentClass, SuggestionClassFilter, generateSafeId } from '../types';
import { useAuth } from './AuthContext';
import { SafeImage } from './SafeImage';

interface TutorTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
  previewImage?: string;
}

export function AiTutorView() {
  const { user, profile, isAdmin } = useAuth();
  const [studentClass, setStudentClass] = useState<StudentClass>(profile?.studentClass || 'Class 10');
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<TutorTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedToast, setSavedToast] = useState('');

  // Optional image attachment (math/science problem photo)
  const [attachedBase64, setAttachedBase64] = useState('');
  const [attachedMime, setAttachedMime] = useState('');
  const [attachedPreview, setAttachedPreview] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('অনুগ্রহ করে শুধু ছবির ফাইল (JPG/PNG) সিলেক্ট করো।');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg('ছবির সাইজ ৪ MB এর কম হতে হবে।');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      setAttachedBase64(base64);
      setAttachedMime(file.type);
      setAttachedPreview(result);
      setErrorMsg('');
    };
    reader.readAsDataURL(file);
  }

  function clearAttachment() {
    setAttachedBase64('');
    setAttachedMime('');
    setAttachedPreview('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function submitQuestion(textToSend: string) {
    const clean = textToSend.trim();
    if (!clean || loading) return;

    const userTurn: TutorTurn = {
      id: generateSafeId('u'),
      role: 'user',
      text: clean,
      previewImage: attachedPreview || undefined,
    };

    const currentHistory = turns.map((t) => ({ role: t.role, text: t.text }));
    const imgData = attachedBase64;
    const imgMime = attachedMime;

    setTurns((prev) => [...prev, userTurn]);
    setPrompt('');
    clearAttachment();
    setLoading(true);
    setErrorMsg('');

    window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);

    try {
      const response = await fetch('/api/ai/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          studentClass: CLASS_LABELS_BN[studentClass] || studentClass,
          subject,
          history: currentHistory,
          imageData: imgData || undefined,
          imageMimeType: imgMime || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.answer) {
        setErrorMsg(data?.error || 'উত্তর তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করো।');
        return;
      }

      setTurns((prev) => [
        ...prev,
        {
          id: generateSafeId('m'),
          role: 'model',
          text: String(data.answer),
        },
      ]);
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    } catch {
      setErrorMsg('সার্ভারের সাথে সংযোগ পাওয়া যায়নি। একটু পরে আবার চেষ্টা করো।');
    } finally {
      setLoading(false);
    }
  }

  async function saveToSuggestions(answerText: string) {
    if (!user) {
      setErrorMsg('সাজেশন হাবে সেভ করতে প্রথমে গুগল দিয়ে লগইন করো।');
      return;
    }
    const id = generateSafeId('sug');
    const safeClass: SuggestionClassFilter =
      studentClass === 'Mentor' ? 'All Classes' : (studentClass as SuggestionClassFilter);
    const derivedTitle = answerText
      .replace(/[#*_`]/g, '')
      .split('\n')
      .find((line) => line.trim().length > 5)
      ?.trim()
      .slice(0, 90) || `${subject} — AI নোট`;

    const targetVisibility: 'group' | 'private' = isAdmin ? 'group' : 'private';

    try {
      await setDoc(doc(db, 'suggestions', id), {
        id,
        authorId: user.uid,
        authorName: (profile?.displayName || user.displayName || 'Student').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        authorClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        title: derivedTitle.slice(0, FIELD_LIMITS.SUGGESTION_TITLE_MAX),
        subject: subject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
        studentClass: safeClass,
        category: 'Short Note',
        chapter: 'AI সহায়ক নোট',
        content: answerText.slice(0, FIELD_LIMITS.SUGGESTION_CONTENT_MAX),
        upvotesCount: 0,
        pinned: false,
        visibility: targetVisibility,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSavedToast(
        isAdmin
          ? 'সবার জন্য সাজেশন হাবে প্রকাশ হয়েছে!'
          : 'তোমার ব্যক্তিগত নোটে সেভ হয়েছে (শুধু তুমিই দেখতে পাবে)!'
      );
      window.setTimeout(() => setSavedToast(''), 3500);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `suggestions/${id}`);
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-20 md:pb-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Left Context Deck (shown below chat on mobile for instant messaging) */}
        <aside className="order-2 lg:order-1 lg:col-span-4 space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="h-32 sm:h-36 overflow-hidden bg-slate-100 dark:bg-slate-800">
              <SafeImage
                src={ASSETS.aiTutor}
                alt="AI স্টাডি টিউটর ডেস্ক"
                fallbackTitle="AI স্টাডি টিউটর"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="p-5 space-y-4">
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  SSC AI স্টাডি টিউটর
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  বাংলা, ইংরেজি বা Banglish—যেভাবে খুশি প্রশ্ন করো। অংকের খাতার ছবি তুলেও সমাধান নিতে পারো।
                </p>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    শ্রেণি নির্বাচন করো
                  </label>
                  <select
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value as StudentClass)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {STUDENT_CLASSES.map((c) => (
                      <option key={c} value={c}>
                        {CLASS_LABELS_BN[c]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    বিষয়
                  </label>
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              দ্রুত প্রশ্ন শুরু করো
            </h2>
            <div className="space-y-2">
              {STARTER_AI_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void submitQuestion(q)}
                  disabled={loading}
                  className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-600 dark:hover:border-teal-500 transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Main Tutor Conversation (shown FIRST on phones) */}
        <section className="order-1 lg:order-2 lg:col-span-8 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden h-[calc(100dvh-10rem)] min-h-[420px] max-h-[680px] lg:h-[calc(100dvh-9rem)] lg:max-h-none lg:min-h-[540px]">
          <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white shrink-0">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  তোমার ব্যক্তিগত শিক্ষক
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {CLASS_LABELS_BN[studentClass]} · {subject}
                </p>
              </div>
            </div>
            {turns.length > 0 && (
              <button
                type="button"
                onClick={() => setTurns([])}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                নতুন চ্যাট
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto scroll-touch px-3.5 sm:px-5 py-4 sm:py-5 space-y-4 sm:space-y-5">
            {turns.length === 0 ? (
              <div className="mx-auto max-w-md text-center py-14 space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400">
                  <Bot className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  আজকে কোন বিষয় নিয়ে পড়বে?
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  যেকোনো অংকের সমাধান, পদার্থ/রসায়নের সূত্র, বাংলা ব্যাকরণ, ইংরেজি গ্রামার অথবা SSC পরীক্ষার সাজেশন জিজ্ঞেস করো।
                </p>
              </div>
            ) : (
              turns.map((turn) => (
                <div
                  key={turn.id}
                  className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-xl px-4 py-3 ${
                      turn.role === 'user'
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {turn.previewImage && (
                      <img
                        src={turn.previewImage}
                        alt="সংযুক্ত প্রশ্ন"
                        className="max-h-48 rounded-lg mb-2 object-contain bg-white/10"
                      />
                    )}
                    {turn.role === 'model' ? (
                      <>
                        <div className="study-prose">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.text}</ReactMarkdown>
                        </div>
                        <div className="mt-3 pt-2 border-t border-slate-200/80 dark:border-slate-700 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => void saveToSuggestions(turn.text)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" />
                            {isAdmin ? 'সবার জন্য সাজেশনে সেভ করো' : 'আমার নোটে সেভ করো'}
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="text-sm whitespace-pre-wrap leading-relaxed">{turn.text}</p>
                    )}
                  </div>
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-2 text-sm text-teal-700 dark:text-teal-400 font-medium">
                <Bot className="h-4 w-4 animate-pulse" />
                উত্তর সাজানো হচ্ছে...
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {errorMsg && (
            <div className="px-5 py-2 bg-rose-50 dark:bg-rose-950/50 border-t border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {savedToast && (
            <div className="px-5 py-2 bg-teal-50 dark:bg-teal-950/60 border-t border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-800 dark:text-teal-300">
              {savedToast}
            </div>
          )}

          {attachedPreview && (
            <div className="px-5 py-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3 bg-slate-50 dark:bg-slate-800/40">
              <img
                src={attachedPreview}
                alt="প্রিভিউ"
                className="h-12 w-12 rounded-md object-cover border border-slate-200 dark:border-slate-700"
              />
              <span className="text-xs text-slate-600 dark:text-slate-300 flex-1">
                ছবি সংযুক্ত হয়েছে—প্রশ্ন লিখে পাঠিয়ে দাও।
              </span>
              <button
                type="button"
                onClick={clearAttachment}
                className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(prompt);
            }}
            className="flex items-center gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all shrink-0 cursor-pointer"
              title="প্রশ্নের ছবি যুক্ত করো"
              aria-label="ছবি যুক্ত করো"
            >
              <ImageIcon className="h-5 w-5" />
            </button>
            <input
              type="text"
              enterKeyHint="send"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="প্রশ্ন লেখো... (অংক, বিজ্ঞান, ব্যাকরণ)"
              className="flex-1 min-w-0 h-11 sm:h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 sm:px-4 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
            <button
              type="submit"
              disabled={!prompt.trim() || loading}
              className="inline-flex h-11 sm:h-10 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 sm:px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 active:scale-95 transition-all shrink-0 cursor-pointer"
              aria-label="প্রশ্ন পাঠাও"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">জিজ্ঞেস</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
