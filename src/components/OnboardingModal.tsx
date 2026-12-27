import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, GraduationCap, Users } from 'lucide-react';
import {
  CLASS_LABELS_BN,
  GROUP_LABELS_BN,
  STUDENT_CLASSES,
  TARGET_GROUPS,
} from '../lib/constants';
import { FIELD_LIMITS, StudentClass, TargetGroup } from '../types';
import { useAuth } from './AuthContext';

export function OnboardingModal() {
  const { user, profile, welcomeMode, dismissWelcome, updateProfileData } = useAuth();
  const [step, setStep] = useState<'welcome' | 'setup' | 'done'>('welcome');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [studentClass, setStudentClass] = useState<StudentClass>('Class 10');
  const [targetGroup, setTargetGroup] = useState<TargetGroup>('Science');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const initializedModeRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (!welcomeMode || !user) {
      initializedModeRef.current = null;
      return;
    }
    const modeKey = `${welcomeMode}:${user.uid}`;
    if (initializedModeRef.current === modeKey) return;
    initializedModeRef.current = modeKey;

    setStep('welcome');
    setDisplayName(profile?.displayName || user.displayName || '');
    setUsername(profile?.username || '');
    setStudentClass(profile?.studentClass || 'Class 10');
    setTargetGroup(profile?.targetGroup || 'Science');
    setBio(profile?.bio || '');
    setFormError('');
  }, [welcomeMode, user, profile]);

  useEffect(() => {
    if (!welcomeMode) return;
    if (welcomeMode === 'setup') {
      const timer = window.setTimeout(() => {
        setStep('setup');
      }, 2000);
      return () => window.clearTimeout(timer);
    }
    if (welcomeMode === 'returning') {
      const timer = window.setTimeout(() => {
        dismissWelcome();
      }, 2200);
      return () => window.clearTimeout(timer);
    }
  }, [welcomeMode, dismissWelcome]);

  if (!welcomeMode || !user) return null;

  async function handleFinishSetup(e: React.FormEvent) {
    e.preventDefault();
    const clean = displayName.trim();
    if (!clean || saving) return;
    setSaving(true);
    setFormError('');
    try {
      await updateProfileData({
        displayName: clean,
        username: username.trim() || undefined,
        studentClass,
        targetGroup,
        bio,
      });
      setStep('done');
      window.setTimeout(() => {
        dismissWelcome();
      }, 1150);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'অ্যাকাউন্ট সেভ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-3.5 sm:p-4 pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label="স্বাগতম ও অ্যাকাউন্ট সেটআপ"
    >
      {step === 'welcome' && (
        <div className="relative w-full max-w-md rounded-2xl bg-gradient-to-br from-teal-700 via-teal-800 to-slate-900 p-8 sm:p-10 text-center text-white shadow-2xl overflow-hidden">
          <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-teal-300/35 animate-ring-pulse" />
            <div className="animate-welcome-crest relative flex h-20 w-20 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 shadow-lg">
              {profile?.photoURL || user.photoURL ? (
                <img
                  src={profile?.photoURL || user.photoURL || ''}
                  alt={profile?.displayName || 'সদস্য'}
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 rounded-xl object-cover"
                />
              ) : (
                <GraduationCap className="h-9 w-9 text-teal-100" />
              )}
            </div>
          </div>

          <h2
            className="animate-welcome-rise font-display text-2xl sm:text-3xl font-extrabold tracking-tight mt-6"
            style={{ animationDelay: '180ms' }}
          >
            {welcomeMode === 'returning'
              ? `আবার স্বাগতম, ${(profile?.displayName || user.displayName || 'বন্ধু').split(' ')[0]}!`
              : 'স্বাগতম ফ্যামিলিতে!'}
          </h2>
          <p
            className="animate-welcome-rise text-sm text-teal-100 mt-2 leading-relaxed"
            style={{ animationDelay: '340ms' }}
          >
            SSC Success Point Family-তে তোমার প্রস্তুতি, পোস্ট, নোটস আর আড্ডার নতুন যাত্রা শুরু হচ্ছে।
          </p>

          <div
            className="animate-welcome-rise mt-7 h-1.5 w-full rounded-full bg-white/20 overflow-hidden"
            style={{ animationDelay: '460ms' }}
          >
            <div className="h-full w-full rounded-full bg-amber-300 animate-progress-fill" />
          </div>

          <button
            type="button"
            onClick={() => (welcomeMode === 'setup' ? setStep('setup') : dismissWelcome())}
            className="animate-welcome-rise mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-100 hover:text-white cursor-pointer"
            style={{ animationDelay: '580ms' }}
          >
            {welcomeMode === 'setup' ? 'সরাসরি অ্যাকাউন্ট সাজাও' : 'এখনই শুরু করো'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {step === 'setup' && (
        <div className="animate-pop-in w-full max-w-md max-h-[90dvh] overflow-y-auto scroll-touch rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl">
          <div className="bg-gradient-to-r from-teal-700 to-teal-800 px-4 sm:px-6 py-4 sm:py-5 text-white">
            <div className="flex items-center gap-3">
              {profile?.photoURL || user.photoURL ? (
                <img
                  src={profile?.photoURL || user.photoURL || ''}
                  alt={displayName || 'প্রোফাইল'}
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-full object-cover border-2 border-white/50 shrink-0"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/20 text-lg font-bold shrink-0">
                  <Users className="h-6 w-6" />
                </div>
              )}
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold leading-snug">
                  তোমার অ্যাকাউন্ট সাজিয়ে নাও
                </h2>
                <p className="text-xs text-teal-100 mt-0.5">
                  বন্ধুরা ও পোস্ট ফিডে এই নামটিই দেখা যাবে
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleFinishSetup} className="p-5 sm:p-6 space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                তোমার নাম কী?
              </label>
              <input
                type="text"
                required
                autoFocus
                maxLength={FIELD_LIMITS.DISPLAY_NAME_MAX}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="যেমন: তানভীর আহমেদ"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-base sm:text-sm font-medium text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                ইউজারনেম / হ্যান্ডেল (ঐচ্ছিক, যেমন: @tanvir_ssc)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">@</span>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.USERNAME_MAX}
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  placeholder="tanvir_ssc"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                />
              </div>
              {formError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{formError}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  শ্রেণি / ব্যাচ
                </label>
                <select
                  value={studentClass}
                  onChange={(e) => setStudentClass(e.target.value as StudentClass)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                >
                  {STUDENT_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {CLASS_LABELS_BN[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  বিভাগ
                </label>
                <select
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value as TargetGroup)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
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
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                ছোট লক্ষ্য বা পরিচিতি (ঐচ্ছিক)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.BIO_MAX}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="যেমন: SSC-তে GPA 5 লক্ষ্য"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={!displayName.trim() || saving}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 py-3 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 active:scale-[0.98] transition-all cursor-pointer"
            >
              {saving ? 'অ্যাকাউন্ট তৈরি হচ্ছে...' : 'অ্যাকাউন্ট সম্পন্ন করো'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}

      {step === 'done' && (
        <div className="animate-welcome-crest w-full max-w-xs rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center shadow-2xl space-y-3">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-teal-100 dark:bg-teal-950 text-teal-700 dark:text-teal-400">
            <Check className="h-8 w-8 stroke-[3]" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            তৈরি হয়ে গেছে, {displayName.split(' ')[0]}!
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            চলো শুরু করি SSC Success Point Family-র যাত্রা।
          </p>
        </div>
      )}
    </div>
  );
}
