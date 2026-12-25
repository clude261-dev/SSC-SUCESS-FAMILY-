import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  LogIn,
  MessageSquare,
  Newspaper,
  Settings,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { AppTab } from '../types';
import { useAuth } from './AuthContext';

interface HeaderProps {
  activeTab: AppTab;
  canGoBack: boolean;
  onGoBack: () => void;
  onSelectTab: (tab: AppTab) => void;
  onOpenProfile: (tab: 'profile' | 'settings') => void;
}

export function Header({
  activeTab,
  canGoBack,
  onGoBack,
  onSelectTab,
  onOpenProfile,
}: HeaderProps) {
  const { user, profile, authReady, signInWithGoogle } = useAuth();

  // 6 concise single-line nav links; brand wordmark always navigates Home
  const navItems: Array<{ id: AppTab; label: string; mobileLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'feed', label: 'ফিড', mobileLabel: 'ফিড', icon: Newspaper },
    { id: 'chat', label: 'গ্রুপ চ্যাট', mobileLabel: 'চ্যাট', icon: MessageSquare },
    { id: 'suggestions', label: 'নোটস', mobileLabel: 'নোটস', icon: BookOpen },
    { id: 'ai', label: 'AI টিউটর', mobileLabel: 'AI', icon: Bot },
    { id: 'quiz', label: 'কুইজ', mobileLabel: 'কুইজ', icon: Trophy },
    { id: 'admin', label: 'অ্যাডমিন', mobileLabel: 'অ্যাডমিন', icon: ShieldCheck },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 h-14 sm:h-16 pt-safe border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-2 sm:gap-8 px-2.5 sm:px-6 lg:px-8">
          {/* Zone 1: Compact app Back button (on sub-pages) + single-line brand wordmark */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink">
            {canGoBack && (
              <button
                type="button"
                onClick={onGoBack}
                className="inline-flex h-10 w-10 sm:h-9 sm:w-auto items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 sm:px-2.5 sm:py-1.5 gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-400 active:scale-95 transition-all cursor-pointer shrink-0"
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
              className="font-display text-[15px] sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink min-w-0 hover:text-teal-700 dark:hover:text-teal-400 transition-colors cursor-pointer truncate max-w-[165px] sm:max-w-none"
            >
              SSC Success Point Family
            </button>
          </div>

          {/* Zone 2: concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-5" aria-label="মূল নেভিগেশন">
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

          {/* Zone 3: Settings gear + auth/profile action */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenProfile('settings')}
              className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-400 active:scale-95 transition-all cursor-pointer shrink-0"
              title="সেটিংস"
              aria-label="সেটিংস"
            >
              <Settings className="h-4 w-4" />
            </button>

            {!authReady ? (
              <div className="h-10 sm:h-9 w-16 sm:w-20 rounded-lg bg-slate-100 dark:bg-slate-800" />
            ) : user ? (
              <button
                type="button"
                onClick={() => onOpenProfile('profile')}
                className="flex h-10 sm:h-9 items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 sm:px-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 dark:hover:border-teal-500 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="প্রোফাইল খোলো"
              >
                {profile?.photoURL || user.photoURL ? (
                  <img
                    src={profile?.photoURL || user.photoURL || ''}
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
                className="inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3 sm:px-3.5 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                <span className="hidden sm:inline">গুগল লগইন</span>
                <span className="sm:hidden">লগইন</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile bottom tab bar */}
      <nav
        className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-6 pb-safe border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md md:hidden"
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
              className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold active:scale-95 transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 inset-x-2.5 h-0.5 rounded-b-full bg-teal-700 dark:bg-teal-400" />
              )}
              <Icon className="h-[20px] w-[20px]" />
              <span className="leading-none">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
