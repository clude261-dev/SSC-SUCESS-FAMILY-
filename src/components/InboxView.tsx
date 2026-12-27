import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Heart,
  MessageSquare,
  Reply,
  RotateCcw,
  Search,
  Send,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  CLASS_LABELS_BN,
  formatDayLabelBn,
  formatMessageTime,
  getTsMillis,
} from '../lib/constants';
import { db } from '../lib/firebase';
import { isSafePhotoUrl } from '../lib/imageCompress';
import {
  Conversation,
  DirectMessage,
  FIELD_LIMITS,
  generateSafeId,
  getConversationId,
} from '../types';
import { useAuth } from './AuthContext';
import { useMemberDirectory } from './MemberDirectoryContext';

interface InboxViewProps {
  initialPeerUid?: string | null;
  onClearInitialPeer?: () => void;
  onSelectProfile: (uid: string) => void;
}

interface PendingDM extends DirectMessage {
  clientMs: number;
  pending: boolean;
  failed?: boolean;
  errorText?: string;
}

type RenderDM = DirectMessage & {
  pending?: boolean;
  failed?: boolean;
  errorText?: string;
  sortMs: number;
};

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

const TYPING_FRESH_MS = 6500;
const TYPING_THROTTLE_MS = 2500;
const TYPING_IDLE_CLEAR_MS = 4000;
const GROUP_WINDOW_MS = 5 * 60 * 1000;

