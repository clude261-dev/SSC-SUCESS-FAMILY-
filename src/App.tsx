import { useEffect, useState } from 'react';
import { GraduationCap, Loader2, ShieldAlert } from 'lucide-react';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthProvider, useAuth } from './components/AuthContext';
import { ChatView } from './components/ChatView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamHallView } from './components/ExamHallView';
import { FeedView } from './components/FeedView';
import { Header, ActiveExamTimerBadge } from './components/Header';
import { HomeView } from './components/HomeView';
import { InboxView } from './components/InboxView';
import { LoginGate } from './components/LoginGate';
import { MemberDirectoryProvider } from './components/MemberDirectoryContext';
import { OnboardingModal } from './components/OnboardingModal';
import { ProfileModal } from './components/ProfileModal';
import { ProfilePageView } from './components/ProfilePageView';
import { QuizView } from './components/QuizView';
import { SuggestionsView } from './components/SuggestionsView';
import { DEFAULT_EXAM_DATE_ISO } from './lib/constants';
import { AppTab } from './types';

function AppShell() {
  const { user, authReady, authError, clearAuthError, isRemoved, signOutUser } = useAuth();
  const [historyStack, setHistoryStack] = useState<AppTab[]>(['home']);
  const activeTab = historyStack[historyStack.length - 1] || 'home';

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileInitialTab, setProfileInitialTab] = useState<'profile' | 'settings'>('profile');
  const [viewingProfileUid, setViewingProfileUid] = useState<string | null>(null);
  const [dmPeerUid, setDmPeerUid] = useState<string | null>(null);
  const [activeExamTimer, setActiveExamTimer] = useState<ActiveExamTimerBadge | null>(null);

  // Persistent user preferences / Settings
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('ssc_theme') === 'dark');
  const [largeFont, setLargeFont] = useState(() => localStorage.getItem('ssc_large_font') === 'true');
  const [mentionSound, setMentionSound] = useState(() => localStorage.getItem('ssc_mention_sound') !== 'false');
  const [examDate, setExamDate] = useState(
    () => localStorage.getItem('ssc_exam_date') || DEFAULT_EXAM_DATE_ISO.slice(0, 10)
  );

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('ssc_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    const root = document.documentElement;
    if (largeFont) root.classList.add('font-scale-lg');
    else root.classList.remove('font-scale-lg');
    localStorage.setItem('ssc_large_font', largeFont ? 'true' : 'false');
  }, [largeFont]);

  useEffect(() => {
    localStorage.setItem('ssc_mention_sound', mentionSound ? 'true' : 'false');
  }, [mentionSound]);

  useEffect(() => {
    localStorage.setItem('ssc_exam_date', examDate);
  }, [examDate]);

  // Sync with browser / mobile hardware back button
  useEffect(() => {
    function handlePopState(event: PopStateEvent) {
      const targetTab = (event.state?.tab as AppTab | undefined) || 'home';
      setHistoryStack((prev) => {
        if (prev.length > 1 && prev[prev.length - 2] === targetTab) {
          return prev.slice(0, -1);
        }
        return [targetTab];
      });
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigateTo(nextTab: AppTab) {
    if (nextTab === activeTab) return;
    if (nextTab === 'home') {
      setHistoryStack(['home']);
      window.history.pushState({ tab: 'home' }, '', window.location.pathname);
    } else {
      setHistoryStack((prev) => [...prev.slice(-10), nextTab]);
      window.history.pushState({ tab: nextTab }, '', window.location.pathname);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleGoBack() {
    setHistoryStack((prev) => {
      if (prev.length <= 1) return ['home'];
      return prev.slice(0, -1);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openProfileOrSettings(tab: 'profile' | 'settings') {
    setProfileInitialTab(tab);
    setProfileOpen(true);
  }

  function openMemberProfile(uid: string) {
    setViewingProfileUid(uid);
    if (activeTab !== 'profile') {
      navigateTo('profile');
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function openDmWith(uid: string) {
    setDmPeerUid(uid);
    navigateTo('inbox');
  }

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-6">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-md">
          <GraduationCap className="h-8 w-8" />
        </span>
        <div className="text-center space-y-1">
          <p className="font-display text-lg font-bold">SSC Success Point Family</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            লগইন যাচাই করা হচ্ছে...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginGate
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
      />
    );
  }

  if (isRemoved) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4 sm:p-6">
        <div className="max-w-md w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            তোমার অ্যাক্সেস স্থগিত করা হয়েছে
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            অ্যাডমিন বা ওনার তোমার অ্যাকাউন্টটি এই গ্রুপ থেকে রিমুভ করেছেন। পুনরায় যুক্ত হতে ওনারের সাথে যোগাযোগ করো।
          </p>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="rounded-lg bg-slate-900 dark:bg-slate-100 px-5 py-2.5 text-sm font-semibold text-white dark:text-slate-900 cursor-pointer"
          >
            লগআউট করো
          </button>
        </div>
      </div>
    );
  }

  const canGoBack = activeTab !== 'home';

  return (
    <div className="min-h-[100dvh] flex flex-col overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      <Header
        activeTab={activeTab}
        canGoBack={canGoBack}
        onGoBack={handleGoBack}
        onSelectTab={navigateTo}
        onOpenProfile={openProfileOrSettings}
        onOpenOwnProfile={() => user && openMemberProfile(user.uid)}
        activeExamTimer={activeExamTimer}
      />

      {authError && (
        <div className="bg-rose-50 dark:bg-rose-950/70 border-b border-rose-200 dark:border-rose-900 px-3.5 sm:px-4 py-2.5 text-center text-xs sm:text-sm text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
          <span className="min-w-0 break-words">{authError}</span>
          <button
            type="button"
            onClick={clearAuthError}
            className="text-xs font-bold underline cursor-pointer shrink-0"
          >
            বন্ধ করো
          </button>
        </div>
      )}

      <main className="flex-1">
        {activeTab === 'home' && (
          <HomeView
            onSelectTab={navigateTo}
            examDate={examDate}
            onExamDateChange={setExamDate}
          />
        )}
        {activeTab === 'feed' && <FeedView onSelectProfile={openMemberProfile} />}
        {activeTab === 'chat' && (
          <ChatView mentionSound={mentionSound} onSelectProfile={openMemberProfile} />
        )}
        {activeTab === 'inbox' && (
          <InboxView
            initialPeerUid={dmPeerUid}
            onClearInitialPeer={() => setDmPeerUid(null)}
            onSelectProfile={openMemberProfile}
          />
        )}
        {activeTab === 'exam' && (
          <ExamHallView
            onOpenPracticeQuiz={() => navigateTo('quiz')}
            onSelectProfile={openMemberProfile}
            onActiveTimerChange={setActiveExamTimer}
          />
        )}
        {activeTab === 'profile' && (
          <ProfilePageView
            profileUid={viewingProfileUid}
            onSelectProfile={openMemberProfile}
            onOpenEditModal={() => openProfileOrSettings('profile')}
            onOpenSettings={() => openProfileOrSettings('settings')}
            onMessageMember={openDmWith}
          />
        )}
        {activeTab === 'suggestions' && <SuggestionsView />}
        {activeTab === 'quiz' && <QuizView />}
        {activeTab === 'admin' && <AdminPanelView />}
      </main>

      {activeTab !== 'chat' && activeTab !== 'inbox' && (
        <footer className="hidden md:block border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="mx-auto max-w-7xl px-6 lg:px-8 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
            <p className="font-semibold text-slate-700 dark:text-slate-300">
              SSC Success Point Family
            </p>
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => navigateTo('feed')}
                className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                কমিউনিটি ফিড
              </button>
              <button
                type="button"
                onClick={() => navigateTo('exam')}
                className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                এক্সাম হল
              </button>
              <button
                type="button"
                onClick={() => navigateTo('suggestions')}
                className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                সাজেশন
              </button>
              <button
                type="button"
                onClick={() => navigateTo('chat')}
                className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                গ্রুপ চ্যাট
              </button>
              <button
                type="button"
                onClick={() => navigateTo('inbox')}
                className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                ইনবক্স
              </button>
              <button
                type="button"
                onClick={() => navigateTo('quiz')}
                className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                MCQ কুইজ
              </button>
              <button
                type="button"
                onClick={() => openProfileOrSettings('settings')}
                className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
              >
                সেটিংস
              </button>
            </div>
          </div>
        </footer>
      )}

      <ProfileModal
        open={profileOpen}
        initialTab={profileInitialTab}
        onClose={() => setProfileOpen(false)}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        largeFont={largeFont}
        onToggleLargeFont={() => setLargeFont((f) => !f)}
        mentionSound={mentionSound}
        onToggleMentionSound={() => setMentionSound((s) => !s)}
        examDate={examDate}
        onExamDateChange={setExamDate}
      />

      <OnboardingModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MemberDirectoryProvider>
          <AppShell />
        </MemberDirectoryProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
