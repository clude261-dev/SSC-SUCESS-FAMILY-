import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Bot,
  Check,
  Copy,
  Hash,
  LogIn,
  Reply,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { CHAT_CHANNELS, CLASS_LABELS_BN, formatMessageTime } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  ChannelId,
  ChatMessage,
  FIELD_LIMITS,
  UserProfile,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';

interface ChatViewProps {
  mentionSound?: boolean;
}

interface MentionOption {
  id: string;
  tag: string;
  label: string;
  sublabel: string;
  photoURL?: string;
  isAi?: boolean;
  isAll?: boolean;
}

function playMentionChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.23);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

export function ChatView({ mentionSound = true }: ChatViewProps) {
  const { user, profile, authReady, isAdmin, signInWithGoogle } = useAuth();
  const [activeChannel, setActiveChannel] = useState<ChannelId>('general');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [showMembersMobile, setShowMembersMobile] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState('');
  const [chatError, setChatError] = useState('');

  // WhatsApp-style @mention autocomplete state
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState<number>(-1);
  const [mentionHighlight, setMentionHighlight] = useState(0);

  const [showScrollDown, setShowScrollDown] = useState(false);
  const [unseenCount, setUnseenCount] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialSnapshotDoneRef = useRef(false);

  const channelMeta = CHAT_CHANNELS.find((c) => c.id === activeChannel) || CHAT_CHANNELS[0];
  const myNameLower = (profile?.displayName || user?.displayName || '').trim().toLowerCase();

  // Build dynamic @mention candidates list
  const allMentionOptions = useMemo<MentionOption[]>(() => {
    const base: MentionOption[] = [
      {
        id: '__ai__',
        tag: 'AI',
        label: 'SSC AI টিউটর',
        sublabel: 'সাথে সাথে প্রশ্নের উত্তর দেয়',
        isAi: true,
      },
      {
        id: '__all__',
        tag: 'all',
        label: 'সবাইকে মেনশন করো',
        sublabel: 'গ্রুপের সব সদস্য',
        isAll: true,
      },
    ];
    for (const m of members) {
      if (m.uid === user?.uid) continue;
      base.push({
        id: m.uid,
        tag: m.displayName.replace(/\s+/g, '_'),
        label: m.displayName,
        sublabel: CLASS_LABELS_BN[m.studentClass] || m.studentClass,
        photoURL: m.photoURL,
      });
    }
    return base;
  }, [members, user?.uid]);

  const filteredMentions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim().toLowerCase();
    if (!q) return allMentionOptions.slice(0, 8);
    return allMentionOptions
      .filter(
        (opt) =>
          opt.tag.toLowerCase().includes(q) ||
          opt.label.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [mentionQuery, allMentionOptions]);

  // Load real-time messages for active channel (gated on authReady + user)
  useEffect(() => {
    if (!authReady || !user) {
      setMessages([]);
      return;
    }

    setLoadingMessages(true);
    setChatError('');
    seenIdsRef.current = new Set();
    initialSnapshotDoneRef.current = false;

    const path = `channels/${activeChannel}/messages`;
    const liveQuery = query(
      collection(db, path),
      where('channelId', '==', activeChannel),
      limit(80)
    );

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as ChatMessage);
        list.sort((a, b) => (a.createdAt?.seconds ?? Date.now() / 1000) - (b.createdAt?.seconds ?? Date.now() / 1000));

        if (initialSnapshotDoneRef.current && mentionSound) {
          for (const msg of list) {
            if (!seenIdsRef.current.has(msg.id) && msg.authorId !== user.uid) {
              const lower = msg.text.toLowerCase();
              const myTag = myNameLower.replace(/\s+/g, '_');
              if (
                lower.includes('@all') ||
                (myTag && lower.includes(`@${myTag}`)) ||
                (myNameLower && lower.includes(`@${myNameLower.split(' ')[0]}`))
              ) {
                playMentionChime();
                break;
              }
            }
          }
        }

        seenIdsRef.current = new Set(list.map((m) => m.id));
        initialSnapshotDoneRef.current = true;
        setMessages(list);
        setLoadingMessages(false);
      },
      (error) => {
        setLoadingMessages(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, [authReady, user, activeChannel, mentionSound, myNameLower]);

  // Load group members directory
  useEffect(() => {
    if (!authReady || !user) {
      setMembers([]);
      return;
    }
    let cancelled = false;
    async function loadMembers() {
      try {
        const snap = await getDocs(
          query(collection(db, 'users'), where('visibility', '==', 'group'), limit(60))
        );
        if (cancelled) return;
        const list = snap.docs.map((d) => d.data() as UserProfile);
        list.sort((a, b) => (b.points || 0) - (a.points || 0));
        setMembers(list);
      } catch (error) {
        console.error('Members list load error:', error);
      }
    }
    void loadMembers();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  useEffect(() => {
    if (isNearBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior: messages.length <= 2 ? 'auto' : 'smooth' });
      setUnseenCount(0);
    } else if (initialSnapshotDoneRef.current) {
      setUnseenCount((c) => c + 1);
    }
  }, [messages.length, aiThinking]);

  function handleMessagesScroll() {
    const el = messagesScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 120;
    isNearBottomRef.current = nearBottom;
    setShowScrollDown(!nearBottom);
    if (nearBottom) setUnseenCount(0);
  }

  function scrollToBottom(behavior: ScrollBehavior = 'smooth') {
    isNearBottomRef.current = true;
    setShowScrollDown(false);
    setUnseenCount(0);
    endRef.current?.scrollIntoView({ behavior });
  }

  function handleComposerChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    const cursor = e.target.selectionStart ?? val.length;
    setComposerText(val);

    // Detect active @mention token before cursor (WhatsApp-style)
    const beforeCursor = val.slice(0, cursor);
    const match = beforeCursor.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      const q = match[1] || '';
      setMentionQuery(q);
      setMentionStart(cursor - q.length - 1);
      setMentionHighlight(0);
    } else {
      setMentionQuery(null);
      setMentionStart(-1);
    }
  }

  function insertMention(opt: MentionOption) {
    if (mentionStart < 0) {
      const prefix = composerText.length > 0 && !composerText.endsWith(' ') ? ' ' : '';
      setComposerText(`${composerText}${prefix}@${opt.tag} `);
    } else {
      const cursor = inputRef.current?.selectionStart ?? composerText.length;
      const before = composerText.slice(0, mentionStart);
      const after = composerText.slice(cursor);
      setComposerText(`${before}@${opt.tag} ${after}`);
    }
    setMentionQuery(null);
    setMentionStart(-1);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (mentionQuery === null || filteredMentions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setMentionHighlight((prev) => (prev + 1) % filteredMentions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setMentionHighlight((prev) => (prev - 1 + filteredMentions.length) % filteredMentions.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      insertMention(filteredMentions[mentionHighlight]);
    } else if (e.key === 'Escape') {
      setMentionQuery(null);
      setMentionStart(-1);
    }
  }

  async function askAiAndPost(question: string, contextMsg?: ChatMessage) {
    if (!user) return;
    setAiThinking(true);
    setChatError('');
    try {
      const response = await fetch('/api/ai/chat-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          channelName: channelMeta.name,
          replyContext: contextMsg ? `${contextMsg.authorName}: ${contextMsg.text}` : '',
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.answer) {
        setChatError(data?.error || 'AI উত্তর দিতে পারেনি। একটু পরে আবার চেষ্টা করো।');
        return;
      }

      const aiMsgId = generateSafeId('ai');
      await setDoc(doc(db, 'channels', activeChannel, 'messages', aiMsgId), {
        id: aiMsgId,
        channelId: activeChannel,
        authorId: user.uid,
        authorName: 'SSC AI টিউটর',
        authorPhoto: '',
        authorClass: `অনুরোধকারী: ${(profile?.displayName || user.displayName || 'Student').slice(0, 22)}`,
        text: String(data.answer).slice(0, FIELD_LIMITS.MESSAGE_TEXT_MAX),
        isAiMessage: true,
        replyToId: contextMsg?.id || '',
        replyToAuthor: contextMsg?.authorName || '',
        replyToSnippet: contextMsg ? contextMsg.text.slice(0, FIELD_LIMITS.REPLY_SNIPPET_MAX) : '',
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.error('AI chat assist error:', error);
      setChatError('AI উত্তর আনতে সমস্যা হয়েছে।');
    } finally {
      setAiThinking(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!user || sending) return;
    const text = composerText.trim().slice(0, FIELD_LIMITS.MESSAGE_TEXT_MAX);
    if (!text) return;

    setSending(true);
    setChatError('');
    setMentionQuery(null);
    setMentionStart(-1);
    const currentReply = replyTo;
    setComposerText('');
    setReplyTo(null);

    const msgId = generateSafeId('msg');
    const path = `channels/${activeChannel}/messages/${msgId}`;
    try {
      await setDoc(doc(db, 'channels', activeChannel, 'messages', msgId), {
        id: msgId,
        channelId: activeChannel,
        authorId: user.uid,
        authorName: (profile?.displayName || user.displayName || 'Student').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        authorPhoto: (profile?.photoURL || user.photoURL || '').slice(0, 500),
        authorClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        text,
        isAiMessage: false,
        replyToId: currentReply?.id || '',
        replyToAuthor: currentReply?.authorName || '',
        replyToSnippet: currentReply ? currentReply.text.slice(0, FIELD_LIMITS.REPLY_SNIPPET_MAX) : '',
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Trigger AI if @AI is mentioned anywhere in the message
      if (/(?:^|\s)@ai\b/i.test(text)) {
        const cleanQ = text.replace(/@ai\b/gi, '').trim() || text;
        await askAiAndPost(cleanQ, currentReply || undefined);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(msg: ChatMessage) {
    if (!user) return;
    if (msg.authorId !== user.uid && !isAdmin) return;
    try {
      await deleteDoc(doc(db, 'channels', activeChannel, 'messages', msg.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `channels/${activeChannel}/messages/${msg.id}`);
    }
  }

  function renderTextWithMentions(text: string, isMine: boolean) {
    const parts = text.split(/(@[\w\u0980-\u09FF_.-]+)/g);
    const myTag = myNameLower.replace(/\s+/g, '_');
    const myFirst = myNameLower.split(' ')[0];

    return parts.map((part, i) => {
      if (!part.startsWith('@') || part.length < 2) {
        return <React.Fragment key={i}>{part}</React.Fragment>;
      }
      const lower = part.slice(1).toLowerCase();
      const mentionsMe =
        lower === 'all' || (myTag && lower === myTag) || (myFirst && lower === myFirst);
      const isAiTag = lower === 'ai';

      let chipClass = isMine
        ? 'font-bold underline decoration-teal-200/70 underline-offset-2 text-amber-200'
        : 'font-bold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/70 px-1 rounded';

      if (mentionsMe && !isMine) {
        chipClass =
          'font-bold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/60 px-1 rounded';
      } else if (isAiTag && !isMine) {
        chipClass =
          'font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950 px-1 rounded';
      }

      return (
        <span key={i} className={chipClass}>
          {part}
        </span>
      );
    });
  }

  if (!authReady) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 text-center text-slate-500">
        গ্রুপ চ্যাট লোড হচ্ছে...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400">
            <Users className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            SSC Success Point Family গ্রুপ চ্যাট
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            ৬টি আলাদা স্টাডি রুমে বন্ধুদের সাথে রিয়েল-টাইমে আলোচনা করো, <span className="font-mono font-semibold">@নাম</span> লিখে মেনশন দাও, আর <span className="font-mono font-semibold">@AI</span> লিখেই সরাসরি উত্তর নাও। যুক্ত হতে গুগল দিয়ে লগইন করো।
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            গুগল দিয়ে লগইন করো
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top,0px))] bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] z-20 md:static md:z-auto md:mx-auto md:max-w-7xl md:px-6 lg:px-8 md:py-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 md:rounded-xl md:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden h-full md:h-[calc(100dvh-7rem)] md:min-h-[540px]">
        {/* Left Sidebar: Channels + Desktop Members (click member to @mention) */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
          <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-bold text-slate-900 dark:text-slate-100">স্টাডি রুমসমূহ</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              @ লিখে বন্ধু বা AI-কে মেনশন করো
            </p>
          </div>

          <div className="p-2 space-y-1">
            {CHAT_CHANNELS.map((ch) => {
              const active = ch.id === activeChannel;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChannel(ch.id)}
                  className={`w-full flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                  }`}
                >
                  <Hash className={`h-4 w-4 shrink-0 mt-0.5 ${active ? 'text-teal-100' : 'text-slate-400'}`} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{ch.shortName}</p>
                    <p className={`text-[11px] truncate ${active ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'}`}>
                      {ch.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-auto border-t border-slate-200 dark:border-slate-800 p-4 max-h-56 overflow-y-auto">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
              ফ্যামিলি সদস্য ({members.length}) · ক্লিকে মেনশন
            </p>
            <div className="space-y-2">
              {members.slice(0, 15).map((m) => (
                <button
                  key={m.uid}
                  type="button"
                  onClick={() => {
                    if (m.uid === user.uid) return;
                    const tag = m.displayName.replace(/\s+/g, '_');
                    setComposerText((prev) =>
                      prev.length > 0 && !prev.endsWith(' ') ? `${prev} @${tag} ` : `${prev}@${tag} `
                    );
                    inputRef.current?.focus();
                  }}
                  className="w-full flex items-center gap-2.5 rounded-lg px-1.5 py-1 hover:bg-slate-200/60 dark:hover:bg-slate-800 text-left cursor-pointer transition-colors"
                  title={m.uid === user.uid ? 'তুমি' : `@${m.displayName} মেনশন করো`}
                >
                  {m.photoURL ? (
                    <img
                      src={m.photoURL}
                      alt={m.displayName}
                      referrerPolicy="no-referrer"
                      className="h-7 w-7 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                      {m.displayName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {m.displayName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {CLASS_LABELS_BN[m.studentClass] || m.studentClass} ·{' '}
                      <span className="font-mono-num">{m.points}</span> pts
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Main Chat Area */}
        <section className="lg:col-span-9 flex flex-col min-h-0 bg-[#EFEAE2]/55 dark:bg-slate-950 relative">
          {/* Channel Header */}
          <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
            <div className="min-w-0">
              <h1 className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {channelMeta.name}
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {channelMeta.description}
              </p>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSearchOpen((v) => !v);
                  if (searchOpen) setSearchQuery('');
                }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-teal-600 active:scale-95 transition-all cursor-pointer"
                title="মেসেজ খুঁজো"
                aria-label="মেসেজ খুঁজো"
              >
                <Search className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowMembersMobile((v) => !v)}
                className="lg:hidden inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-95 transition-all shrink-0 cursor-pointer"
                aria-label="সদস্য তালিকা"
              >
                <Users className="h-3.5 w-3.5" />
                {members.length}
              </button>
            </div>
          </div>

          {searchOpen && (
            <div className="px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center gap-2 shrink-0">
              <Search className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="এই রুমের মেসেজ খুঁজো..."
                className="flex-1 bg-transparent text-base sm:text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {/* Mobile channel switcher strip */}
          <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar snap-x scroll-touch px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
            {CHAT_CHANNELS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  setActiveChannel(ch.id);
                  isNearBottomRef.current = true;
                  setShowScrollDown(false);
                  setUnseenCount(0);
                }}
                className={`snap-start px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 active:scale-95 transition-all cursor-pointer ${
                  ch.id === activeChannel
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {ch.shortName}
              </button>
            ))}
          </div>

          {/* Optional Mobile members drawer */}
          {showMembersMobile && (
            <div className="lg:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 max-h-40 overflow-y-auto scroll-touch shrink-0">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  সদস্য তালিকা ({members.length}) · ট্যাপে মেনশন
                </span>
                <button
                  type="button"
                  onClick={() => setShowMembersMobile(false)}
                  className="p-1 text-slate-500 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {members.map((m) => (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => {
                      if (m.uid === user.uid) return;
                      const tag = m.displayName.replace(/\s+/g, '_');
                      setComposerText((prev) =>
                        prev.length > 0 && !prev.endsWith(' ') ? `${prev} @${tag} ` : `${prev}@${tag} `
                      );
                      setShowMembersMobile(false);
                      inputRef.current?.focus();
                    }}
                    className="text-xs font-medium text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-3 py-1.5 rounded-lg active:scale-95 transition-transform cursor-pointer"
                  >
                    @{m.displayName}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Messages Stream */}
          <div
            ref={messagesScrollRef}
            onScroll={handleMessagesScroll}
            className="flex-1 min-h-0 overflow-y-auto scroll-touch px-3 sm:px-4 py-3 sm:py-4 space-y-3"
          >
            {loadingMessages ? (
              <p className="text-center text-sm text-slate-500 py-10">মেসেজ লোড হচ্ছে...</p>
            ) : messages.length === 0 ? (
              <div className="mx-auto max-w-md my-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900 p-6 text-center space-y-2">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  এই রুমে প্রথম মেসেজটি তুমি দাও!
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  <span className="font-mono font-semibold">@</span> চাপলেই বন্ধুদের মেনশন লিস্ট চলে আসবে, অথবা <span className="font-mono font-semibold">@AI</span> লিখে যেকোনো প্রশ্ন করো।
                </p>
              </div>
            ) : (
              messages
                .filter((msg) => {
                  const q = searchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return `${msg.authorName} ${msg.text}`.toLowerCase().includes(q);
                })
                .map((msg) => {
                  const isMine = !msg.isAiMessage && msg.authorId === user.uid;
                  const canDelete = msg.authorId === user.uid || isAdmin;

                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isMine && (
                        <div className="shrink-0 mt-1">
                          {msg.isAiMessage ? (
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-white">
                              <Bot className="h-4 w-4" />
                            </div>
                          ) : msg.authorPhoto ? (
                            <img
                              src={msg.authorPhoto}
                              alt={msg.authorName}
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 rounded-full object-cover"
                            />
                          ) : (
                            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-300 dark:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100">
                              {msg.authorName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                        </div>
                      )}

                      <div
                        className={`group relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 shadow-xs ${
                          msg.isAiMessage
                            ? 'bg-emerald-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-slate-900 dark:text-slate-100 rounded-tl-sm'
                            : isMine
                            ? 'bg-teal-700 text-white rounded-tr-sm'
                            : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-tl-sm'
                        }`}
                      >
                        {!isMine && (
                          <p className="text-[11px] font-semibold mb-1 text-teal-800 dark:text-teal-300">
                            {msg.authorName}
                            {msg.authorClass ? (
                              <span className="font-normal text-slate-500 dark:text-slate-400">
                                {' '}
                                · {msg.authorClass}
                              </span>
                            ) : null}
                          </p>
                        )}

                        {msg.replyToSnippet && (
                          <div
                            className={`mb-2 rounded-lg px-2.5 py-1.5 text-xs ${
                              isMine
                                ? 'bg-teal-800/70 text-teal-50'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <p className="font-semibold text-[11px]">{msg.replyToAuthor || 'বার্তা'}</p>
                            <p className="truncate">{msg.replyToSnippet}</p>
                          </div>
                        )}

                        {msg.isAiMessage ? (
                          <div className="study-prose text-sm">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.text}</ReactMarkdown>
                          </div>
                        ) : (
                          <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                            {renderTextWithMentions(msg.text, isMine)}
                          </p>
                        )}

                        <div
                          className={`mt-1.5 flex items-center justify-end gap-1 text-[10px] ${
                            isMine ? 'text-teal-100' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo(msg);
                              window.setTimeout(() => inputRef.current?.focus(), 0);
                            }}
                            className="p-1.5 rounded-md opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center cursor-pointer"
                            title="রিপ্লাই"
                            aria-label="রিপ্লাই"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                          {!msg.isAiMessage && (
                            <button
                              type="button"
                              onClick={() => void askAiAndPost(msg.text, msg)}
                              disabled={aiThinking}
                              className="p-1.5 rounded-md opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center cursor-pointer"
                              title="AI দিয়ে উত্তর নাও"
                              aria-label="AI দিয়ে উত্তর নাও"
                            >
                              <Bot className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(msg.text);
                              setCopiedMsgId(msg.id);
                              window.setTimeout(() => setCopiedMsgId(''), 1500);
                            }}
                            className="p-1.5 rounded-md opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center cursor-pointer"
                            title="কপি করো"
                            aria-label="কপি করো"
                          >
                            {copiedMsgId === msg.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteMessage(msg)}
                              className="p-1.5 rounded-md opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center cursor-pointer"
                              title="মুছে ফেলো"
                              aria-label="মুছে ফেলো"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <span className="font-mono-num pl-1">{formatMessageTime(msg.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
            )}

            {aiThinking && (
              <div className="flex items-center gap-2 text-xs font-medium text-teal-800 dark:text-teal-300 bg-emerald-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 rounded-xl px-4 py-2.5 w-fit">
                <Bot className="h-4 w-4 animate-pulse" />
                SSC AI টিউটর উত্তর তৈরি করছে...
              </div>
            )}
            <div ref={endRef} />
          </div>

          {chatError && (
            <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/60 text-xs font-medium text-rose-700 dark:text-rose-300 border-t border-rose-200 dark:border-rose-900">
              {chatError}
            </div>
          )}

          {/* Reply Preview Bar */}
          {replyTo && (
            <div className="flex items-center justify-between gap-3 px-4 py-2 bg-slate-100 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700">
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-teal-700 dark:text-teal-400">
                  রিপ্লাই: {replyTo.authorName}
                </p>
                <p className="text-slate-600 dark:text-slate-300 truncate">{replyTo.text}</p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Bottom Composer Wrapper (keeps @mention popup & scroll button anchored cleanly above input) */}
          <div className="relative shrink-0">
            {/* Floating scroll-to-bottom button (WhatsApp-style) */}
            {showScrollDown && !(mentionQuery !== null && filteredMentions.length > 0) && (
              <button
                type="button"
                onClick={() => scrollToBottom('smooth')}
                className="animate-pop-in absolute right-3.5 sm:right-5 bottom-full mb-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-teal-700 px-3 py-2 text-xs font-semibold text-white shadow-lg hover:bg-teal-800 active:scale-95 transition-all cursor-pointer"
                aria-label="নিচে নতুন মেসেজে যাও"
              >
                <ArrowDown className="h-4 w-4" />
                {unseenCount > 0 ? <span className="font-mono-num">{unseenCount} নতুন</span> : null}
              </button>
            )}

            {/* WhatsApp-style Floating @Mention Autocomplete Popup */}
            {mentionQuery !== null && filteredMentions.length > 0 && (
              <div
                className="animate-pop-in absolute bottom-full mb-2 left-2.5 right-2.5 sm:left-4 sm:right-auto sm:w-80 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden max-h-56 overflow-y-auto scroll-touch"
                role="listbox"
                aria-label="মেনশন তালিকা"
              >
                <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  মেনশন করার জন্য বেছে নাও (@{mentionQuery})
                </div>
                {filteredMentions.map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={idx === mentionHighlight}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertMention(opt);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      idx === mentionHighlight
                        ? 'bg-teal-50 dark:bg-teal-950/70'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.isAi ? (
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-white shrink-0">
                        <Bot className="h-4 w-4" />
                      </span>
                    ) : opt.isAll ? (
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-600 text-white shrink-0">
                        <Users className="h-4 w-4" />
                      </span>
                    ) : opt.photoURL ? (
                      <img
                        src={opt.photoURL}
                        alt={opt.label}
                        referrerPolicy="no-referrer"
                        className="h-8 w-8 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                        {opt.label.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {opt.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        @{opt.tag} · {opt.sublabel}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Message Composer */}
            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 px-2.5 sm:px-4 py-2.5 sm:py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            >
              <button
                type="button"
                onClick={() => {
                  setComposerText((prev) => {
                    const next = prev.length > 0 && !prev.endsWith(' ') ? `${prev} @` : `${prev}@`;
                    setMentionQuery('');
                    setMentionStart(next.length - 1);
                    setMentionHighlight(0);
                    return next;
                  });
                  window.setTimeout(() => inputRef.current?.focus(), 0);
                }}
                className="inline-flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-teal-700/30 bg-teal-50 dark:bg-teal-950/60 text-base font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-100 active:scale-95 transition-all shrink-0 cursor-pointer"
                title="কাউকে বা AI-কে @মেনশন করো"
                aria-label="মেনশন করো"
              >
                @
              </button>
              <input
                ref={inputRef}
                type="text"
                enterKeyHint="send"
                maxLength={FIELD_LIMITS.MESSAGE_TEXT_MAX}
                value={composerText}
                onChange={handleComposerChange}
                onKeyDown={handleComposerKeyDown}
                placeholder="মেসেজ লেখো... (@AI বা @নাম)"
                className="flex-1 min-w-0 h-11 sm:h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
              <button
                type="submit"
                disabled={!composerText.trim() || sending}
                className="inline-flex h-11 sm:h-10 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 sm:px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 active:scale-95 transition-all shrink-0 cursor-pointer"
                aria-label="মেসেজ পাঠাও"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">পাঠাও</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}
