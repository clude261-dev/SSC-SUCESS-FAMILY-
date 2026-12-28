import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  FileText,
  Headphones,
  Image as ImageIcon,
  Link2,
  LogIn,
  Megaphone,
  Pin,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ADMIN_EMAIL,
  CATEGORY_LABELS_BN,
  CLASS_LABELS_BN,
  DEFAULT_SUBJECT,
  SUBJECTS,
  SUGGESTION_CATEGORIES,
  SUGGESTION_CLASS_OPTIONS,
  formatTimestampBn,
} from '../lib/constants';
import {
  detectFileKind,
  getFileExtLabel,
  isAudioUrl,
  isDirectVideoUrl,
  isGoogleDriveUrl,
  isLocalServerUploadUrl,
  isSafeHttpUrl,
  uploadStudyAsset,
} from '../lib/storage';
import { isSafePhotoUrl } from '../lib/imageCompress';
import { STARTER_PACK_NOTES, SUBJECT_NOTE_TEMPLATES, SubjectNoteTemplate } from '../lib/templates';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  FIELD_LIMITS,
  Notice,
  NoticePriority,
  Suggestion,
  SuggestionCategory,
  SuggestionClassFilter,
  UserProfile,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';

type PanelSection = 'notes' | 'members' | 'notices';

