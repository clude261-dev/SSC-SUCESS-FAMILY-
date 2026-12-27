import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
  Clock,
  LogIn,
  Mail,
  MessageSquare,
  Newspaper,
  Settings,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { isSafePhotoUrl } from '../lib/imageCompress';
import { AppTab } from '../types';
import { useAuth } from './AuthContext';

export interface ActiveExamTimerBadge {
  examId: string;
  title: string;
  secondsLeft: number;
  totalSeconds: number;
}

interface HeaderProps {
  activeTab: AppTab;
  canGoBack: boolean;
  onGoBack: () => void;
  onSelectTab: (tab: AppTab) => void;
  onOpenProfile: (tab: 'profile' | 'settings') => void;
  onOpenOwnProfile?: () => void;
  activeExamTimer?: ActiveExamTimerBadge | null;
}

function formatMiniClock(totalSec: number): string {
  const s = Math.max(0, totalSec);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function Header({
  activeTab,
  canGoBack,
  onGoBack,
  onSelectTab,
  onOpenProfile,
  onOpenOwnProfile,
  activeExamTimer,
}: HeaderProps) {
  const { user, profile, authReady, isAdmin, signInWithGoogle } = useAuth();

  // 6 concise single-line nav links (kept high under header so Netlify bottom badge never covers anything)
  const navItems: Array<{
    id: AppTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'feed', label: 'ফিড', mobileLabel: 'ফিড', icon: Newspaper },
    { id: 'exam', label: 'এক্সাম হল', mobileLabel: 'এক্সাম', icon: ClipboardCheck },
    { id: 'suggestions', label: 'সাজেশন', mobileLabel: 'সাজেশন', icon: BookOpen },
    { id: 'chat', label: 'চ্যাট', mobileLabel: 'চ্যাট', icon: MessageSquare },
    { id: 'inbox', label: 'ইনবক্স', mobileLabel: 'ইনবক্স', icon: Mail },
    { id: 'quiz', label: 'কুইজ', mobileLabel: 'কুইজ', icon: Trophy },
  ];

  const myPhoto = profile?.photoURL || user?.photoURL || '';
  const hasSafePhoto = Boolean(myPhoto && isSafePhotoUrl(myPhoto));

  return (
    <>
      <header className="sticky top-0 z-40 pt-safe border-b border-teal-200/70 dark:border-slate-800 bg-gradient-to-r from-teal-50/90 via-white to-emerald-50/80 dark:from-slate-900 dark:via-slate-900 dark:to-slate-900 backdrop-blur-md shadow-xs">
        <div className="mx-auto flex h-14 sm:h-16 max-w-7xl items-center justify-between gap-1.5 sm:gap-6 px-2.5 sm:px-6 lg:px-8">
          {/* Zone 1: Compact app Back button (on sub-pages) + single-line brand wordmark */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 sm:flex-initial">
            {canGoBack && (
              <button
                type="button"
                onClick={onGoBack}
                className="inline-flex h-9 w-9 sm:h-9 sm:w-auto items-center justify-center rounded-xl border border-teal-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 sm:px-2.5 sm:py-1.5 gap-1 text-xs font-semibold text-teal-800 dark:text-slate-200 hover:border-teal-600 hover:bg-teal-50 dark:hover:text-teal-400 active:scale-95 transition-all cursor-pointer shrink-0 shadow-2xs"
                title="আগের পেজে ফিরে যাও"
                aria-label="পিছনে যাও"
              >
                <ArrowLeft className="h-4 w-4" />
                <span className="hidden sm:inline">পিছনে</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectTab('home')}
              className="font-display text-[14px] min-[390px]:text-[15px] sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink min-w-0 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer truncate max-w-full sm:max-w-none text-left"
            >
              SSC Success Point Family
            </button>
          </div>

          {/* Zone 2: concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-4 lg:gap-5" aria-label="মূল নেভিগেশন">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-teal-700 dark:bg-teal-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Active exam compact timer + Admin shield + Settings gear + Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {activeExamTimer && (
              <button
                type="button"
                onClick={() => onSelectTab('exam')}
                title={`চলমান পরীক্ষা: ${activeExamTimer.title}`}
                aria-label={`চলমান পরীক্ষার সময় বাকি ${formatMiniClock(activeExamTimer.secondsLeft)}`}
                className={`inline-flex h-8 sm:h-9 items-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-3 text-[11px] sm:text-xs font-mono-num font-extrabold shadow-sm cursor-pointer active:scale-95 transition-all shrink-0 ${
                  activeExamTimer.secondsLeft <= 60
                    ? 'bg-rose-600 text-white animate-pulse'
                    : activeExamTimer.secondsLeft <= 180
                    ? 'bg-amber-500 text-white'
                    : 'bg-teal-700 text-white'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-white animate-ping shrink-0 hidden sm:inline-block" />
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <span>{formatMiniClock(activeExamTimer.secondsLeft)}</span>
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onSelectTab('admin')}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border active:scale-95 transition-all cursor-pointer shrink-0 shadow-2xs ${
                  activeTab === 'admin'
                    ? 'border-teal-700 bg-gradient-to-br from-teal-600 to-emerald-700 text-white'
                    : 'border-teal-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-400 hover:border-teal-600'
                }`}
                title="অ্যাডমিন প্যানেল"
                aria-label="অ্যাডমিন প্যানেল"
              >
                <ShieldCheck className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenProfile('settings')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-teal-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-400 active:scale-95 transition-all cursor-pointer shrink-0 shadow-2xs"
              title="সেটিংস"
              aria-label="সেটিংস"
            >
              <Settings className="h-4 w-4" />
            </button>

            {!authReady ? (
              <div className="h-9 w-9 sm:w-20 rounded-xl bg-slate-100 dark:bg-slate-800" />
            ) : user ? (
              <button
                type="button"
                onClick={() => {
                  if (onOpenOwnProfile) onOpenOwnProfile();
                  else onSelectTab('profile');
                }}
                className={`flex h-9 items-center gap-2 rounded-xl border px-1.5 sm:px-2.5 text-sm font-semibold active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-2xs ${
                  activeTab === 'profile'
                    ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200'
                    : 'border-teal-200/80 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-teal-600 dark:hover:border-teal-500'
                }`}
                title="আমার প্রোফাইল খোলো"
                aria-label="প্রোফাইল খোলো"
              >
                {hasSafePhoto ? (
                  <img
                    src={myPhoto}
                    alt={profile?.displayName || 'প্রোফাইল'}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-teal-600 to-emerald-700 text-xs font-bold text-white shrink-0">
                    {(profile?.displayName || user.displayName || 'S').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="max-w-[96px] truncate hidden sm:inline">
                  {profile?.displayName || user.displayName || 'প্রোফাইল'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-700 px-3 sm:px-3.5 text-xs sm:text-sm font-semibold text-white hover:from-teal-700 hover:to-emerald-800 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
              >
                <LogIn className="h-4 w-4" />
                <span className="hidden sm:inline">গুগল লগইন</span>
                <span className="sm:hidden">লগইন</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile sticky top tab bar — larger, tactile, styled pill buttons */}
      <nav
        className="sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-30 grid grid-cols-6 gap-1 px-1.5 py-1.5 h-[64px] border-b border-teal-200/70 dark:border-slate-800 bg-slate-100/95 dark:bg-slate-950/95 backdrop-blur-md shadow-xs md:hidden"
        aria-label="মোবাইল নেভিগেশন"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-0.5 text-[10px] min-[390px]:text-[11px] font-bold active:scale-95 transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'border-teal-600/80 bg-gradient-to-br from-teal-600 to-emerald-700 text-white shadow-sm shadow-teal-700/25'
                  : 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 hover:border-teal-400 hover:text-teal-800 dark:hover:text-teal-300'
              }`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              <span className="leading-none truncate max-w-full">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
