import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  Copy,
  Eye,
  Hash,
  LogIn,
  MessageSquare,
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
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  CHAT_CHANNELS,
  CLASS_LABELS_BN,
  formatDayLabelBn,
  formatMessageTime,
  getTsMillis,
} from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { isSafePhotoUrl } from '../lib/imageCompress';
import {
  ChannelId,
  ChannelReadState,
  ChannelTypingState,
  ChatMessage,
  FIELD_LIMITS,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { useMemberDirectory } from './MemberDirectoryContext';

const PHOTO_RULE_REGEX =
  /^(https?:\/\/[^\s]+|\/api\/uploads\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+|data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+)$/;

function safePhotoForWrite(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > FIELD_LIMITS.PHOTO_DATA_URL_MAX) return '';
  if (!isSafePhotoUrl(trimmed)) return '';
  if (!PHOTO_RULE_REGEX.test(trimmed)) return '';
  return trimmed;
}

const TYPING_FRESH_MS = 7000;
const TYPING_THROTTLE_MS = 2500;
const TYPING_IDLE_CLEAR_MS = 4000;
const GROUP_WINDOW_MS = 5 * 60 * 1000;

interface ChatViewProps {
  mentionSound?: boolean;
  onSelectProfile?: (uid: string) => void;
}

interface MentionOption {
  id: string;
  tag: string;
  label: string;
  sublabel: string;
  photoURL?: string;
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

export function ChatView({ mentionSound = true, onSelectProfile }: ChatViewProps) {
  const { user, profile, authReady, isAdmin, signInWithGoogle } = useAuth();
  const { members, resolveMember } = useMemberDirectory();
  const [activeChannel, setActiveChannel] = useState<ChannelId>('general');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [showMembersMobile, setShowMembersMobile] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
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

  // Live seen-by receipts & typing indicators
  const [readStates, setReadStates] = useState<ChannelReadState[]>([]);
  const [typingUsers, setTypingUsers] = useState<ChannelTypingState[]>([]);
  const [seenModalMsgId, setSeenModalMsgId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialSnapshotDoneRef = useRef(false);
  const lastTypingSentRef = useRef<{ channel: string; at: number }>({ channel: '', at: 0 });
  const typingIdleTimerRef = useRef<number | null>(null);
  const lastMarkedReadRef = useRef<{ channel: string; msgId: string }>({ channel: '', msgId: '' });
  const readDebounceTimerRef = useRef<number | null>(null);
  const prevChannelRef = useRef<ChannelId>(activeChannel);

  const channelMeta = CHAT_CHANNELS.find((c) => c.id === activeChannel) || CHAT_CHANNELS[0];
  const myNameLower = (profile?.displayName || user?.displayName || '').trim().toLowerCase();

  // Build dynamic @mention candidates list containing EVERY active member
  const allMentionOptions = useMemo<MentionOption[]>(() => {
    const base: MentionOption[] = [
      {
        id: '__all__',
        tag: 'all',
        label: `সবাইকে মেনশন করো (${members.length})`,
        sublabel: 'গ্রুপের সব সদস্য',
        isAll: true,
      },
    ];
    for (const m of members) {
      if (m.uid === user?.uid) continue;
      const safeName = (m.displayName || 'সদস্য').trim();
      const tag = (m.username || safeName.replace(/\s+/g, '_')).trim();
      base.push({
        id: m.uid,
        tag,
        label: safeName,
        sublabel: `${m.username ? `@${m.username} · ` : ''}${CLASS_LABELS_BN[m.studentClass] || m.studentClass}`,
        photoURL: m.photoURL,
      });
    }
    return base;
  }, [members, user?.uid]);

  const filteredMentions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim().toLowerCase().replace(/^@/, '');
    if (!q) return allMentionOptions;
    return allMentionOptions.filter(
      (opt) =>
        opt.tag.toLowerCase().includes(q) ||
        opt.label.toLowerCase().includes(q) ||
        opt.sublabel.toLowerCase().includes(q)
    );
  }, [mentionQuery, allMentionOptions]);