export function AdminPanelView() {
  const { user, profile, isSiteOwner, isAdmin, signInWithGoogle } = useAuth();
  const [section, setSection] = useState<PanelSection>('notes');
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Data lists
  const [notes, setNotes] = useState<Suggestion[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(false);

  // Note composer / editor (zero coding required!)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteSubject, setNoteSubject] = useState(DEFAULT_SUBJECT);
  const [noteClass, setNoteClass] = useState<SuggestionClassFilter>('SSC Batch');
  const [noteCategory, setNoteCategory] = useState<SuggestionCategory>('CQ / Srijonshil');
  const [templateSearch, setTemplateSearch] = useState('');
  const [noteChapter, setNoteChapter] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [notePinned, setNotePinned] = useState(false);

  // Rich Attachments: PDF, Suggestion Photo, Video, Extra Link
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfName, setPdfName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [extraLink, setExtraLink] = useState('');
  const [extraLinkLabel, setExtraLinkLabel] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const [savingNote, setSavingNote] = useState(false);
  const [seedingPack, setSeedingPack] = useState(false);

  // Notice composer
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticePriority, setNoticePriority] = useState<NoticePriority>('Important');
  const [savingNotice, setSavingNotice] = useState(false);

  // Invite link copy
  const [copiedInvite, setCopiedInvite] = useState(false);

  function showToast(msg: string) {
    setErrorMsg('');
    setFeedback(msg);
    window.setTimeout(() => setFeedback(''), 3500);
  }

  async function loadAllData() {
    if (!user || !isAdmin) return;
    setLoading(true);
    try {
      const [sugSnap, memSnap, notSnap] = await Promise.all([
        getDocs(query(collection(db, 'suggestions'), where('visibility', '==', 'group'), limit(100))),
        getDocs(query(collection(db, 'users'), where('visibility', '==', 'group'), limit(500))),
        getDocs(query(collection(db, 'notices'), where('visibility', '==', 'group'), limit(50))),
      ]);

      const loadedNotes = sugSnap.docs.map((d) => d.data() as Suggestion);
      loadedNotes.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
      });
      setNotes(loadedNotes);

      const loadedMembers = memSnap.docs.map((d) => d.data() as UserProfile);
      const roleRank: Record<string, number> = { owner: 0, admin: 1, member: 2 };
      loadedMembers.sort((a, b) => {
        const diff = (roleRank[a.role] ?? 2) - (roleRank[b.role] ?? 2);
        if (diff !== 0) return diff;
        return (a.displayName || '').localeCompare(b.displayName || '');
      });
      setMembers(loadedMembers);

      const loadedNotices = notSnap.docs.map((d) => d.data() as Notice);
      loadedNotices.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setNotices(loadedNotices);
    } catch (err) {
      console.error('Admin data load error:', err);
      setErrorMsg('ডেটা লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAllData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isAdmin]);

  if (!user || !isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 pb-24">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              ওনার ও অ্যাডমিন কন্ট্রোল প্যানেল
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              এই প্যানেলটি শুধু ওয়েবসাইটের ওনার (<span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{ADMIN_EMAIL}</span>) এবং তার মনোনীত অ্যাডমিনদের জন্য।
            </p>
            {user && (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400 pt-1">
                বর্তমানে লগইন করা আছে: <span className="font-mono">{user.email}</span> (সদস্য)
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            {user ? 'অন্য গুগল অ্যাকাউন্ট দিয়ে লগইন করো' : 'ওনার / অ্যাডমিন অ্যাকাউন্টে লগইন করো'}
          </button>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            ওনার একবার লগইন করলে এখান থেকে PDF, সাজেশনের ছবি, নোট টেমপ্লেট, নোটিশ এবং সদস্য ও নতুন অ্যাডমিন পরিচালনা করতে পারবেন।
          </p>
        </div>
      </div>
    );
  }

  function applyTemplate(tpl: SubjectNoteTemplate) {
    setEditingNoteId(null);
    setNoteSubject(tpl.subject);
    setNoteClass(tpl.studentClass);
    setNoteCategory(tpl.category);
    setNoteTitle(tpl.titlePlaceholder);
    setNoteChapter(tpl.chapterPlaceholder);
    setNoteContent(tpl.bodyTemplate);
    showToast(`"${tpl.subject}" টেমপ্লেট বসানো হয়েছে—এখন নিজের মতো এডিট করে প্রকাশ করো!`);
  }

  function resetNoteForm() {
    setEditingNoteId(null);
    setNoteTitle('');
    setNoteChapter('');
    setNoteContent('');
    setNotePinned(false);
    setPdfUrl('');
    setPdfName('');
    setImageUrl('');
    setVideoUrl('');
    setExtraLink('');
    setExtraLinkLabel('');
  }

  function startEditNote(item: Suggestion) {
    setSection('notes');
    setEditingNoteId(item.id);
    setNoteTitle(item.title);
    setNoteSubject(item.subject);
    setNoteClass(item.studentClass);
    setNoteCategory(item.category);
    setNoteChapter(item.chapter || '');
    setNoteContent(item.content);
    setNotePinned(Boolean(item.pinned));
    setPdfUrl(item.pdfUrl || '');
    setPdfName(item.pdfName || '');
    setImageUrl(item.imageUrl || '');
    setVideoUrl(item.videoUrl || '');
    setExtraLink(item.extraLink || '');
    setExtraLinkLabel(item.extraLinkLabel || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handlePdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPdf(true);
    setUploadPct(0);
    setErrorMsg('');
    try {
      const detected = detectFileKind(file);
      const folder =
        detected === 'image'
          ? 'photos'
          : detected === 'video'
          ? 'videos'
          : detected === 'audio'
          ? 'audio'
          : 'files';
      const uploaded = await uploadStudyAsset(file, folder, setUploadPct);
      if (detected === 'image') {
        setImageUrl(uploaded.url);
        showToast('সাজেশনের ছবি সফলভাবে আপলোড হয়েছে!');
      } else if (detected === 'video') {
        setVideoUrl(uploaded.url);
        showToast('ভিডিও সফলভাবে আপলোড হয়েছে!');
      } else {
        setPdfUrl(uploaded.url);
        setPdfName(uploaded.name);
        showToast(detected === 'audio' ? 'অডিও / ভয়েস নোট আপলোড হয়েছে!' : 'নোট ফাইল সফলভাবে আপলোড হয়েছে!');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ফাইল আপলোড হয়নি।');
    } finally {
      setUploadingPdf(false);
      setUploadPct(0);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('অনুগ্রহ করে একটি ছবি (JPG/PNG) সিলেক্ট করো।');
      return;
    }
    setUploadingPhoto(true);
    setUploadPct(0);
    setErrorMsg('');
    try {
      const uploaded = await uploadStudyAsset(file, 'photos', setUploadPct);
      setImageUrl(uploaded.url);
      showToast('সাজেশনের ছবি আপলোড হয়েছে!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ছবি আপলোড হয়নি।');
    } finally {
      setUploadingPhoto(false);
      setUploadPct(0);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  }

  async function handleVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVideo(true);
    setUploadPct(0);
    setErrorMsg('');
    try {
      const uploaded = await uploadStudyAsset(file, 'videos', setUploadPct);
      setVideoUrl(uploaded.url);
      showToast('ভিডিও সফলভাবে আপলোড হয়েছে!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ভিডিও আপলোড হয়নি।');
    } finally {
      setUploadingVideo(false);
      setUploadPct(0);
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = noteTitle.trim().slice(0, FIELD_LIMITS.SUGGESTION_TITLE_MAX);
    const cleanContent = noteContent.trim().slice(0, FIELD_LIMITS.SUGGESTION_CONTENT_MAX);
    if (cleanTitle.length < FIELD_LIMITS.SUGGESTION_TITLE_MIN) {
      setErrorMsg('শিরোনাম অন্তত ৩ অক্ষরের হতে হবে।');
      return;
    }
    const cleanPdfUrl = pdfUrl.trim();
    const cleanImageUrl = imageUrl.trim();
    const cleanVideoUrl = videoUrl.trim();
    const cleanExtraLink = extraLink.trim();
    const hasAttachment = Boolean(cleanPdfUrl || cleanImageUrl || cleanVideoUrl || cleanExtraLink);

    if (!hasAttachment && !cleanContent) {
      setErrorMsg('নোটের লেখা লিখো অথবা ফোন থেকে যেকোনো ফাইল/ছবি/ভিডিও/অডিও যুক্ত করো।');
      return;
    }

    if (cleanPdfUrl && !isSafeHttpUrl(cleanPdfUrl)) {
      setErrorMsg('সঠিক PDF বা Google Drive লিংক দাও (https:// দিয়ে শুরু)।');
      return;
    }
    if (cleanImageUrl && !isSafeHttpUrl(cleanImageUrl)) {
      setErrorMsg('সঠিক ছবির লিংক দাও (https:// দিয়ে শুরু)।');
      return;
    }
    if (cleanVideoUrl && !isSafeHttpUrl(cleanVideoUrl)) {
      setErrorMsg('সঠিক YouTube ভিডিও লিংক দাও (https:// দিয়ে শুরু)।');
      return;
    }
    if (cleanExtraLink && !isSafeHttpUrl(cleanExtraLink)) {
      setErrorMsg('সঠিক অতিরিক্ত লিংক দাও (https:// দিয়ে শুরু)।');
      return;
    }

    setSavingNote(true);
    setErrorMsg('');
    const attachmentPayload = {
      pdfUrl: cleanPdfUrl.slice(0, 1000),
      pdfName: pdfName.trim().slice(0, 140),
      imageUrl: cleanImageUrl.slice(0, 1000),
      videoUrl: cleanVideoUrl.slice(0, 1000),
      extraLink: cleanExtraLink.slice(0, 1000),
      extraLinkLabel: extraLinkLabel.trim().slice(0, 80),
    };

    try {
      if (editingNoteId) {
        await updateDoc(doc(db, 'suggestions', editingNoteId), {
          title: cleanTitle,
          subject: noteSubject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
          studentClass: noteClass,
          category: noteCategory,
          chapter: noteChapter.trim().slice(0, FIELD_LIMITS.SUGGESTION_CHAPTER_MAX),
          content: cleanContent,
          ...attachmentPayload,
          pinned: notePinned,
          updatedAt: serverTimestamp(),
        });
        showToast('নোট ও ফাইল সফলভাবে আপডেট হয়েছে!');
      } else {
        const id = generateSafeId('note');
        await setDoc(doc(db, 'suggestions', id), {
          id,
          authorId: user!.uid,
          authorName: (profile?.displayName || user!.displayName || 'Admin').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
          authorClass: isSiteOwner ? 'ওনার (Owner)' : 'অ্যাডমিন',
          title: cleanTitle,
          subject: noteSubject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
          studentClass: noteClass,
          category: noteCategory,
          chapter: noteChapter.trim().slice(0, FIELD_LIMITS.SUGGESTION_CHAPTER_MAX),
          content: cleanContent,
          ...attachmentPayload,
          upvotesCount: 0,
          pinned: notePinned,
          visibility: 'group',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('নতুন নোট, PDF/ছবি সফলভাবে ওয়েবসাইটে প্রকাশ হয়েছে!');
      }
      resetNoteForm();
      await loadAllData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'suggestions');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleSeedStarterNotes() {
    if (!user || !isAdmin || seedingPack) return;
    setSeedingPack(true);
    setErrorMsg('');
    try {
      const existingTitles = new Set(notes.map((n) => n.title.trim()));
      const toCreate = STARTER_PACK_NOTES.filter((n) => !existingTitles.has(n.title.trim()));
      if (toCreate.length === 0) {
        showToast('সব নমুনা বিষয়ের নোট আগেই যুক্ত করা আছে!');
        return;
      }

      const batch = writeBatch(db);
      for (const item of toCreate) {
        const id = generateSafeId('tpl');
        batch.set(doc(db, 'suggestions', id), {
          id,
          authorId: user.uid,
          authorName: (profile?.displayName || user.displayName || 'Admin').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
          authorClass: isSiteOwner ? 'ওনার (Owner)' : 'অ্যাডমিন',
          title: item.title,
          subject: item.subject,
          studentClass: item.studentClass,
          category: item.category,
          chapter: item.chapter,
          content: item.content,
          pdfUrl: '',
          pdfName: '',
          imageUrl: '',
          videoUrl: '',
          extraLink: '',
          extraLinkLabel: '',
          upvotesCount: 0,
          pinned: false,
          visibility: 'group',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      showToast(`${toCreate.length}টি বিষয়ের রেডিমেড নোট সফলভাবে যুক্ত হয়েছে!`);
      await loadAllData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'suggestions');
    } finally {
      setSeedingPack(false);
    }
  }

  async function handleDeleteNote(id: string) {
    try {
      await deleteDoc(doc(db, 'suggestions', id));
      setNotes((prev) => prev.filter((n) => n.id !== id));
      showToast('নোটটি মুছে ফেলা হয়েছে।');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `suggestions/${id}`);
    }
  }

  async function handleTogglePin(item: Suggestion) {
    try {
      await updateDoc(doc(db, 'suggestions', item.id), {
        pinned: !item.pinned,
        updatedAt: serverTimestamp(),
      });
      setNotes((prev) =>
        prev
          .map((n) => (n.id === item.id ? { ...n, pinned: !n.pinned } : n))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned))
      );
      showToast(!item.pinned ? 'নোটটি পিন করা হয়েছে।' : 'আনপিন করা হয়েছে।');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `suggestions/${item.id}`);
    }
  }

  async function handleChangeRole(member: UserProfile, nextRole: 'admin' | 'member') {
    if (!isSiteOwner || member.uid === user?.uid) return;
    try {
      await updateDoc(doc(db, 'users', member.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      setMembers((prev) => prev.map((m) => (m.uid === member.uid ? { ...m, role: nextRole } : m)));
      showToast(
        nextRole === 'admin'
          ? `${member.displayName}-কে অ্যাডমিন বানানো হয়েছে!`
          : `${member.displayName}-কে সাধারণ সদস্য করা হয়েছে।`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${member.uid}`);
    }
  }

  async function handleToggleMemberStatus(member: UserProfile) {
    if (member.uid === user?.uid || member.role === 'owner') return;
    if (!isSiteOwner && member.role !== 'member') return;

    const nextStatus = member.status === 'removed' ? 'active' : 'removed';
    try {
      await updateDoc(doc(db, 'users', member.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setMembers((prev) => prev.map((m) => (m.uid === member.uid ? { ...m, status: nextStatus } : m)));
      showToast(
        nextStatus === 'removed'
          ? `${member.displayName}-কে গ্রুপ থেকে রিমুভ করা হয়েছে।`
          : `${member.displayName}-কে আবার সক্রিয় করা হয়েছে।`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${member.uid}`);
    }
  }

  async function handleDeleteMember(member: UserProfile) {
    if (member.uid === user?.uid || member.role === 'owner') return;
    if (!isSiteOwner && member.role !== 'member') return;
    try {
      await deleteDoc(doc(db, 'users', member.uid));
      setMembers((prev) => prev.filter((m) => m.uid !== member.uid));
      showToast(`${member.displayName}-এর অ্যাকাউন্ট স্থায়ীভাবে সরানো হয়েছে।`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${member.uid}`);
    }
  }

  async function handleCreateNotice(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = noticeTitle.trim().slice(0, FIELD_LIMITS.NOTICE_TITLE_MAX);
    const cleanBody = noticeBody.trim().slice(0, FIELD_LIMITS.NOTICE_BODY_MAX);
    if (cleanTitle.length < FIELD_LIMITS.NOTICE_TITLE_MIN || cleanBody.length < FIELD_LIMITS.NOTICE_BODY_MIN) {
      setErrorMsg('নোটিশের শিরোনাম ও বিস্তারিত সঠিকভাবে লিখো।');
      return;
    }
    setSavingNotice(true);
    setErrorMsg('');
    try {
      const id = generateSafeId('notice');
      await setDoc(doc(db, 'notices', id), {
        id,
        authorId: user!.uid,
        authorName: (profile?.displayName || user!.displayName || 'Admin').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        title: cleanTitle,
        body: cleanBody,
        priority: noticePriority,
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNoticeTitle('');
      setNoticeBody('');
      showToast('নতুন নোটিশ প্রকাশ হয়েছে!');
      await loadAllData();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'notices');
    } finally {
      setSavingNotice(false);
    }
  }

  async function handleDeleteNotice(id: string) {
    try {
      await deleteDoc(doc(db, 'notices', id));
      setNotices((prev) => prev.filter((n) => n.id !== id));
      showToast('নোটিশ মুছে ফেলা হয়েছে।');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `notices/${id}`);
    }
  }

  const adminCount = members.filter((m) => m.role === 'admin' || m.role === 'owner').length;
  const activeCount = members.filter((m) => m.status !== 'removed').length;
  const hasNoteAttachment = Boolean(pdfUrl.trim() || imageUrl.trim() || videoUrl.trim() || extraLink.trim());

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-4 sm:space-y-6 pb-16 md:pb-12">
      {/* Header Banner */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
            {isSiteOwner ? 'ওনার কন্ট্রোল প্যানেল · পূর্ণ ক্ষমতা' : 'অ্যাডমিন কন্ট্রোল প্যানেল'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
            কোডিং ছাড়াই নোটস, PDF, ছবি ও সদস্য পরিচালনা
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl">
            রেডিমেড টেমপ্লেটে PDF, সাজেশনের ছবি, ভিডিও ক্লাস ও লিংক যুক্ত করে প্রকাশ করো। {isSiteOwner ? 'যেকোনো সদস্যকে ১ ক্লিকে নতুন অ্যাডমিন বানাতে বা রিমুভ করতে পারবে।' : 'সদস্যদের তালিকা ও কন্টেন্ট নিয়ন্ত্রণ করো।'}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5 sm:gap-4 shrink-0">
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-2.5 sm:px-4 py-2.5 sm:py-3 text-center">
            <p className="font-mono-num text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">{notes.length}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">মোট নোটস</p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-2.5 sm:px-4 py-2.5 sm:py-3 text-center">
            <p className="font-mono-num text-lg sm:text-xl font-bold text-teal-700 dark:text-teal-400">{activeCount}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">সক্রিয় সদস্য</p>
          </div>
          <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-2.5 sm:px-4 py-2.5 sm:py-3 text-center">
            <p className="font-mono-num text-lg sm:text-xl font-bold text-amber-700 dark:text-amber-400">{adminCount}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">অ্যাডমিন ও ওনার</p>
          </div>
        </div>
      </section>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 max-w-full overflow-x-auto no-scrollbar scroll-touch">
          <button
            type="button"
            onClick={() => setSection('notes')}
            className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-md px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'notes'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <FileText className="h-4 w-4" />
            নোটস, PDF ও ছবি
          </button>
          <button
            type="button"
            onClick={() => setSection('members')}
            className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-md px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'members'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Users className="h-4 w-4" />
            সদস্য ও অ্যাডমিন
          </button>
          <button
            type="button"
            onClick={() => setSection('notices')}
            className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-md px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              section === 'notices'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Megaphone className="h-4 w-4" />
            নোটিশ বোর্ড
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAllData()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          রিফ্রেশ
        </button>
      </div>

      {feedback && (
        <div className="rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/60 px-4 py-3 text-sm font-semibold text-teal-800 dark:text-teal-300 flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 px-4 py-3 text-sm font-medium text-rose-800 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* SECTION 1: Notes, PDFs, Photos & Subject Templates */}
      {section === 'notes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Subject Templates */}
          <aside className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                সব বিষয়ের নোট টেমপ্লেট ({SUBJECT_NOTE_TEMPLATES.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                যেকোনো বইয়ে ক্লিক করলেই CQ/MCQ রেডি ফরম্যাট বসে যাবে
              </p>
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={templateSearch}
                onChange={(e) => setTemplateSearch(e.target.value)}
                placeholder="বই খুঁজো (যেমন: পদার্থ, হিসাব, ভূগোল...)"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-3 py-1.5 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 max-h-[420px] overflow-y-auto pr-1">
              {SUBJECT_NOTE_TEMPLATES.filter((tpl) => {
                const q = templateSearch.trim().toLowerCase();
                if (!q) return true;
                return `${tpl.subject} ${CATEGORY_LABELS_BN[tpl.category]}`.toLowerCase().includes(q);
              }).map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 hover:border-teal-600 dark:hover:border-teal-500 transition-colors cursor-pointer"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {tpl.subject}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {CATEGORY_LABELS_BN[tpl.category]} · {CLASS_LABELS_BN[tpl.studentClass]}
                  </p>
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => void handleSeedStarterNotes()}
                disabled={seedingPack}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-teal-700 text-teal-800 dark:text-teal-300 bg-teal-50/60 dark:bg-teal-950/40 px-4 py-2.5 text-xs font-semibold hover:bg-teal-100/70 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                {seedingPack ? 'নোটস যুক্ত হচ্ছে...' : '১-ক্লিকে ৬ বিষয়ের রেডি নোটস যোগ করো'}
              </button>
            </div>
          </aside>

          {/* Right: No-code Note Editor with PDF, Photo, Video, Link */}
          <div className="lg:col-span-8 space-y-6">
            <form
              onSubmit={handleSaveNote}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {editingNoteId ? 'নোট ও ফাইল এডিট করো' : 'নতুন নোট, PDF বা সাজেশন ছবি প্রকাশ করো'}
                </h2>
                {editingNoteId && (
                  <button
                    type="button"
                    onClick={resetNoteForm}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    নতুন লিখো
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  নোটের শিরোনাম
                </label>
                <input
                  type="text"
                  required
                  minLength={FIELD_LIMITS.SUGGESTION_TITLE_MIN}
                  maxLength={FIELD_LIMITS.SUGGESTION_TITLE_MAX}
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="যেমন: পদার্থবিজ্ঞান অধ্যায় ২ — PDF ও সাজেশন ছবি"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">বিষয়</label>
                  <select
                    value={noteSubject}
                    onChange={(e) => setNoteSubject(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">শ্রেণি</label>
                  <select
                    value={noteClass}
                    onChange={(e) => setNoteClass(e.target.value as SuggestionClassFilter)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm"
                  >
                    {SUGGESTION_CLASS_OPTIONS.map((c) => (
                      <option key={c} value={c}>{CLASS_LABELS_BN[c]}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">ধরন</label>
                  <select
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value as SuggestionCategory)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm"
                  >
                    {SUGGESTION_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{CATEGORY_LABELS_BN[c]}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    অধ্যায় বা টপিক
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.SUGGESTION_CHAPTER_MAX}
                    value={noteChapter}
                    onChange={(e) => setNoteChapter(e.target.value)}
                    placeholder="যেমন: অধ্যায় ৩ ও ৯"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notePinned}
                    onChange={(e) => setNotePinned(e.target.checked)}
                    className="accent-teal-700"
                  />
                  সবার উপরে পিন করো
                </label>
              </div>

              {/* Rich Attachments Zone (Phone Upload: ANY safe study file, Photo, Video, Audio, Extra Link) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-3 sm:p-4 space-y-4">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  ফোন থেকে যেকোনো নিরাপদ ফাইল আপলোড করো অথবা লিংক দাও (ছবি, ভিডিও, অডিও/ভয়েস, PDF, DOC, PPT, XLS, TXT, MD, CSV, EPUB, ZIP)
                </p>

                {/* Any Note File / PDF / Audio */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                      যেকোনো ফাইল (PDF / অডিও / DOC / PPT / ZIP) বা Drive লিংক
                    </label>
                    <input
                      ref={pdfInputRef}
                      type="file"
                      onChange={handlePdfUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => pdfInputRef.current?.click()}
                      disabled={uploadingPdf || uploadingPhoto || uploadingVideo}
                      className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="h-3 w-3" />
                      {uploadingPdf ? `${uploadPct}%` : 'ফোন থেকে যেকোনো ফাইল'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={pdfUrl}
                        onChange={(e) => setPdfUrl(e.target.value)}
                        placeholder="https://drive.google.com/... বা ফাইল আপলোড করো"
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
                      />
                      {pdfUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setPdfUrl('');
                            setPdfName('');
                          }}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          aria-label="ফাইল সরাও"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={pdfName}
                      onChange={(e) => setPdfName(e.target.value)}
                      placeholder="ফাইলের নাম (ঐচ্ছিক)"
                      maxLength={140}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  {pdfUrl && isLocalServerUploadUrl(pdfUrl) ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] font-medium text-amber-900 dark:text-amber-200">
                      <span>এই পুরোনো ফাইলটি আগের লোকাল সার্ভারে ছিল — &ldquo;ফোন থেকে যেকোনো ফাইল&rdquo; দিয়ে আবার আপলোড করো।</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPdfUrl('');
                          setPdfName('');
                        }}
                        className="font-bold underline cursor-pointer shrink-0"
                      >
                        পুরোনো লিংক সরাও
                      </button>
                    </div>
                  ) : pdfUrl && isGoogleDriveUrl(pdfUrl) ? (
                    <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                      ✓ Google Drive লিংক শনাক্ত হয়েছে — Netlify ও সব ব্রাউজারে চলবে!
                    </p>
                  ) : pdfUrl && isAudioUrl(pdfUrl) ? (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-1.5">
                      <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1.5">
                        <Headphones className="h-3.5 w-3.5" />
                        {pdfName || 'অডিও / ভয়েস নোট প্রিভিউ'}
                      </p>
                      <audio src={pdfUrl} controls preload="metadata" className="w-full" />
                    </div>
                  ) : pdfUrl && isSafeHttpUrl(pdfUrl) ? (
                    <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                      সংযুক্ত ({getFileExtLabel(pdfUrl, pdfName)}): {pdfName || pdfUrl}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      সরাসরি &ldquo;ফোন থেকে যেকোনো ফাইল&rdquo; বাটনে ট্যাপ করে PDF, ছবি, অডিও, DOC বা ZIP (১০০ MB পর্যন্ত) আপলোড করো — আর আরও বড় বই/ভিডিও হলে Google Drive লিংক দাও।
                    </p>
                  )}
                </div>

                {/* Suggestion Photo */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                      সাজেশনের ছবি / নোট ফটো
                    </label>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={uploadingPdf || uploadingPhoto || uploadingVideo}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600 cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="h-3 w-3" />
                      {uploadingPhoto ? `${uploadPct}%` : 'ফোন থেকে ছবি'}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="https://... (ছবির সরাসরি লিংক পেস্ট করো অথবা উপরে আপলোড করো)"
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
                    />
                    {imageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl('')}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                        aria-label="ছবি সরাও"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {imageUrl && isSafeHttpUrl(imageUrl) && (
                    <img
                      src={imageUrl}
                      alt="সাজেশন প্রিভিউ"
                      referrerPolicy="no-referrer"
                      className="h-28 rounded-lg border border-slate-200 dark:border-slate-700 object-cover"
                    />
                  )}
                </div>

                {/* Video & Extra Link */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                        <Video className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                        ভিডিও / YouTube ক্লাস লিংক
                      </label>
                      <input
                        ref={videoInputRef}
                        type="file"
                        accept="video/*"
                        onChange={handleVideoUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => videoInputRef.current?.click()}
                        disabled={uploadingPdf || uploadingPhoto || uploadingVideo}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" />
                        {uploadingVideo ? `${uploadPct}%` : 'ভিডিও আপলোড'}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                        placeholder="https://youtu.be/... বা ফোন থেকে আপলোড"
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
                      />
                      {videoUrl && (
                        <button
                          type="button"
                          onClick={() => setVideoUrl('')}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          aria-label="ভিডিও সরাও"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {videoUrl && isDirectVideoUrl(videoUrl) && (
                      <video
                        src={videoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-black"
                      />
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <Link2 className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                      অন্য রিসোর্স লিংক (ড্রাইভ ফোল্ডার/শিট)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="url"
                        value={extraLink}
                        onChange={(e) => setExtraLink(e.target.value)}
                        placeholder="https://..."
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={extraLinkLabel}
                        onChange={(e) => setExtraLinkLabel(e.target.value)}
                        placeholder="নাম"
                        maxLength={80}
                        className="w-full sm:w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {(uploadingPdf || uploadingPhoto || uploadingVideo) && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-semibold text-teal-700 dark:text-teal-400">
                      <span>ফোন থেকে আপলোড হচ্ছে...</span>
                      <span>{uploadPct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className="h-full bg-teal-600 transition-all duration-150"
                        style={{ width: `${uploadPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    সাজেশনের বিস্তারিত বিবরণ (Description) {hasNoteAttachment ? '(ফাইল থাকলে ঐচ্ছিক)' : ''}
                  </label>
                </div>
                <textarea
                  rows={7}
                  required={!hasNoteAttachment}
                  maxLength={FIELD_LIMITS.SUGGESTION_CONTENT_MAX}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder={hasNoteAttachment ? 'এই সাজেশন বা PDF-এ কী কী আছে তা সংক্ষেপে লিখে দাও (ঐচ্ছিক)...' : 'বাম পাশ থেকে যেকোনো বিষয়ের টেমপ্লেট বাছাই করো অথবা বিস্তারিত বিবরণ এখানে লিখো...'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm leading-relaxed focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  এখান থেকে প্রকাশিত সব সাজেশন ও নোট গ্রুপের সব সদস্য দেখতে পাবে। সাধারণ সদস্যদের ব্যক্তিগত নোট শুধু তারা নিজেরাই দেখে।
                </p>
                <button
                  type="submit"
                  disabled={savingNote}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-6 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  {savingNote ? 'সেভ হচ্ছে...' : editingNoteId ? 'পরিবর্তন সেভ করো' : 'সবার জন্য প্রকাশ করো'}
                </button>
              </div>
            </form>

            {/* Existing Published Notes List */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                সবার জন্য প্রকাশিত সাজেশন ও নোটস ({notes.length})
              </h3>
              {loading ? (
                <p className="text-sm text-slate-500 py-4">লোড হচ্ছে...</p>
              ) : notes.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">এখনো কোনো নোট প্রকাশ করা হয়নি।</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {notes.map((n) => (
                    <div key={n.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {n.pinned ? 'পিন করা · ' : ''}
                          {CLASS_LABELS_BN[n.studentClass] || n.studentClass} · {n.subject} · {CATEGORY_LABELS_BN[n.category]}
                          {n.pdfUrl
                            ? isAudioUrl(n.pdfUrl)
                              ? ' · অডিও'
                              : ` · ${getFileExtLabel(n.pdfUrl, n.pdfName)}`
                            : ''}
                          {n.imageUrl ? ' · ছবি' : ''}
                          {n.videoUrl ? ' · ভিডিও' : ''}
                        </p>
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                          {n.title}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(n)}
                          className={`p-2 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer ${
                            n.pinned ? 'text-amber-700 bg-amber-50 dark:bg-amber-950/50' : 'text-slate-500 hover:text-slate-900'
                          }`}
                          title={n.pinned ? 'আনপিন' : 'পিন করো'}
                        >
                          <Pin className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditNote(n)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-teal-700 cursor-pointer"
                          title="এডিট করো"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteNote(n.id)}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="মুছে ফেলো"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: Members & Admin Promotion */}
      {section === 'members' && (
        <div className="space-y-5">
          {isSiteOwner && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  নতুন অ্যাডমিন বানাতে চাও?
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  বন্ধুকে ওয়েবসাইটের লিংক দাও—সে একবার গুগল দিয়ে লগইন করলেই নিচের তালিকায় তার নাম দেখা যাবে। তখন পাশে থাকা <span className="font-semibold">অ্যাডমিন বানাও</span> বাটনে ক্লিক করো!
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(window.location.origin);
                  setCopiedInvite(true);
                  window.setTimeout(() => setCopiedInvite(false), 2200);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedInvite ? 'লিংক কপি হয়েছে!' : 'ওয়েবসাইট লিংক কপি করো'}
              </button>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                সকল নিবন্ধিত সদস্য ({members.length})
              </h2>
            </div>

            {loading ? (
              <p className="p-4 sm:p-6 text-sm text-slate-500">সদস্য তালিকা লোড হচ্ছে...</p>
            ) : (
              <div className="overflow-x-auto scroll-touch">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 sm:px-6 py-3">সদস্য</th>
                      <th className="px-3 sm:px-4 py-3">শ্রেণি ও পয়েন্ট</th>
                      <th className="px-3 sm:px-4 py-3">ভূমিকা</th>
                      <th className="px-3 sm:px-4 py-3">অবস্থা</th>
                      <th className="px-3 sm:px-6 py-3 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {members.map((m) => {
                      const isSelf = m.uid === user.uid;
                      const isRowOwner = m.role === 'owner';
                      const isRowAdmin = m.role === 'admin';
                      const isMemberRemoved = m.status === 'removed';
                      const canRemoveOrRestore = !isSelf && !isRowOwner && (isSiteOwner || m.role === 'member');

                      return (
                        <tr key={m.uid} className={isMemberRemoved ? 'opacity-65 bg-slate-50/50 dark:bg-slate-900/50' : ''}>
                          <td className="px-3 sm:px-6 py-3">
                            <div className="flex items-center gap-3">
                              {m.photoURL && isSafePhotoUrl(m.photoURL) ? (
                                <img
                                  src={m.photoURL}
                                  alt={m.displayName}
                                  referrerPolicy="no-referrer"
                                  className="h-9 w-9 rounded-full object-cover shrink-0"
                                />
                              ) : (
                                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold shrink-0">
                                  {m.displayName.slice(0, 1).toUpperCase()}
                                </span>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {m.displayName} {isSelf ? '(তুমি)' : ''}
                                </p>
                                {m.username ? (
                                  <p className="text-[11px] font-medium text-teal-700 dark:text-teal-400 truncate">
                                    @{m.username}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {CLASS_LABELS_BN[m.studentClass] || m.studentClass} ·{' '}
                            <span className="font-mono-num">{m.points}</span> পয়েন্ট
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-xs font-semibold whitespace-nowrap">
                            {isRowOwner
                              ? 'ওনার (Owner)'
                              : isRowAdmin
                              ? 'অ্যাডমিন'
                              : 'সদস্য'}
                          </td>
                          <td className="px-3 sm:px-4 py-3 text-xs font-semibold whitespace-nowrap">
                            {isMemberRemoved ? (
                              <span className="text-rose-700 dark:text-rose-400">রিমুভ করা</span>
                            ) : (
                              <span className="text-teal-700 dark:text-teal-400">সক্রিয়</span>
                            )}
                          </td>
                          <td className="px-3 sm:px-6 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {isSiteOwner && !isSelf && !isRowOwner && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleChangeRole(m, isRowAdmin ? 'member' : 'admin')
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-teal-700/40 bg-teal-50/70 dark:bg-teal-950/50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100 cursor-pointer"
                                >
                                  <UserPlus className="h-3.5 w-3.5" />
                                  {isRowAdmin ? 'সদস্য করো' : 'অ্যাডমিন বানাও'}
                                </button>
                              )}

                              {canRemoveOrRestore && (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleMemberStatus(m)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <UserMinus className="h-3.5 w-3.5" />
                                  {isMemberRemoved ? 'ফিরিয়ে আনো' : 'রিমুভ করো'}
                                </button>
                              )}

                              {canRemoveOrRestore && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteMember(m)}
                                  className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                  title="স্থায়ীভাবে মুছুন"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 3: Notice Board Manager */}
      {section === 'notices' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateNotice}
            className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              নতুন নোটিশ প্রকাশ করো
            </h2>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">শিরোনাম</label>
              <input
                type="text"
                required
                minLength={FIELD_LIMITS.NOTICE_TITLE_MIN}
                maxLength={FIELD_LIMITS.NOTICE_TITLE_MAX}
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">গুরুত্ব</label>
              <select
                value={noticePriority}
                onChange={(e) => setNoticePriority(e.target.value as NoticePriority)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm"
              >
                <option value="Important">জরুরি ঘোষণা</option>
                <option value="Exam">পরীক্ষা আপডেট</option>
                <option value="Normal">সাধারণ নোটিশ</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">বিস্তারিত বার্তা</label>
              <textarea
                rows={4}
                required
                minLength={FIELD_LIMITS.NOTICE_BODY_MIN}
                maxLength={FIELD_LIMITS.NOTICE_BODY_MAX}
                value={noticeBody}
                onChange={(e) => setNoticeBody(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={savingNotice}
              className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {savingNotice ? 'প্রকাশ হচ্ছে...' : 'নোটিশ প্রকাশ করো'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              প্রকাশিত নোটিশসমূহ ({notices.length})
            </h2>
            {notices.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">এখনো কোনো নোটিশ প্রকাশ করা হয়নি।</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {notices.map((n) => (
                  <div key={n.id} className="py-4 flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {n.priority === 'Exam' ? 'পরীক্ষা আপডেট' : n.priority === 'Important' ? 'জরুরি ঘোষণা' : 'সাধারণ'} · {formatTimestampBn(n.createdAt)}
                      </p>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{n.title}</h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">{n.body}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteNotice(n.id)}
                      className="p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
