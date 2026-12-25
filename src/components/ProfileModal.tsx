import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Calendar,
  Check,
  LogIn,
  LogOut,
  Moon,
  RotateCcw,
  Save,
  Settings,
  Sun,
  Type,
  User,
  X,
} from 'lucide-react';
import {
  CLASS_LABELS_BN,
  GROUP_LABELS_BN,
  STUDENT_CLASSES,
  TARGET_GROUPS,
} from '../lib/constants';
import { FIELD_LIMITS, StudentClass, TargetGroup } from '../types';
import { useAuth } from './AuthContext';

export interface ProfileModalProps {
  open: boolean;
  initialTab?: 'profile' | 'settings';
  onClose: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  largeFont: boolean;
  onToggleLargeFont: () => void;
  mentionSound: boolean;
  onToggleMentionSound: () => void;
  examDate: string;
  onExamDateChange: (val: string) => void;
}

export function ProfileModal({
  open,
  initialTab = 'profile',
  onClose,
  darkMode,
  onToggleDarkMode,
  largeFont,
  onToggleLargeFont,
  mentionSound,
  onToggleMentionSound,
  examDate,
  onExamDateChange,
}: ProfileModalProps) {
  const { user, profile, isAdmin, updateProfileData, signInWithGoogle, signOutUser } = useAuth();
  const [activeTab, setActiveTab] = useState<'profile' | 'settings'>(initialTab);
  const [displayName, setDisplayName] = useState('');
  const [studentClass, setStudentClass] = useState<StudentClass>('Class 10');
  const [targetGroup, setTargetGroup] = useState<TargetGroup>('Science');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [resetConfirm, setResetConfirm] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActiveTab(!user ? 'settings' : initialTab);
    setSavedNotice('');
    setResetConfirm(false);
    setResetDone(false);
    if (profile) {
      setDisplayName(profile.displayName || '');
      setStudentClass(profile.studentClass || 'Class 10');
      setTargetGroup(profile.targetGroup || 'Science');
      setBio(profile.bio || '');
    }
  }, [open, initialTab, user, profile]);

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !displayName.trim()) return;
    setSaving(true);
    setSavedNotice('');
    try {
      await updateProfileData({ displayName, studentClass, targetGroup, bio });
      setSavedNotice('প্রোফাইল সফলভাবে আপডেট হয়েছে।');
    } finally {
      setSaving(false);
    }
  }

  function handleResetLocalData() {
    if (!resetConfirm) {
      setResetConfirm(true);
      return;
    }
    try {
      localStorage.removeItem('ssc_weekly_routine_v1');
      localStorage.removeItem('ssc_guest_tasks');
      localStorage.removeItem('ssc_exam_date');
    } catch {
      // ignore storage errors
    }
    setResetConfirm(false);
    setResetDone(true);
    window.setTimeout(() => setResetDone(false), 3000);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="প্রোফাইল ও সেটিংস"
    >
      <div className="animate-pop-in w-full max-w-lg max-h-[88dvh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xl pb-safe">
        <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 sm:py-4 shrink-0">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {user && (
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                  activeTab === 'profile'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <User className="h-3.5 w-3.5" />
                প্রোফাইল
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                activeTab === 'settings'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              সেটিংস
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="বন্ধ করো"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto scroll-touch">
          {activeTab === 'profile' && user ? (
            <form onSubmit={handleSave} className="p-4 sm:p-6 space-y-4 sm:space-y-5">
              <div className="flex items-center gap-4">
                {profile?.photoURL || user.photoURL ? (
                  <img
                    src={profile?.photoURL || user.photoURL || ''}
                    alt={profile?.displayName || 'প্রোফাইল ছবি'}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-teal-700 text-xl font-bold text-white">
                    {(profile?.displayName || 'S').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                    {profile?.displayName || user.displayName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {profile?.role === 'owner'
                      ? 'ওয়েবসাইট ওনার (Owner)'
                      : isAdmin
                      ? 'গ্রুপ অ্যাডমিন'
                      : 'ফ্যামিলি মেম্বার'}{' '}
                    · <span className="font-mono-num">{profile?.points ?? 0}</span> পয়েন্ট ·{' '}
                    <span className="font-mono-num">{profile?.quizzesCompleted ?? 0}</span>টি কুইজ
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                  তোমার নাম
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                    শ্রেণি / ব্যাচ
                  </label>
                  <select
                    value={studentClass}
                    onChange={(e) => setStudentClass(e.target.value as StudentClass)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  >
                    {STUDENT_CLASSES.map((c) => (
                      <option key={c} value={c}>
                        {CLASS_LABELS_BN[c]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                    বিভাগ
                  </label>
                  <select
                    value={targetGroup}
                    onChange={(e) => setTargetGroup(e.target.value as TargetGroup)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  >
                    {TARGET_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {GROUP_LABELS_BN[g]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                  ছোট পরিচিতি বা লক্ষ্য (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.BIO_MAX}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="যেমন: SSC 2027-এ GPA 5 অর্জন করতে চাই..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>

              {savedNotice && (
                <p className="text-sm font-medium text-teal-700 dark:text-teal-400 inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4" />
                  {savedNotice}
                </p>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={async () => {
                    await signOutUser();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  লগআউট
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    বন্ধ করো
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                    {saving ? 'সেভ হচ্ছে...' : 'সেভ করো'}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="p-4 sm:p-6 space-y-3.5 sm:space-y-4">
              {/* Theme Mode */}
              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    থিম মোড ({darkMode ? 'ডার্ক' : 'লাইট'})
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    রাতে পড়তে ডার্ক মোড চোখের জন্য আরামদায়ক
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 shrink-0 cursor-pointer"
                >
                  {darkMode ? <Sun className="h-3.5 w-3.5 text-amber-500" /> : <Moon className="h-3.5 w-3.5" />}
                  {darkMode ? 'লাইট করো' : 'ডার্ক করো'}
                </button>
              </div>

              {/* Reading Font Size */}
              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Type className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                    পড়ার লেখার আকার
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    নোটস ও সাজেশন পড়তে বড় অক্ষর ব্যবহার করো
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => largeFont && onToggleLargeFont()}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      !largeFont
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    স্বাভাবিক
                  </button>
                  <button
                    type="button"
                    onClick={() => !largeFont && onToggleLargeFont()}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                      largeFont
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    বড়
                  </button>
                </div>
              </div>

              {/* @Mention Sound */}
              <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    {mentionSound ? (
                      <Bell className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                    ) : (
                      <BellOff className="h-4 w-4 text-slate-400" />
                    )}
                    চ্যাট @Mention সাউন্ড
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    কেউ তোমাকে @মেনশন করলে হালকা শব্দ হবে
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleMentionSound}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                    mentionSound
                      ? 'bg-teal-700 text-white hover:bg-teal-800'
                      : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {mentionSound ? 'চালু আছে' : 'বন্ধ আছে'}
                </button>
              </div>

              {/* Exam Countdown Date */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Calendar className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                    SSC পরীক্ষার তারিখ
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    হোম পেজের কাউন্টডাউন ঘড়ি এই অনুযায়ী চলবে
                  </p>
                </div>
                <input
                  type="date"
                  value={examDate}
                  onChange={(e) => onExamDateChange(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono-num text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                />
              </div>

              {/* Reset Local Preferences */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    ডিভাইসের অস্থায়ী ডেটা রিসেট
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    শুধু রুটিন ও গেস্ট টাস্ক ক্লিয়ার হবে (অ্যাকাউন্ট সুরক্ষিত)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetLocalData}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold shrink-0 cursor-pointer ${
                    resetDone
                      ? 'bg-emerald-700 text-white'
                      : resetConfirm
                      ? 'bg-rose-600 text-white'
                      : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {resetDone ? <Check className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}
                  {resetDone ? 'রিসেট সম্পন্ন' : resetConfirm ? 'নিশ্চিত করো?' : 'রিসেট'}
                </button>
              </div>

              {!user && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await signInWithGoogle();
                      onClose();
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
                  >
                    <LogIn className="h-4 w-4" />
                    প্রোফাইল সেভ করতে গুগল দিয়ে লগইন করো
                  </button>
                </div>
              )}

              <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-slate-900 dark:bg-slate-100 px-5 py-2 text-sm font-semibold text-white dark:text-slate-900 cursor-pointer"
                >
                  ঠিক আছে
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
