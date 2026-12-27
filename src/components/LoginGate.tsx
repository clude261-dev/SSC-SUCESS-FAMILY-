import {
  BookOpen,
  GraduationCap,
  Loader2,
  LogIn,
  MessageSquare,
  Moon,
  Sun,
  Trophy,
} from 'lucide-react';
import { ASSETS } from '../lib/constants';
import { useAuth } from './AuthContext';
import { SafeImage } from './SafeImage';

interface LoginGateProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

export function LoginGate({ darkMode, onToggleDarkMode }: LoginGateProps) {
  const { signInWithGoogle, signingIn, authError, clearAuthError } = useAuth();

  return (
    <div className="min-h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Minimal Top Bar */}
      <header className="pt-safe border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
        <div className="h-14 sm:h-16 px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white shrink-0">
              <GraduationCap className="h-5 w-5" />
            </span>
            <span className="font-display text-[15px] sm:text-lg font-bold tracking-tight truncate">
              SSC Success Point Family
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-600 transition-colors cursor-pointer shrink-0"
            aria-label={darkMode ? 'লাইট মোড' : 'ডার্ক মোড'}
            title={darkMode ? 'লাইট মোড' : 'ডার্ক মোড'}
          >
            {darkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Centered Login Split */}
      <main className="flex-1 flex items-center justify-center px-3.5 py-5 sm:px-4 sm:py-12 pb-safe">
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl">
          {/* Left Visual Panel */}
          <div className="md:col-span-6 relative min-h-[195px] sm:min-h-[260px] md:min-h-[420px] bg-slate-100 dark:bg-slate-800">
            <SafeImage
              src={ASSETS.heroStudy}
              alt="SSC Success Point Family"
              fallbackTitle="SSC Success Point Family"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent" />
            <div className="relative h-full flex flex-col justify-end p-4 sm:p-7 text-white space-y-1.5 sm:space-y-2">
              <p className="text-[11px] sm:text-xs font-semibold text-teal-200">
                নোটস · সাজেশন · ফিড · চ্যাট · কুইজ
              </p>
              <h1 className="font-display text-xl sm:text-3xl font-extrabold leading-tight">
                প্রস্তুতি হোক গোছানো, ফলাফল হোক অসাধারণ।
              </h1>
              <p className="text-xs sm:text-sm text-slate-200/95 leading-relaxed">
                সকল বিষয়ের নোটস, PDF, সাজেশন, গ্রুপ চ্যাট ও ডেইলি MCQ কুইজ ব্যবহার করতে তোমার গুগল অ্যাকাউন্ট দিয়ে লগইন করো।
              </p>
            </div>
          </div>

          {/* Right Login Card */}
          <div className="md:col-span-6 p-5 sm:p-8 flex flex-col justify-center space-y-5 sm:space-y-6">
            <div className="space-y-1.5">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-50">
                অ্যাকাউন্টে লগইন করো
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                এখানে কোনো গেস্ট অ্যাকাউন্ট নেই—সবার নোটস ও ডেটা নিরাপদ রাখতে শুধু গুগল লগইনের মাধ্যমে প্রবেশ করো।
              </p>
            </div>

            {authError && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 px-4 py-3 text-xs sm:text-sm text-rose-800 dark:text-rose-200 space-y-1.5">
                <p className="font-medium leading-relaxed">{authError}</p>
                <button
                  type="button"
                  onClick={clearAuthError}
                  className="text-xs font-bold underline cursor-pointer"
                >
                  বার্তা বন্ধ করো
                </button>
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-teal-700 px-5 py-3.5 text-sm sm:text-base font-bold text-white hover:bg-teal-800 disabled:opacity-70 active:scale-[0.98] transition-all shadow-sm cursor-pointer"
            >
              {signingIn ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  গুগল লগইন খোলা হচ্ছে...
                </>
              ) : (
                <>
                  <LogIn className="h-5 w-5" />
                  গুগল দিয়ে লগইন করো
                </>
              )}
            </button>

            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-2.5">
                <BookOpen className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>সকল বিষয়ের সাজেশন, PDF, ছবি, অডিও ও নোটস</span>
              </div>
              <div className="flex items-center gap-2.5">
                <MessageSquare className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>কমিউনিটি পোস্ট ফিড ও @মেনশনসহ গ্রুপ চ্যাট</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Trophy className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>ডেইলি MCQ কুইজ ও লাইভ লিডারবোর্ড</span>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              প্রথমবার লগইন করলে তোমার নাম, শ্রেণি ও বিভাগ সেট করে নিতে পারবে। পপ-আপ ব্লক থাকলে ব্রাউজারের পপ-আপ অনুমতি চালু করো।
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
