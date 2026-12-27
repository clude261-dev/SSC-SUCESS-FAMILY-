import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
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

interface HeaderProps {
  activeTab: AppTab;
  canGoBack: boolean;
  onGoBack: () => void;
  onSelectTab: (tab: AppTab) => void;
  onOpenProfile: (tab: 'profile' | 'settings') => void;
  onOpenOwnProfile?: () => void;
}

export function Header({
  activeTab,
  canGoBack,
  onGoBack,
  onSelectTab,
  onOpenProfile,
  onOpenOwnProfile,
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
    { id: 'suggestions', label: 'নোটস', mobileLabel: 'নোটস', icon: BookOpen },
    { id: 'chat', label: 'চ্যাট', mobileLabel: 'চ্যাট', icon: MessageSquare },
    { id: 'inbox', label: 'ইনবক্স', mobileLabel: 'ইনবক্স', icon: Mail },
    { id: 'quiz', label: 'কুইজ', mobileLabel: 'কুইজ', icon: Trophy },
  ];

  const myPhoto = profile?.photoURL || user?.photoURL || '';
  const hasSafePhoto = Boolean(myPhoto && isSafePhotoUrl(myPhoto));

  return (
    <>
      <header className="sticky top-0 z-40 pt-safe border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 sm:h-16 max-w-7xl items-center justify-between gap-1.5 sm:gap-6 px-2 sm:px-6 lg:px-8">
          {/* Zone 1: Compact app Back button (on sub-pages) + single-line brand wordmark */}
          <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-1 sm:flex-initial">
            {canGoBack && (
              <button
                type="button"
                onClick={onGoBack}
                className="inline-flex h-9 w-9 sm:h-9 sm:w-auto items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 sm:px-2.5 sm:py-1.5 gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-400 active:scale-95 transition-all cursor-pointer shrink-0"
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
              className="font-display text-[13px] min-[390px]:text-[15px] sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink min-w-0 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer truncate max-w-full sm:max-w-none text-left"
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

          {/* Zone 3: Admin shield (if admin) + Settings gear + Avatar (opens Profile Page) */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => onSelectTab('admin')}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border active:scale-95 transition-all cursor-pointer shrink-0 ${
                  activeTab === 'admin'
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-teal-700 dark:text-teal-400 hover:border-teal-600'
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-400 active:scale-95 transition-all cursor-pointer shrink-0"
              title="সেটিংস"
              aria-label="সেটিংস"
            >
              <Settings className="h-4 w-4" />
            </button>

            {!authReady ? (
              <div className="h-9 w-9 sm:w-20 rounded-lg bg-slate-100 dark:bg-slate-800" />
            ) : user ? (
              <button
                type="button"
                onClick={() => {
                  if (onOpenOwnProfile) onOpenOwnProfile();
                  else onSelectTab('profile');
                }}
                className={`flex h-9 items-center gap-2 rounded-lg border px-1.5 sm:px-2.5 text-sm font-semibold active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'profile'
                    ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-200'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:border-teal-600 dark:hover:border-teal-500'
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
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white shrink-0">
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
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-2.5 sm:px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                <span className="hidden sm:inline">গুগল লগইন</span>
                <span className="sm:hidden">লগইন</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile sticky top tab bar (placed under header so floating hosting badges never cover tabs) */}
      <nav
        className="sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-30 grid grid-cols-6 h-11 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md md:hidden"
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
              className={`relative flex h-full min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-semibold active:scale-95 transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'text-teal-700 dark:text-teal-400 bg-teal-50/50 dark:bg-teal-950/30'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {isActive && (
                <span className="absolute bottom-0 inset-x-1.5 h-0.5 rounded-t-full bg-teal-700 dark:bg-teal-400" />
              )}
              <Icon className="h-[16px] w-[16px] shrink-0" />
              <span className="leading-none truncate max-w-full">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