  const visibleMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase().replace(/^@/, '');
    if (!q) return members;
    return members.filter(
      (m) =>
        (m.displayName || '').toLowerCase().includes(q) ||
        (m.username || '').toLowerCase().includes(q) ||
        (CLASS_LABELS_BN[m.studentClass] || m.studentClass || '').toLowerCase().includes(q)
    );
  }, [members, memberSearch]);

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
        list.sort((a, b) => {
          const am = getTsMillis(a.createdAt);
          const bm = getTsMillis(b.createdAt);
          if (am && bm && am !== bm) return am - bm;
          if (!am && bm) return 1;
          if (am && !bm) return -1;
          return a.id.localeCompare(b.id);
        });

        if (initialSnapshotDoneRef.current && mentionSound) {
          for (const msg of list) {
            if (!seenIdsRef.current.has(msg.id) && msg.authorId !== user.uid) {
              const lower = msg.text.toLowerCase();
              const myTag = myNameLower.replace(/\s+/g, '_');
              const myUsername = (profile?.username || '').toLowerCase();
              if (
                lower.includes('@all') ||
                (myUsername && lower.includes(`@${myUsername}`)) ||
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
  }, [authReady, user, activeChannel, mentionSound, myNameLower, profile?.username]);

  // Lightweight 2s local clock so stale typing states vanish automatically
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, []);

  // Live seen-by receipts listener for active channel
  useEffect(() => {
    if (!authReady || !user) {
      setReadStates([]);
      return;
    }
    const q = query(collection(db, 'channels', activeChannel, 'readState'), limit(150));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setReadStates(snap.docs.map((d) => d.data() as ChannelReadState));
      },
      (err) => {
        console.warn('Channel readState listener warning:', err);
      }
    );
    return unsub;
  }, [authReady, user, activeChannel]);

  // Live typing indicator listener for active channel
  useEffect(() => {
    if (!authReady || !user) {
      setTypingUsers([]);
      return;
    }
    const q = query(collection(db, 'channels', activeChannel, 'typing'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setTypingUsers(snap.docs.map((d) => d.data() as ChannelTypingState));
      },
      (err) => {
        console.warn('Channel typing listener warning:', err);
      }
    );
    return unsub;
  }, [authReady, user, activeChannel]);

  // Clear typing doc on channel switch or unmount
  useEffect(() => {
    const prevCh = prevChannelRef.current;
    if (prevCh !== activeChannel) {
      if (typingIdleTimerRef.current) {
        window.clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }
      if (user) {
        void deleteDoc(doc(db, 'channels', prevCh, 'typing', user.uid)).catch(() => {});
      }
      lastTypingSentRef.current = { channel: activeChannel, at: 0 };
      setSeenModalMsgId(null);
      prevChannelRef.current = activeChannel;
    }
  }, [activeChannel, user]);

  useEffect(() => {
    return () => {
      if (typingIdleTimerRef.current) window.clearTimeout(typingIdleTimerRef.current);
      if (readDebounceTimerRef.current) window.clearTimeout(readDebounceTimerRef.current);
      if (user) {
        void deleteDoc(doc(db, 'channels', prevChannelRef.current, 'typing', user.uid)).catch(() => {});
      }
    };
  }, [user]);

  // Mark latest message in this channel as seen (debounced 800ms)
  useEffect(() => {
    if (!authReady || !user || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (!latest?.id) return;
    if (
      lastMarkedReadRef.current.channel === activeChannel &&
      lastMarkedReadRef.current.msgId === latest.id
    ) {
      return;
    }
    if (readDebounceTimerRef.current) {
      window.clearTimeout(readDebounceTimerRef.current);
    }
    const targetChannel = activeChannel;
    const targetMsgId = latest.id;
    readDebounceTimerRef.current = window.setTimeout(() => {
      lastMarkedReadRef.current = { channel: targetChannel, msgId: targetMsgId };
      const myName = (profile?.displayName || user.displayName || 'সদস্য').trim().slice(0, 80) || 'সদস্য';
      const myPhoto = safePhotoForWrite(profile?.photoURL || user.photoURL);
      void setDoc(doc(db, 'channels', targetChannel, 'readState', user.uid), {
        userId: user.uid,
        displayName: myName,
        photoURL: myPhoto,
        lastReadMsgId: targetMsgId,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        lastMarkedReadRef.current = { channel: '', msgId: '' };
      });
    }, 800);
  }, [authReady, user, activeChannel, messages, profile?.displayName, profile?.photoURL]);

  // Group seen-by readers by message ID (excluding current user)
  const readersByMsgId = useMemo(() => {
    const map = new Map<string, ChannelReadState[]>();
    const presentIds = new Set(messages.map((m) => m.id));
    for (const rs of readStates) {
      if (!rs.userId || rs.userId === user?.uid) continue;
      if (!rs.lastReadMsgId || !presentIds.has(rs.lastReadMsgId)) continue;
      const arr = map.get(rs.lastReadMsgId) || [];
      arr.push(rs);
      map.set(rs.lastReadMsgId, arr);
    }
    return map;
  }, [readStates, messages, user?.uid]);

  // Filter active typers within the last 7 seconds (excluding self)
  const activeTypers = useMemo(() => {
    return typingUsers.filter((t) => {
      if (!t.userId || t.userId === user?.uid) return false;
      const ms = getTsMillis(t.updatedAt);
      if (!ms) return false;
      return nowTick - ms >= -5000 && nowTick - ms < TYPING_FRESH_MS;
    });
  }, [typingUsers, user?.uid, nowTick]);

  const seenModalReaders = seenModalMsgId ? readersByMsgId.get(seenModalMsgId) || [] : [];

  useEffect(() => {
    if (isNearBottomRef.current) {
      endRef.current?.scrollIntoView({ behavior: messages.length <= 2 ? 'auto' : 'smooth' });
      setUnseenCount(0);
    } else if (initialSnapshotDoneRef.current) {
      setUnseenCount((c) => c + 1);
    }
  }, [messages.length, activeTypers.length]);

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

  function updateTypingHeartbeat(val: string) {
    if (!user) return;
    if (!val.trim()) {
      if (typingIdleTimerRef.current) {
        window.clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }
      if (lastTypingSentRef.current.at > 0) {
        lastTypingSentRef.current = { channel: activeChannel, at: 0 };
        void deleteDoc(doc(db, 'channels', activeChannel, 'typing', user.uid)).catch(() => {});
      }
      return;
    }

    const now = Date.now();
    if (
      lastTypingSentRef.current.channel !== activeChannel ||
      now - lastTypingSentRef.current.at >= TYPING_THROTTLE_MS
    ) {
      lastTypingSentRef.current = { channel: activeChannel, at: now };
      const myName = (profile?.displayName || user.displayName || 'সদস্য').trim().slice(0, 80) || 'সদস্য';
      const myPhoto = safePhotoForWrite(profile?.photoURL || user.photoURL);
      void setDoc(doc(db, 'channels', activeChannel, 'typing', user.uid), {
        userId: user.uid,
        displayName: myName,
        photoURL: myPhoto,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    if (typingIdleTimerRef.current) {
      window.clearTimeout(typingIdleTimerRef.current);
    }
    const targetChannel = activeChannel;
    typingIdleTimerRef.current = window.setTimeout(() => {
      lastTypingSentRef.current = { channel: targetChannel, at: 0 };
      void deleteDoc(doc(db, 'channels', targetChannel, 'typing', user.uid)).catch(() => {});
    }, TYPING_IDLE_CLEAR_MS);
  }

  function handleComposerChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    const cursor = e.target.selectionStart ?? val.length;
    setComposerText(val);
    updateTypingHeartbeat(val);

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

    if (typingIdleTimerRef.current) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    lastTypingSentRef.current = { channel: activeChannel, at: 0 };
    void deleteDoc(doc(db, 'channels', activeChannel, 'typing', user.uid)).catch(() => {});

    const msgId = generateSafeId('msg');
    const safeName = (profile?.displayName || user.displayName || 'Student').trim().slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX) || 'Student';
    const safePhoto = safePhotoForWrite(profile?.photoURL || user.photoURL);
    try {
      await setDoc(doc(db, 'channels', activeChannel, 'messages', msgId), {
        id: msgId,
        channelId: activeChannel,
        authorId: user.uid,
        authorName: safeName,
        authorPhoto: safePhoto,
        authorClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        text,
        isAiMessage: false,
        replyToId: currentReply?.id || '',
        replyToAuthor: (currentReply?.authorName || '').slice(0, 80),
        replyToSnippet: currentReply ? currentReply.text.slice(0, FIELD_LIMITS.REPLY_SNIPPET_MAX) : '',
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.error('Group chat send error:', error);
      setChatError('মেসেজ পাঠানো যায়নি। ইন্টারনেট চেক করে আবার চেষ্টা করো।');
      setComposerText(text);
      if (currentReply) setReplyTo(currentReply);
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
    const myUsername = (profile?.username || '').toLowerCase();

    return parts.map((part, i) => {
      if (!part.startsWith('@') || part.length < 2) {
        return <React.Fragment key={i}>{part}</React.Fragment>;
      }
      const lower = part.slice(1).toLowerCase();
      const mentionsMe =
        lower === 'all' ||
        (myUsername && lower === myUsername) ||
        (myTag && lower === myTag) ||
        (myFirst && lower === myFirst);

      let chipClass = isMine
        ? 'font-bold underline decoration-teal-200/70 underline-offset-2 text-amber-200'
        : 'font-bold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/70 px-1 rounded';

      if (mentionsMe && !isMine) {
        chipClass =
          'font-bold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/60 px-1 rounded';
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
            ৬টি আলাদা স্টাডি রুমে বন্ধুদের সাথে রিয়েল-টাইমে আলোচনা করো এবং <span className="font-mono font-semibold">@নাম</span> লিখে মেনশন দাও। যুক্ত হতে গুগল দিয়ে লগইন করো।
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
    <div className="fixed inset-x-0 top-[calc(6.25rem+env(safe-area-inset-top,0px))] bottom-0 z-20 md:static md:z-auto md:mx-auto md:max-w-7xl md:px-6 lg:px-8 md:py-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 md:rounded-xl md:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden h-full md:h-[calc(100dvh-7rem)] md:min-h-[540px]">
        {/* Left Sidebar: Channels + Desktop Members (click member to @mention) */}
        <aside className="hidden lg:flex lg:col-span-3 flex-col border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
          <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-bold text-slate-900 dark:text-slate-100">স্টাডি রুমসমূহ</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              @ লিখে বন্ধুদের মেনশন করো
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

          <div className="flex-1 min-h-0 flex flex-col border-t border-slate-200 dark:border-slate-800 p-3.5">
            <div className="shrink-0 space-y-2 mb-2.5">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                ফ্যামিলি সদস্য ({members.length}) · ক্লিকে মেনশন
              </p>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="নাম বা @ইউজারনেম খুঁজো..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto scroll-touch space-y-1.5 pr-0.5">
              {visibleMembers.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">কোনো সদস্য পাওয়া যায়নি</p>
              ) : (
                visibleMembers.map((m) => (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => {
                      if (m.uid === user.uid) {
                        onSelectProfile?.(m.uid);
                        return;
                      }
                      const tag = (m.username || m.displayName.replace(/\s+/g, '_')).trim();
                      setComposerText((prev) =>
                        prev.length > 0 && !prev.endsWith(' ') ? `${prev} @${tag} ` : `${prev}@${tag} `
                      );
                      inputRef.current?.focus();
                    }}
                    className="w-full flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-slate-200/60 dark:hover:bg-slate-800 text-left cursor-pointer transition-colors"
                    title={m.uid === user.uid ? 'আমার প্রোফাইল' : `@${m.displayName} মেনশন করো`}
                  >
                    {m.photoURL && isSafePhotoUrl(m.photoURL) ? (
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
                        {m.uid === user.uid ? <span className="text-[10px] font-normal text-teal-700 dark:text-teal-400"> (তুমি)</span> : null}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {m.username ? `@${m.username} · ` : ''}
                        {CLASS_LABELS_BN[m.studentClass] || m.studentClass}
                      </p>
                    </div>
                  </button>
                ))
              )}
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

          {/* Optional Mobile members drawer (shows ALL active members with search) */}
          {showMembersMobile && (
            <div className="lg:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 max-h-60 flex flex-col gap-2 shrink-0">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  সব সদস্য ({members.length}) · ট্যাপে মেনশন
                </span>
                <button
                  type="button"
                  onClick={() => setShowMembersMobile(false)}
                  className="p-1 text-slate-500 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="নাম বা @ইউজারনেম খুঁজো..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-base sm:text-xs focus:border-teal-600 focus:outline-none shrink-0"
              />
              <div className="flex flex-wrap gap-2 overflow-y-auto scroll-touch pb-1">
                {visibleMembers.map((m) => (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => {
                      if (m.uid === user.uid) {
                        setShowMembersMobile(false);
                        onSelectProfile?.(m.uid);
                        return;
                      }
                      const tag = (m.username || m.displayName.replace(/\s+/g, '_')).trim();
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
            className="flex-1 min-h-0 overflow-y-auto scroll-touch px-3 sm:px-4 py-3 sm:py-4"
          >
            {loadingMessages ? (
              <p className="text-center text-sm text-slate-500 py-10">মেসেজ লোড হচ্ছে...</p>
            ) : messages.length === 0 ? (
              <div className="mx-auto max-w-md my-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900 p-6 text-center space-y-2">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  এই রুমে প্রথম মেসেজটি তুমি দাও!
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  <span className="font-mono font-semibold">@</span> চাপলেই বন্ধুদের মেনশন লিস্ট চলে আসবে—যেকোনো বন্ধুকে বা <span className="font-mono font-semibold">@all</span> দিয়ে সবাইকে ট্যাগ করো।
                </p>
              </div>
            ) : (
              <div className="flex flex-col">
                {messages
                  .filter((msg) => {
                    const q = searchQuery.trim().toLowerCase();
                    if (!q) return true;
                    return `${msg.authorName} ${msg.text}`.toLowerCase().includes(q);
                  })
                  .map((msg, idx, filteredList) => {
                    const isMine = !msg.isAiMessage && msg.authorId === user.uid;
                    const canDelete = msg.authorId === user.uid || isAdmin;
                    const sender = resolveMember(msg.authorId, msg.authorName, msg.authorPhoto);
                    const prev = idx > 0 ? filteredList[idx - 1] : null;
                    const next = idx < filteredList.length - 1 ? filteredList[idx + 1] : null;

                    const msgMs = getTsMillis(msg.createdAt);
                    const prevMs = prev ? getTsMillis(prev.createdAt) : 0;
                    const nextMs = next ? getTsMillis(next.createdAt) : 0;
                    const dayLabel = formatDayLabelBn(msg.createdAt);
                    const prevDayLabel = prev ? formatDayLabelBn(prev.createdAt) : '';
                    const nextDayLabel = next ? formatDayLabelBn(next.createdAt) : '';
                    const showDayDivider = Boolean(dayLabel && dayLabel !== prevDayLabel);

                    const samePrev =
                      !showDayDivider &&
                      prev &&
                      prev.authorId === msg.authorId &&
                      prev.isAiMessage === msg.isAiMessage &&
                      msgMs > 0 &&
                      prevMs > 0 &&
                      Math.abs(msgMs - prevMs) < GROUP_WINDOW_MS;
                    const sameNext =
                      next &&
                      next.authorId === msg.authorId &&
                      next.isAiMessage === msg.isAiMessage &&
                      nextDayLabel === dayLabel &&
                      msgMs > 0 &&
                      nextMs > 0 &&
                      Math.abs(nextMs - msgMs) < GROUP_WINDOW_MS;

                    const bubbleRadius = msg.isAiMessage
                      ? 'rounded-2xl rounded-tl-sm'
                      : isMine
                      ? `${samePrev ? 'rounded-tr-md' : 'rounded-tr-2xl'} ${
                          sameNext ? 'rounded-br-md' : 'rounded-br-2xl'
                        } rounded-l-2xl`
                      : `${samePrev ? 'rounded-tl-md' : 'rounded-tl-2xl'} ${
                          sameNext ? 'rounded-bl-md' : 'rounded-bl-2xl'
                        } rounded-r-2xl`;

                    const readers = readersByMsgId.get(msg.id) || [];

                    return (
                      <React.Fragment key={msg.id}>
                        {showDayDivider && (
                          <div className="flex justify-center my-3">
                            <span className="rounded-full bg-white/90 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 px-3 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 shadow-2xs">
                              {dayLabel}
                            </span>
                          </div>
                        )}

                        <div
                          className={`animate-msg-in flex gap-2 ${isMine ? 'justify-end' : 'justify-start'} ${
                            samePrev ? 'mt-0.5' : 'mt-3'
                          }`}
                        >
                          {!isMine && (
                            <div className="w-8 shrink-0 mt-0.5">
                              {!samePrev && (
                                msg.isAiMessage ? (
                                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-white">
                                    <MessageSquare className="h-4 w-4" />
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onSelectProfile?.(msg.authorId)}
                                    className="cursor-pointer block"
                                    aria-label={`${sender.displayName}-এর প্রোফাইল`}
                                  >
                                    {sender.photoURL && isSafePhotoUrl(sender.photoURL) ? (
                                      <img
                                        src={sender.photoURL}
                                        alt={sender.displayName}
                                        referrerPolicy="no-referrer"
                                        className="h-8 w-8 rounded-full object-cover ring-1 ring-white dark:ring-slate-800"
                                      />
                                    ) : (
                                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-300 dark:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100">
                                        {sender.displayName.slice(0, 1).toUpperCase()}
                                      </div>
                                    )}
                                  </button>
                                )
                              )}
                            </div>
                          )}

                          <div
                            className={`group relative max-w-[82%] sm:max-w-[70%] px-3.5 py-2 shadow-xs ${bubbleRadius} ${
                              msg.isAiMessage
                                ? 'bg-emerald-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-slate-900 dark:text-slate-100'
                                : isMine
                                ? 'bg-teal-700 text-white'
                                : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {!isMine && !samePrev && (
                              <button
                                type="button"
                                onClick={() => !msg.isAiMessage && onSelectProfile?.(msg.authorId)}
                                className="text-[11px] font-semibold mb-1 text-teal-800 dark:text-teal-300 hover:underline cursor-pointer text-left block"
                              >
                                {msg.isAiMessage ? msg.authorName : sender.displayName}
                                {!msg.isAiMessage && sender.username ? (
                                  <span className="ml-1 font-normal text-slate-400">
                                    @{sender.username}
                                  </span>
                                ) : null}
                                {msg.authorClass ? (
                                  <span className="font-normal text-slate-500 dark:text-slate-400">
                                    {' '}
                                    · {msg.authorClass}
                                  </span>
                                ) : null}
                              </button>
                            )}

                            {msg.replyToSnippet && (
                              <div
                                className={`mb-1.5 rounded-lg px-2.5 py-1.5 text-xs border-l-2 ${
                                  isMine
                                    ? 'bg-teal-800/70 border-teal-200 text-teal-50'
                                    : 'bg-slate-100 dark:bg-slate-800 border-teal-600 text-slate-600 dark:text-slate-300'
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
                              className={`mt-1 flex items-center justify-end gap-0.5 text-[10px] ${
                                isMine ? 'text-teal-100' : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyTo(msg);
                                  window.setTimeout(() => inputRef.current?.focus(), 0);
                                }}
                                className="p-1.5 sm:p-1 rounded-md opacity-75 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center cursor-pointer"
                                title="রিপ্লাই"
                                aria-label="রিপ্লাই"
                              >
                                <Reply className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(msg.text);
                                  setCopiedMsgId(msg.id);
                                  window.setTimeout(() => setCopiedMsgId(''), 1500);
                                }}
                                className="p-1.5 sm:p-1 rounded-md opacity-75 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center cursor-pointer"
                                title="কপি করো"
                                aria-label="কপি করো"
                              >
                                {copiedMsgId === msg.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteMessage(msg)}
                                  className="p-1.5 sm:p-1 rounded-md opacity-75 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/10 inline-flex items-center cursor-pointer"
                                  title="মুছে ফেলো"
                                  aria-label="মুছে ফেলো"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                              <span className="font-mono-num pl-1">{formatMessageTime(msg.createdAt)}</span>
                            </div>
                          </div>
                        </div>

                        {/* Messenger / TikTok Style Overlapping Seen-By Profile Avatars */}
                        {readers.length > 0 && (
                          <div className="flex items-center justify-end mt-1 mb-0.5 pr-0.5">
                            <button
                              type="button"
                              onClick={() => setSeenModalMsgId(msg.id)}
                              className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                              title="যারা দেখেছেন তালিকা দেখো"
                              aria-label={`${readers.length} জন দেখেছেন`}
                            >
                              <div className="flex -space-x-1.5">
                                {readers.slice(0, 5).map((r) => {
                                  const member = resolveMember(r.userId, r.displayName, r.photoURL);
                                  return member.photoURL && isSafePhotoUrl(member.photoURL) ? (
                                    <img
                                      key={r.userId}
                                      src={member.photoURL}
                                      alt={member.displayName}
                                      referrerPolicy="no-referrer"
                                      className="h-4.5 w-4.5 rounded-full object-cover ring-1 ring-white dark:ring-slate-900"
                                    />
                                  ) : (
                                    <span
                                      key={r.userId}
                                      className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-teal-700 text-[9px] font-bold text-white ring-1 ring-white dark:ring-slate-900"
                                    >
                                      {member.displayName.slice(0, 1).toUpperCase()}
                                    </span>
                                  );
                                })}
                              </div>
                              {readers.length > 5 && (
                                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                  +{readers.length - 5}
                                </span>
                              )}
                            </button>
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Live Group Typing Indicator (`...` bouncing dots + avatars) */}
          {activeTypers.length > 0 && (
            <div className="animate-msg-in flex items-center gap-2 px-3.5 sm:px-4 py-1.5 bg-white/85 dark:bg-slate-900/90 border-t border-slate-200/70 dark:border-slate-800 shrink-0">
              <div className="flex -space-x-1.5 shrink-0">
                {activeTypers.slice(0, 3).map((t) => {
                  const member = resolveMember(t.userId, t.displayName, t.photoURL);
                  return member.photoURL && isSafePhotoUrl(member.photoURL) ? (
                    <img
                      key={t.userId}
                      src={member.photoURL}
                      alt={member.displayName}
                      referrerPolicy="no-referrer"
                      className="h-5 w-5 rounded-full object-cover ring-1 ring-white dark:ring-slate-900"
                    />
                  ) : (
                    <span
                      key={t.userId}
                      className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-700 text-[9px] font-bold text-white ring-1 ring-white dark:ring-slate-900"
                    >
                      {member.displayName.slice(0, 1).toUpperCase()}
                    </span>
                  );
                })}
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1">
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-teal-600 dark:bg-teal-400" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-teal-600 dark:bg-teal-400" />
              </span>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate">
                {activeTypers.length === 1
                  ? `${resolveMember(activeTypers[0].userId, activeTypers[0].displayName).displayName} লিখছেন...`
                  : `${resolveMember(activeTypers[0].userId, activeTypers[0].displayName).displayName} ও আরও ${activeTypers.length - 1} জন লিখছেন...`}
              </span>
            </div>
          )}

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

            {/* WhatsApp-style Floating @Mention Autocomplete Popup (shows ALL matching members) */}
            {mentionQuery !== null && filteredMentions.length > 0 && (
              <div
                className="animate-pop-in absolute bottom-full mb-2 left-2.5 right-2.5 sm:left-4 sm:right-auto sm:w-80 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden max-h-64 overflow-y-auto scroll-touch"
                role="listbox"
                aria-label="মেনশন তালিকা"
              >
                <div className="sticky top-0 z-10 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                  <span>মেনশন করো (@{mentionQuery})</span>
                  <span className="font-mono-num text-[10px] text-slate-400">{filteredMentions.length}টি অপশন</span>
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
                    {opt.isAll ? (
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-600 text-white shrink-0">
                        <Users className="h-4 w-4" />
                      </span>
                    ) : opt.photoURL && isSafePhotoUrl(opt.photoURL) ? (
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
              className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-4 py-2 sm:py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pb-safe"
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
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-teal-700/30 bg-teal-50 dark:bg-teal-950/60 text-base font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-100 active:scale-95 transition-all shrink-0 cursor-pointer"
                title="বন্ধুদের @মেনশন করো"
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
                placeholder="মেসেজ লেখো... (@নাম বা @all)"
                className="flex-1 min-w-0 h-10 rounded-full border border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 px-3.5 sm:px-4 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/20 transition-colors"
              />
              <button
                type="submit"
                disabled={!composerText.trim() || sending}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-teal-700 px-3 sm:px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 active:scale-95 transition-all shrink-0 cursor-pointer"
                aria-label="মেসেজ পাঠাও"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">পাঠাও</span>
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* Modal: Who has seen this message */}
      {seenModalMsgId && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
          onClick={() => setSeenModalMsgId(null)}
        >
          <div
            className="animate-pop-in w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden max-h-[75dvh] flex flex-col pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                <Eye className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                যারা মেসেজটি দেখেছেন ({seenModalReaders.length} জন)
              </h2>
              <button
                type="button"
                onClick={() => setSeenModalMsgId(null)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                aria-label="বন্ধ করো"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto scroll-touch divide-y divide-slate-100 dark:divide-slate-800/80">
              {seenModalReaders.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">এখনো কেউ এই মেসেজটি দেখেনি।</p>
              ) : (
                seenModalReaders.map((r) => {
                  const member = resolveMember(r.userId, r.displayName, r.photoURL);
                  return (
                    <button
                      key={r.userId}
                      type="button"
                      onClick={() => {
                        setSeenModalMsgId(null);
                        onSelectProfile?.(r.userId);
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                    >
                      {member.photoURL && isSafePhotoUrl(member.photoURL) ? (
                        <img
                          src={member.photoURL}
                          alt={member.displayName}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700 shrink-0"
                        />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white shrink-0">
                          {member.displayName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {member.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {member.username ? `@${member.username} · ` : ''}
                          {member.studentClass
                            ? CLASS_LABELS_BN[member.studentClass] || member.studentClass
                            : 'সদস্য'}
                        </p>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {formatMessageTime(r.updatedAt)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