export function InboxView({
  initialPeerUid,
  onClearInitialPeer,
  onSelectProfile,
}: InboxViewProps) {
  const { user, profile } = useAuth();
  const { members, resolveMember } = useMemberDirectory();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [convError, setConvError] = useState('');
  const [activePeerUid, setActivePeerUid] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [pendingMsgs, setPendingMsgs] = useState<PendingDM[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [dmError, setDmError] = useState('');
  const [searchText, setSearchText] = useState('');
  const [composer, setComposer] = useState('');
  const [replyTo, setReplyTo] = useState<RenderDM | null>(null);
  const [localReadyConvIds, setLocalReadyConvIds] = useState<Record<string, boolean>>({});
  const [nowTick, setNowTick] = useState(() => Date.now());

  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const convKnownIdsRef = useRef<Set<string>>(new Set());
  const sendChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastTypingSentRef = useRef<{ convId: string; at: number }>({ convId: '', at: 0 });
  const typingIdleTimerRef = useRef<number | null>(null);
  const lastMarkedSeenRef = useRef<{ convId: string; msgId: string }>({ convId: '', msgId: '' });
  const prevActiveConvRef = useRef<{ convId: string; uidA: string; uidB: string } | null>(null);

  // Keep a lightweight 2s local clock so peer typing indicators expire automatically
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 2000);
    return () => window.clearInterval(id);
  }, []);

  // If navigated from a Profile page "Message" button, open that peer directly
  useEffect(() => {
    if (initialPeerUid && user && initialPeerUid !== user.uid) {
      setActivePeerUid(initialPeerUid);
      onClearInitialPeer?.();
    }
  }, [initialPeerUid, user, onClearInitialPeer]);

  // Listen to my private DM conversations
  useEffect(() => {
    if (!user) {
      setConversations([]);
      setConvError('');
      return;
    }
    setLoadingConvs(true);
    setConvError('');
    const q = query(
      collection(db, 'conversations'),
      where('participants', 'array-contains', user.uid),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Conversation);
        list.sort((a, b) => getTsMillis(b.updatedAt) - getTsMillis(a.updatedAt));
        for (const c of list) {
          convKnownIdsRef.current.add(c.id);
        }
        setConversations(list);
        setLoadingConvs(false);
        setConvError('');
      },
      (err) => {
        setLoadingConvs(false);
        console.error('Inbox conversations listener error:', err);
        setConvError('ইনবক্স তালিকা লোড করতে সমস্যা হয়েছে। ইন্টারনেট চেক করে আবার চেষ্টা করো।');
      }
    );
    return unsub;
  }, [user]);

  const activeConvId =
    user && activePeerUid ? getConversationId(user.uid, activePeerUid) : null;

  const activeConv = useMemo(
    () => (activeConvId ? conversations.find((c) => c.id === activeConvId) || null : null),
    [conversations, activeConvId]
  );

  const activeConvExists = Boolean(
    activeConv || (activeConvId && localReadyConvIds[activeConvId])
  );

  const clearTypingHeartbeat = useCallback(
    (targetConvId?: string | null, uidA?: string, uidB?: string) => {
      if (typingIdleTimerRef.current) {
        window.clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }
      if (!user || !targetConvId || !uidA || !uidB) return;
      if (!convKnownIdsRef.current.has(targetConvId)) return;
      const isMeA = uidA === user.uid;
      const convRef = doc(db, 'conversations', targetConvId);
      const patch = isMeA ? { typingAtA: 0 } : { typingAtB: 0 };
      void updateDoc(convRef, patch).catch(() => {
        // Ignore transient heartbeat errors
      });
      lastTypingSentRef.current = { convId: targetConvId, at: 0 };
    },
    [user]
  );

  // Clear typing when switching away from a conversation or unmounting
  useEffect(() => {
    const prev = prevActiveConvRef.current;
    if (prev && prev.convId !== activeConvId) {
      clearTypingHeartbeat(prev.convId, prev.uidA, prev.uidB);
    }
    if (user && activePeerUid && activeConvId) {
      const [uidA, uidB] = [user.uid, activePeerUid].sort();
      prevActiveConvRef.current = { convId: activeConvId, uidA, uidB };
      setReplyTo(null);
      setDmError('');
    } else {
      prevActiveConvRef.current = null;
    }
  }, [activeConvId, activePeerUid, user, clearTypingHeartbeat]);

  useEffect(() => {
    return () => {
      const prev = prevActiveConvRef.current;
      if (prev) {
        clearTypingHeartbeat(prev.convId, prev.uidA, prev.uidB);
      }
    };
  }, [clearTypingHeartbeat]);

  // Listen to messages inside active conversation
  useEffect(() => {
    if (!user || !activeConvId || !activeConvExists) {
      setMessages([]);
      setLoadingMsgs(false);
      return;
    }
    setLoadingMsgs(true);
    setDmError('');
    const q = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as DirectMessage);
        list.sort((a, b) => {
          const am = getTsMillis(a.createdAt);
          const bm = getTsMillis(b.createdAt);
          if (am && bm && am !== bm) return am - bm;
          if (!am && bm) return 1;
          if (am && !bm) return -1;
          return a.id.localeCompare(b.id);
        });
        setMessages(list);
        setLoadingMsgs(false);
        setDmError('');

        // Clean up confirmed optimistic messages once server echo arrives
        const serverIds = new Set(list.map((m) => m.id));
        setPendingMsgs((prev) => prev.filter((p) => !serverIds.has(p.id)));
      },
      (err) => {
        setLoadingMsgs(false);
        console.error('DM messages load error:', err);
        setDmError('মেসেজগুলো লোড করতে সমস্যা হয়েছে। অনুগ্রহ করে পেজটি রিফ্রেশ করো।');
      }
    );
    return unsub;
  }, [user, activeConvId, activeConvExists]);

  // Merge server messages + local optimistic/failed messages for this conversation
  const displayMessages = useMemo<RenderDM[]>(() => {
    const serverIds = new Set(messages.map((m) => m.id));
    const merged: RenderDM[] = messages.map((m, idx) => ({
      ...m,
      sortMs: getTsMillis(m.createdAt) || Date.now() - (messages.length - idx),
    }));
    if (activeConvId) {
      for (const p of pendingMsgs) {
        if (p.convId !== activeConvId) continue;
        if (serverIds.has(p.id)) continue;
        merged.push({
          ...p,
          sortMs: p.clientMs,
        });
      }
    }
    merged.sort((a, b) => {
      if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
      return a.id.localeCompare(b.id);
    });
    return merged;
  }, [messages, pendingMsgs, activeConvId]);

  // Auto-scroll when new messages arrive or peer starts typing
  const isMeAInActive = Boolean(activeConv && user && activeConv.uidA === user.uid);
  const peerTypingAt = activeConv
    ? isMeAInActive
      ? activeConv.typingAtB || 0
      : activeConv.typingAtA || 0
    : 0;
  const isPeerTyping =
    peerTypingAt > 0 && nowTick - peerTypingAt >= -5000 && nowTick - peerTypingAt < TYPING_FRESH_MS;

  const peerLastSeenMsgId = activeConv
    ? isMeAInActive
      ? activeConv.lastSeenMsgB || ''
      : activeConv.lastSeenMsgA || ''
    : '';

  useEffect(() => {
    window.setTimeout(() => {
      endRef.current?.scrollIntoView({ behavior: displayMessages.length <= 2 ? 'auto' : 'smooth' });
    }, 50);
  }, [displayMessages.length, isPeerTyping, activeConvId]);

  // Mark latest message as seen when opening conversation or receiving a new message
  useEffect(() => {
    if (!user || !activeConvId || !activeConv || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (!latest?.id) return;
    const isMeA = activeConv.uidA === user.uid;
    const myCurrentSeen = isMeA ? activeConv.lastSeenMsgA || '' : activeConv.lastSeenMsgB || '';
    if (myCurrentSeen === latest.id) return;
    if (
      lastMarkedSeenRef.current.convId === activeConvId &&
      lastMarkedSeenRef.current.msgId === latest.id
    ) {
      return;
    }
    lastMarkedSeenRef.current = { convId: activeConvId, msgId: latest.id };
    const convRef = doc(db, 'conversations', activeConvId);
    const nowMs = Math.floor(Date.now());
    const patch = isMeA
      ? { lastSeenMsgA: latest.id, lastReadAtA: nowMs }
      : { lastSeenMsgB: latest.id, lastReadAtB: nowMs };
    void updateDoc(convRef, patch).catch(() => {
      lastMarkedSeenRef.current = { convId: '', msgId: '' };
    });
  }, [user, activeConvId, activeConv, messages]);

  // Find which message should show the peer's tiny "Seen" avatar
  const seenAnchorMsgId = useMemo(() => {
    if (!peerLastSeenMsgId || !user) return '';
    const idx = displayMessages.findIndex((m) => m.id === peerLastSeenMsgId && !m.pending && !m.failed);
    if (idx >= 0) return displayMessages[idx].id;
    return '';
  }, [peerLastSeenMsgId, displayMessages, user]);

  function sendTypingHeartbeat(val: string) {
    if (!user || !activePeerUid || !activeConvId) return;
    if (!convKnownIdsRef.current.has(activeConvId)) return;
    const [uidA, uidB] = [user.uid, activePeerUid].sort();
    const isMeA = uidA === user.uid;

    if (!val.trim()) {
      clearTypingHeartbeat(activeConvId, uidA, uidB);
      return;
    }

    const now = Math.floor(Date.now());
    if (
      lastTypingSentRef.current.convId !== activeConvId ||
      now - lastTypingSentRef.current.at >= TYPING_THROTTLE_MS
    ) {
      lastTypingSentRef.current = { convId: activeConvId, at: now };
      const convRef = doc(db, 'conversations', activeConvId);
      const patch = isMeA ? { typingAtA: now } : { typingAtB: now };
      void updateDoc(convRef, patch).catch(() => {
        // Non-fatal
      });
    }

    if (typingIdleTimerRef.current) {
      window.clearTimeout(typingIdleTimerRef.current);
    }
    typingIdleTimerRef.current = window.setTimeout(() => {
      clearTypingHeartbeat(activeConvId, uidA, uidB);
    }, TYPING_IDLE_CLEAR_MS);
  }

  function handleComposerChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    setComposer(val);
    sendTypingHeartbeat(val);
  }

  async function sendTextMessage(
    rawText: string,
    replyRef?: { id: string; author: string; snippet: string } | null,
    retryMsgId?: string
  ) {
    if (!user || !activePeerUid || !activeConvId) return;
    const clean = rawText.trim().slice(0, FIELD_LIMITS.DM_TEXT_MAX);
    if (!clean) return;

    const myName = (profile?.displayName || user.displayName || 'সদস্য')
      .trim()
      .slice(0, 80) || 'সদস্য';
    const myPhoto = safePhotoForWrite(profile?.photoURL || user.photoURL);
    const peer = resolveMember(activePeerUid);
    const peerName = (peer.displayName || 'সদস্য').trim().slice(0, 80) || 'সদস্য';
    const peerPhoto = safePhotoForWrite(peer.photoURL);
    const [uidA, uidB] = [user.uid, activePeerUid].sort();
    const isMeA = uidA === user.uid;
    const convRef = doc(db, 'conversations', activeConvId);
    const msgId = retryMsgId || generateSafeId('dm');
    const preview = clean.slice(0, 120);
    const nowMs = Math.floor(Date.now());
    const targetConvId = activeConvId;

    setDmError('');
    if (typingIdleTimerRef.current) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    lastTypingSentRef.current = { convId: targetConvId, at: 0 };

    const optimistic: PendingDM = {
      id: msgId,
      convId: targetConvId,
      senderId: user.uid,
      senderName: myName,
      senderPhoto: myPhoto,
      text: clean,
      replyToId: replyRef?.id || '',
      replyToAuthor: replyRef?.author || '',
      replyToSnippet: replyRef?.snippet || '',
      createdAt: null,
      clientMs: nowMs,
      pending: true,
      failed: false,
    };

    setPendingMsgs((prev) => {
      const exists = prev.some((m) => m.id === msgId);
      if (exists) {
        return prev.map((m) =>
          m.id === msgId ? { ...m, pending: true, failed: false, errorText: undefined } : m
        );
      }
      return [...prev, optimistic];
    });

    // Serialize writes so back-to-back sends never race on conversation creation
    const task = async () => {
      try {
        const updatePayload: Record<string, unknown> = {
          nameA: isMeA ? myName : peerName,
          nameB: isMeA ? peerName : myName,
          photoA: isMeA ? myPhoto : peerPhoto,
          photoB: isMeA ? peerPhoto : myPhoto,
          lastMessage: preview,
          lastSenderId: user.uid,
          updatedAt: serverTimestamp(),
          ...(isMeA
            ? { lastSeenMsgA: msgId, lastReadAtA: nowMs, typingAtA: 0 }
            : { lastSeenMsgB: msgId, lastReadAtB: nowMs, typingAtB: 0 }),
        };

        const createPayload: Record<string, unknown> = {
          id: targetConvId,
          participants: [uidA, uidB],
          uidA,
          uidB,
          nameA: isMeA ? myName : peerName,
          nameB: isMeA ? peerName : myName,
          photoA: isMeA ? myPhoto : peerPhoto,
          photoB: isMeA ? peerPhoto : myPhoto,
          lastMessage: preview,
          lastSenderId: user.uid,
          lastSeenMsgA: isMeA ? msgId : '',
          lastSeenMsgB: isMeA ? '' : msgId,
          lastReadAtA: isMeA ? nowMs : 0,
          lastReadAtB: isMeA ? 0 : nowMs,
          typingAtA: 0,
          typingAtB: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (convKnownIdsRef.current.has(targetConvId)) {
          try {
            await updateDoc(convRef, updatePayload);
          } catch (err: unknown) {
            const code = (err as { code?: string })?.code || '';
            if (code === 'not-found') {
              await setDoc(convRef, createPayload);
            } else {
              throw err;
            }
          }
        } else {
          // Check once whether the peer already created this conversation
          const existingSnap = await getDoc(convRef).catch(() => null);
          if (existingSnap && existingSnap.exists()) {
            await updateDoc(convRef, updatePayload);
          } else {
            await setDoc(convRef, createPayload);
          }
        }

        convKnownIdsRef.current.add(targetConvId);
        setLocalReadyConvIds((prev) =>
          prev[targetConvId] ? prev : { ...prev, [targetConvId]: true }
        );

        const msgPayload: Record<string, unknown> = {
          id: msgId,
          convId: targetConvId,
          senderId: user.uid,
          senderName: myName,
          senderPhoto: myPhoto,
          text: clean,
          createdAt: serverTimestamp(),
        };
        if (replyRef?.id) {
          msgPayload.replyToId = replyRef.id.slice(0, 128);
          msgPayload.replyToAuthor = replyRef.author.slice(0, 80);
          msgPayload.replyToSnippet = replyRef.snippet.slice(0, FIELD_LIMITS.REPLY_SNIPPET_MAX);
        }

        await setDoc(doc(db, 'conversations', targetConvId, 'messages', msgId), msgPayload);

        // Keep optimistic bubble visible until onSnapshot echoes it back
        lastMarkedSeenRef.current = { convId: targetConvId, msgId };
      } catch (err: unknown) {
        console.error('DM send error:', err);
        const code = (err as { code?: string })?.code || '';
        const friendly =
          code === 'permission-denied'
            ? 'পারমিশন সমস্যার কারণে মেসেজ পাঠানো যায়নি। আবার লগইন করে চেষ্টা করো।'
            : 'মেসেজ পাঠানো যায়নি। ইন্টারনেট চেক করে "আবার পাঠাও"-এ ট্যাপ করো।';
        setDmError(friendly);
        setPendingMsgs((prev) =>
          prev.map((m) =>
            m.id === msgId ? { ...m, pending: false, failed: true, errorText: friendly } : m
          )
        );
      }
    };

    sendChainRef.current = sendChainRef.current.then(task, task);
    await sendChainRef.current;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!composer.trim()) return;
    const text = composer;
    const replyRef = replyTo
      ? {
          id: replyTo.id,
          author:
            replyTo.senderId === user?.uid
              ? 'তুমি'
              : resolveMember(replyTo.senderId, replyTo.senderName, replyTo.senderPhoto).displayName,
          snippet: replyTo.text.slice(0, FIELD_LIMITS.REPLY_SNIPPET_MAX),
        }
      : null;
    setComposer('');
    setReplyTo(null);
    void sendTextMessage(text, replyRef);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  function handleQuickHeart() {
    if (!user || !activePeerUid || !activeConvId) return;
    void sendTextMessage('❤️', null);
  }

  async function handleDeleteMsg(msg: RenderDM) {
    if (!user || !activeConvId || msg.senderId !== user.uid) return;
    if (msg.failed || msg.pending) {
      setPendingMsgs((prev) => prev.filter((p) => p.id !== msg.id));
      return;
    }
    try {
      await deleteDoc(doc(db, 'conversations', activeConvId, 'messages', msg.id));
    } catch (err) {
      console.error('DM delete error:', err);
      setDmError('মেসেজটি মুছে ফেলা যায়নি।');
    }
  }

  const otherMembers = useMemo(() => {
    const q = searchText.trim().toLowerCase().replace(/^@/, '');
    return members.filter((m) => {
      if (m.uid === user?.uid) return false;
      if (!q) return true;
      return (
        (m.displayName || '').toLowerCase().includes(q) ||
        (m.username || '').toLowerCase().includes(q)
      );
    });
  }, [members, user, searchText]);

  const activePeer = activePeerUid ? resolveMember(activePeerUid) : null;

  return (
    <div className="fixed inset-x-0 top-[calc(6.25rem+env(safe-area-inset-top,0px))] bottom-0 md:static md:mx-auto md:max-w-6xl md:px-6 md:py-5">
      <div className="grid grid-cols-1 md:grid-cols-12 h-full md:h-[calc(100dvh-7.5rem)] md:rounded-2xl md:border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
        {/* Left Sidebar: Inbox Threads + Start New Chat */}
        <aside
          className={`md:col-span-4 border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 bg-white dark:bg-slate-900 ${
            activePeerUid ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                ইনবক্স
              </h1>
              <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                {conversations.length} চ্যাট
              </span>
            </div>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="বন্ধুর নাম বা @ইউজারনেম খুঁজো..."
                className="w-full rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 pl-8 pr-3 py-2 text-base sm:text-xs focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none transition-colors"
              />
            </div>
            {convError && (
              <div className="flex items-center gap-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{convError}</span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto scroll-touch divide-y divide-slate-100 dark:divide-slate-800/70">
            {/* Existing Conversations */}
            {!searchText.trim() && conversations.length > 0 && (
              <div>
                <p className="px-3.5 pt-2.5 pb-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  সাম্প্রতিক কথোপকথন
                </p>
                {conversations.map((conv) => {
                  const isMeA = conv.uidA === user?.uid;
                  const peerUid = isMeA ? conv.uidB : conv.uidA;
                  const fallbackName = isMeA ? conv.nameB : conv.nameA;
                  const fallbackPhoto = isMeA ? conv.photoB : conv.photoA;
                  const peer = resolveMember(peerUid, fallbackName, fallbackPhoto);
                  const isActive = activePeerUid === peerUid;
                  const convTypingAt = isMeA ? conv.typingAtB || 0 : conv.typingAtA || 0;
                  const convPeerTyping =
                    convTypingAt > 0 &&
                    nowTick - convTypingAt >= -5000 &&
                    nowTick - convTypingAt < TYPING_FRESH_MS;
                  const myLastReadAt = isMeA ? conv.lastReadAtA || 0 : conv.lastReadAtB || 0;
                  const convUpdatedMs = getTsMillis(conv.updatedAt);
                  const isUnread =
                    !isActive &&
                    conv.lastSenderId === peerUid &&
                    convUpdatedMs > 0 &&
                    myLastReadAt < convUpdatedMs - 1500;

                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => setActivePeerUid(peerUid)}
                      className={`w-full flex items-center gap-3 px-3.5 py-3 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-teal-50/90 dark:bg-teal-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="relative shrink-0">
                        {peer.photoURL && isSafePhotoUrl(peer.photoURL) ? (
                          <img
                            src={peer.photoURL}
                            alt={peer.displayName}
                            referrerPolicy="no-referrer"
                            className="h-12 w-12 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                          />
                        ) : (
                          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white">
                            {peer.displayName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        {isUnread && (
                          <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full bg-teal-500 ring-2 ring-white dark:ring-slate-900" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`text-sm truncate ${
                              isUnread
                                ? 'font-extrabold text-slate-950 dark:text-white'
                                : 'font-bold text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {peer.displayName}
                          </p>
                          <span
                            className={`text-[10px] shrink-0 ${
                              isUnread
                                ? 'font-bold text-teal-600 dark:text-teal-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {formatMessageTime(conv.updatedAt)}
                          </span>
                        </div>
                        {convPeerTyping ? (
                          <p className="text-xs font-semibold text-teal-600 dark:text-teal-400 mt-0.5 inline-flex items-center gap-1.5">
                            <span>লিখছেন</span>
                            <span className="inline-flex items-center gap-0.5">
                              <span className="typing-dot h-1 w-1 rounded-full bg-teal-500" />
                              <span className="typing-dot h-1 w-1 rounded-full bg-teal-500" />
                              <span className="typing-dot h-1 w-1 rounded-full bg-teal-500" />
                            </span>
                          </p>
                        ) : (
                          <p
                            className={`text-xs truncate mt-0.5 ${
                              isUnread
                                ? 'font-bold text-slate-900 dark:text-slate-100'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {conv.lastSenderId === user?.uid ? 'তুমি: ' : ''}
                            {conv.lastMessage || 'মেসেজ পাঠাও...'}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Members Directory to Start a New DM */}
            <div>
              <p className="px-3.5 pt-3 pb-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5" />
                {searchText.trim()
                  ? `খুঁজে পাওয়া সদস্য (${otherMembers.length})`
                  : `সব সদস্য (${otherMembers.length}) — নতুন মেসেজ`}
              </p>
              {loadingConvs && conversations.length === 0 ? (
                <p className="px-3.5 py-4 text-xs text-slate-500">লোড হচ্ছে...</p>
              ) : otherMembers.length === 0 ? (
                <p className="px-3.5 py-4 text-xs text-slate-500">কোনো সদস্য পাওয়া যায়নি।</p>
              ) : (
                otherMembers.map((m) => (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => setActivePeerUid(m.uid)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer ${
                      activePeerUid === m.uid ? 'bg-teal-50/70 dark:bg-teal-950/30' : ''
                    }`}
                  >
                    {m.photoURL && isSafePhotoUrl(m.photoURL) ? (
                      <img
                        src={m.photoURL}
                        alt={m.displayName}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold shrink-0">
                        {(m.displayName || 'S').slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {m.displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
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

        {/* Right Panel: Active DM Conversation */}
        <section
          className={`md:col-span-8 flex flex-col min-h-0 bg-slate-50/60 dark:bg-slate-950 ${
            !activePeerUid ? 'hidden md:flex' : 'flex'
          }`}
        >
          {!activePeer ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5 text-slate-500 dark:text-slate-400">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400">
                <MessageSquare className="h-8 w-8" />
              </div>
              <p className="text-base font-bold text-slate-900 dark:text-slate-100">
                বন্ধুদের সাথে সরাসরি চ্যাট করো
              </p>
              <p className="text-xs max-w-xs leading-relaxed">
                বাম পাশের তালিকা থেকে নাম বা @ইউজারনেম বেছে নিয়ে TikTok ও Messenger-এর মতো রিয়েল-টাইম মেসেজ পাঠাও।
              </p>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="flex items-center gap-2 sm:gap-3 px-2.5 sm:px-3.5 py-2 sm:py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
                <button
                  type="button"
                  onClick={() => setActivePeerUid(null)}
                  className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                  aria-label="ইনবক্স তালিকায় ফিরো"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectProfile(activePeer.uid)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer hover:opacity-85 transition-opacity"
                >
                  {activePeer.photoURL && isSafePhotoUrl(activePeer.photoURL) ? (
                    <img
                      src={activePeer.photoURL}
                      alt={activePeer.displayName}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700 shrink-0"
                    />
                  ) : (
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white shrink-0">
                      {activePeer.displayName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {activePeer.displayName}
                    </p>
                    {isPeerTyping ? (
                      <p className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 inline-flex items-center gap-1">
                        <span>লিখছেন</span>
                        <span className="inline-flex items-center gap-0.5">
                          <span className="typing-dot h-1 w-1 rounded-full bg-teal-500" />
                          <span className="typing-dot h-1 w-1 rounded-full bg-teal-500" />
                          <span className="typing-dot h-1 w-1 rounded-full bg-teal-500" />
                        </span>
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {activePeer.username ? `@${activePeer.username} · ` : ''}প্রোফাইল দেখতে ট্যাপ করো
                      </p>
                    )}
                  </div>
                </button>
              </div>

              {/* Error banner if a send or load fails */}
              {dmError && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-rose-50 dark:bg-rose-950/70 border-b border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-200 shrink-0">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span className="truncate">{dmError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setDmError('')}
                    className="p-1 hover:opacity-75 cursor-pointer shrink-0"
                    aria-label="বন্ধ করো"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto scroll-touch px-3 sm:px-5 py-4">
                {loadingMsgs && displayMessages.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-8">মেসেজ লোড হচ্ছে...</p>
                ) : displayMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center py-12 space-y-2.5">
                    {activePeer.photoURL && isSafePhotoUrl(activePeer.photoURL) ? (
                      <img
                        src={activePeer.photoURL}
                        alt={activePeer.displayName}
                        referrerPolicy="no-referrer"
                        className="h-16 w-16 rounded-full object-cover ring-2 ring-teal-100 dark:ring-teal-900"
                      />
                    ) : (
                      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-teal-700 text-xl font-bold text-white">
                        {activePeer.displayName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      {activePeer.displayName}-এর সাথে এখনো কোনো মেসেজ নেই
                    </p>
                    <p className="text-xs text-slate-500">হাই বা ❤️ পাঠিয়ে কথোপকথন শুরু করো!</p>
                  </div>
                ) : (
                  <div className="flex flex-col">
                    {displayMessages.map((msg, idx) => {
                      const isMine = msg.senderId === user?.uid;
                      const prev = idx > 0 ? displayMessages[idx - 1] : null;
                      const next = idx < displayMessages.length - 1 ? displayMessages[idx + 1] : null;

                      const dayLabel = formatDayLabelBn(msg.createdAt || { toMillis: () => msg.sortMs });
                      const prevDayLabel = prev
                        ? formatDayLabelBn(prev.createdAt || { toMillis: () => prev.sortMs })
                        : '';
                      const showDayDivider = dayLabel && dayLabel !== prevDayLabel;

                      const samePrev =
                        !showDayDivider &&
                        prev &&
                        prev.senderId === msg.senderId &&
                        Math.abs(msg.sortMs - prev.sortMs) < GROUP_WINDOW_MS;
                      const sameNext =
                        next &&
                        next.senderId === msg.senderId &&
                        formatDayLabelBn(next.createdAt || { toMillis: () => next.sortMs }) === dayLabel &&
                        Math.abs(next.sortMs - msg.sortMs) < GROUP_WINDOW_MS;

                      const isOnlyHeart = msg.text.trim() === '❤️';
                      const showPeerAvatar = !isMine && !sameNext;
                      const showSeenAvatar = seenAnchorMsgId === msg.id;

                      const bubbleRadius = isMine
                        ? `${samePrev ? 'rounded-tr-md' : 'rounded-tr-2xl'} ${
                            sameNext ? 'rounded-br-md' : 'rounded-br-2xl'
                          } rounded-l-2xl`
                        : `${samePrev ? 'rounded-tl-md' : 'rounded-tl-2xl'} ${
                            sameNext ? 'rounded-bl-md' : 'rounded-bl-2xl'
                          } rounded-r-2xl`;

                      return (
                        <React.Fragment key={msg.id}>
                          {showDayDivider && (
                            <div className="flex justify-center my-3">
                              <span className="rounded-full bg-slate-200/80 dark:bg-slate-800 px-3 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                {dayLabel}
                              </span>
                            </div>
                          )}

                          <div
                            className={`animate-msg-in flex items-end gap-1.5 sm:gap-2 ${
                              isMine ? 'justify-end' : 'justify-start'
                            } ${samePrev ? 'mt-0.5' : 'mt-2.5'}`}
                          >
                            {/* Peer avatar beside bottom of their bubble group */}
                            {!isMine && (
                              <div className="w-7 shrink-0">
                                {showPeerAvatar && (
                                  <button
                                    type="button"
                                    onClick={() => onSelectProfile(activePeer.uid)}
                                    className="cursor-pointer block"
                                    aria-label={`${activePeer.displayName}-এর প্রোফাইল`}
                                  >
                                    {activePeer.photoURL && isSafePhotoUrl(activePeer.photoURL) ? (
                                      <img
                                        src={activePeer.photoURL}
                                        alt={activePeer.displayName}
                                        referrerPolicy="no-referrer"
                                        className="h-7 w-7 rounded-full object-cover"
                                      />
                                    ) : (
                                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-300 dark:bg-slate-700 text-[10px] font-bold text-slate-800 dark:text-slate-100">
                                        {activePeer.displayName.slice(0, 1).toUpperCase()}
                                      </span>
                                    )}
                                  </button>
                                )}
                              </div>
                            )}

                            {/* Hover/tap actions for own messages on left */}
                            {isMine && !msg.failed && !msg.pending && (
                              <div className="flex items-center gap-0.5 opacity-60 hover:opacity-100 transition-opacity shrink-0 pb-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyTo(msg);
                                    window.setTimeout(() => inputRef.current?.focus(), 0);
                                  }}
                                  className="p-1 sm:p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                                  title="রিপ্লাই"
                                  aria-label="রিপ্লাই"
                                >
                                  <Reply className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteMsg(msg)}
                                  className="p-1 sm:p-1.5 rounded-full hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-500 hover:text-rose-600 cursor-pointer"
                                  title="মুছো"
                                  aria-label="মুছো"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}

                            <div className={`max-w-[78%] sm:max-w-[68%] flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                              {isOnlyHeart ? (
                                <span className={`text-4xl leading-none py-1 select-none ${msg.pending ? 'opacity-70' : ''}`}>
                                  ❤️
                                </span>
                              ) : (
                                <div
                                  className={`px-3.5 py-2 text-sm leading-relaxed shadow-xs ${bubbleRadius} ${
                                    isMine
                                      ? msg.failed
                                        ? 'bg-rose-600 text-white'
                                        : 'bg-teal-700 text-white'
                                      : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700'
                                  } ${msg.pending ? 'opacity-80' : ''}`}
                                >
                                  {msg.replyToSnippet && (
                                    <div
                                      className={`mb-1.5 rounded-lg px-2.5 py-1 text-xs border-l-2 ${
                                        isMine
                                          ? 'bg-teal-800/70 border-teal-200 text-teal-50'
                                          : 'bg-slate-100 dark:bg-slate-700/70 border-teal-600 text-slate-600 dark:text-slate-200'
                                      }`}
                                    >
                                      <p className="font-semibold text-[10px]">
                                        {msg.replyToAuthor || 'রিপ্লাই'}
                                      </p>
                                      <p className="truncate max-w-[165px] sm:max-w-[200px]">{msg.replyToSnippet}</p>
                                    </div>
                                  )}
                                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                                </div>
                              )}

                              {/* Timestamp / Pending / Retry / Seen row */}
                              <div
                                className={`mt-0.5 flex items-center gap-1.5 text-[10px] px-1 ${
                                  isMine ? 'text-slate-500 dark:text-slate-400' : 'text-slate-400'
                                }`}
                              >
                                {msg.failed ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void sendTextMessage(
                                        msg.text,
                                        msg.replyToId
                                          ? {
                                              id: msg.replyToId,
                                              author: msg.replyToAuthor || '',
                                              snippet: msg.replyToSnippet || '',
                                            }
                                          : null,
                                        msg.id
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    পাঠানো যায়নি · আবার চেষ্টা করো
                                  </button>
                                ) : (
                                  <>
                                    {!sameNext && (
                                      <span className="font-mono-num">
                                        {msg.pending ? 'পাঠানো হচ্ছে...' : formatMessageTime(msg.createdAt)}
                                      </span>
                                    )}
                                    {isMine && !showSeenAvatar && (
                                      msg.pending ? (
                                        <Clock className="h-3 w-3 text-slate-400" />
                                      ) : !sameNext ? (
                                        <Check className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                                      ) : null
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Reply action for peer messages on right */}
                            {!isMine && (
                              <div className="flex items-center opacity-60 hover:opacity-100 transition-opacity shrink-0 pb-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyTo(msg);
                                    window.setTimeout(() => inputRef.current?.focus(), 0);
                                  }}
                                  className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                                  title="রিপ্লাই"
                                  aria-label="রিপ্লাই"
                                >
                                  <Reply className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Messenger / TikTok Style Seen Avatar right beneath the latest seen message */}
                          {showSeenAvatar && (
                            <div className="flex items-center justify-end gap-1 mt-1 pr-0.5">
                              <span className="text-[10px] text-slate-400 inline-flex items-center gap-0.5">
                                <CheckCheck className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                                সিন
                              </span>
                              <button
                                type="button"
                                onClick={() => onSelectProfile(activePeer.uid)}
                                title={`সিন করেছেন: ${activePeer.displayName}`}
                                aria-label={`সিন করেছেন: ${activePeer.displayName}`}
                                className="cursor-pointer rounded-full ring-1 ring-white dark:ring-slate-900 hover:scale-110 transition-transform"
                              >
                                {activePeer.photoURL && isSafePhotoUrl(activePeer.photoURL) ? (
                                  <img
                                    src={activePeer.photoURL}
                                    alt={activePeer.displayName}
                                    referrerPolicy="no-referrer"
                                    className="h-4.5 w-4.5 rounded-full object-cover"
                                  />
                                ) : (
                                  <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-teal-700 text-[9px] font-bold text-white">
                                    {activePeer.displayName.slice(0, 1).toUpperCase()}
                                  </span>
                                )}
                              </button>
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}

                    {/* Live Typing Bubble (`...` bouncing dots) */}
                    {isPeerTyping && (
                      <div className="animate-msg-in flex items-end gap-2 justify-start mt-3">
                        <div className="w-7 shrink-0">
                          {activePeer.photoURL && isSafePhotoUrl(activePeer.photoURL) ? (
                            <img
                              src={activePeer.photoURL}
                              alt={activePeer.displayName}
                              referrerPolicy="no-referrer"
                              className="h-7 w-7 rounded-full object-cover"
                            />
                          ) : (
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-300 dark:bg-slate-700 text-[10px] font-bold text-slate-800 dark:text-slate-100">
                              {activePeer.displayName.slice(0, 1).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div className="rounded-2xl rounded-bl-md bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 px-3.5 py-2.5 shadow-xs inline-flex items-center gap-1.5">
                          <span className="typing-dot h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
                          <span className="typing-dot h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
                          <span className="typing-dot h-2 w-2 rounded-full bg-teal-600 dark:bg-teal-400" />
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div ref={endRef} />
              </div>

              {/* Reply Preview Bar */}
              {replyTo && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-slate-100 dark:bg-slate-800/90 border-t border-slate-200 dark:border-slate-700 shrink-0">
                  <div className="min-w-0 text-xs border-l-2 border-teal-600 pl-2.5">
                    <p className="font-semibold text-teal-700 dark:text-teal-400">
                      রিপ্লাই: {replyTo.senderId === user?.uid ? 'তুমি' : activePeer.displayName}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 truncate">{replyTo.text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
                    aria-label="রিপ্লাই বাতিল করো"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Composer */}
              <form
                onSubmit={handleSubmit}
                className="flex items-center gap-1.5 sm:gap-2 px-2 py-2 sm:p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pb-safe shrink-0"
              >
                <input
                  ref={inputRef}
                  type="text"
                  enterKeyHint="send"
                  maxLength={FIELD_LIMITS.DM_TEXT_MAX}
                  value={composer}
                  onChange={handleComposerChange}
                  placeholder={`${activePeer.displayName}-কে মেসেজ লেখো...`}
                  className="flex-1 min-w-0 h-10 sm:h-11 rounded-full border border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 px-3.5 sm:px-4 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none transition-colors"
                />
                {composer.trim() ? (
                  <button
                    type="submit"
                    className="inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full bg-teal-700 text-white hover:bg-teal-800 active:scale-95 transition-all cursor-pointer shrink-0 shadow-xs"
                    aria-label="পাঠাও"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleQuickHeart}
                    className="inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/60 active:scale-90 transition-all cursor-pointer shrink-0"
                    title="❤️ পাঠাও"
                    aria-label="হার্ট পাঠাও"
                  >
                    <Heart className="h-5 w-5 fill-rose-500" />
                  </button>
                )}
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
