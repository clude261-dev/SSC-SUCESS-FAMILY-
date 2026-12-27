import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Headphones,
  Image as ImageIcon,
  Link2,
  Lock,
  LogIn,
  Pin,
  Plus,
  Search,
  ThumbsUp,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ASSETS,
  CATEGORY_LABELS_BN,
  CLASS_LABELS_BN,
  DEFAULT_SUBJECT,
  PREVIEW_SUGGESTIONS,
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
  isPdfUrl,
  isSafeHttpUrl,
  toDownloadUrl,
  toDriveViewUrl,
  toPdfViewerUrl,
  toYouTubeEmbedUrl,
  uploadStudyAsset,
} from '../lib/storage';
import { SUBJECT_NOTE_TEMPLATES } from '../lib/templates';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  FIELD_LIMITS,
  Suggestion,
  SuggestionCategory,
  SuggestionClassFilter,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { SafeImage } from './SafeImage';

export function SuggestionsView() {
  const { user, profile, authReady, isAdmin, signInWithGoogle } = useAuth();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [upvotedIds, setUpvotedIds] = useState<Set<string>>(new Set());
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  // Filters
  const [classFilter, setClassFilter] = useState<SuggestionClassFilter>('All Classes');
  const [subjectFilter, setSubjectFilter] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | 'Mine' | 'Saved' | SuggestionCategory>('All');
  const [searchText, setSearchText] = useState('');

  // Viewer Modal
  const [selected, setSelected] = useState<Suggestion | null>(null);
  const [copiedId, setCopiedId] = useState('');
  const [showFallbackFrame, setShowFallbackFrame] = useState(false);
  const [replacePdfInput, setReplacePdfInput] = useState('');
  const [replacingPdf, setReplacingPdf] = useState(false);
  const [replacePdfError, setReplacePdfError] = useState('');
  const [replaceUploadingFile, setReplaceUploadingFile] = useState(false);
  const [replaceUploadPct, setReplaceUploadPct] = useState(0);
  const [updatingSubject, setUpdatingSubject] = useState(false);
  const [subjectSavedToast, setSubjectSavedToast] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const [editTitleInput, setEditTitleInput] = useState('');
  const [editDescInput, setEditDescInput] = useState('');
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);

  // Create Modal
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [studentClass, setStudentClass] = useState<SuggestionClassFilter>('SSC Batch');
  const [category, setCategory] = useState<SuggestionCategory>('Suggestion');
  const [chapter, setChapter] = useState('');
  const [content, setContent] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfName, setPdfName] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [extraLink, setExtraLink] = useState('');
  const [extraLinkLabel, setExtraLinkLabel] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingAny, setUploadingAny] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const anyFileInputRef = useRef<HTMLInputElement | null>(null);

  const [noteVisibility, setNoteVisibility] = useState<'group' | 'private'>(isAdmin ? 'group' : 'private');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    setNoteVisibility(isAdmin ? 'group' : 'private');
  }, [isAdmin]);

  // Reset fallback iframe toggle and quick-replace state whenever user opens a different suggestion
  useEffect(() => {
    setShowFallbackFrame(false);
    setReplacePdfInput('');
    setReplacePdfError('');
    setSubjectSavedToast(false);
    setEditingDetails(false);
    setEditTitleInput(selected?.title || '');
    setEditDescInput(selected?.content || '');
    setDetailsError('');
  }, [selected?.id, selected?.pdfUrl]);

  useEffect(() => {
    if (!authReady || !user) {
      setSuggestions([]);
      setUpvotedIds(new Set());
      setBookmarkedIds(new Set());
      return;
    }

    let cancelled = false;
    async function loadSuggestions() {
      setLoading(true);
      try {
        const [groupRes, privateRes, bookmarkRes] = await Promise.allSettled([
          getDocs(query(collection(db, 'suggestions'), where('visibility', '==', 'group'), limit(60))),
          getDocs(
            query(
              collection(db, 'suggestions'),
              where('visibility', '==', 'private'),
              where('authorId', '==', user!.uid),
              limit(60)
            )
          ),
          getDocs(query(collection(db, 'users', user!.uid, 'bookmarks'), limit(100))),
        ]);
        if (cancelled) return;
        const map = new Map<string, Suggestion>();
        if (groupRes.status === 'fulfilled') {
          for (const d of groupRes.value.docs) {
            const item = d.data() as Suggestion;
            map.set(item.id, item);
          }
        } else {
          console.error('Group suggestions load error:', groupRes.reason);
        }
        if (privateRes.status === 'fulfilled') {
          for (const d of privateRes.value.docs) {
            const item = d.data() as Suggestion;
            map.set(item.id, item);
          }
        } else {
          console.error('Private notes load error:', privateRes.reason);
        }
        const list = Array.from(map.values());
        list.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
        });
        setSuggestions(list);

        if (bookmarkRes.status === 'fulfilled') {
          setBookmarkedIds(new Set(bookmarkRes.value.docs.map((d) => d.id)));
        } else {
          console.error('Bookmarks load error:', bookmarkRes.reason);
          setBookmarkedIds(new Set());
        }

        const publicList = list.filter((s) => s.visibility === 'group');
        const upvoteChecks = await Promise.all(
          publicList.slice(0, 25).map(async (s) => {
            try {
              const uSnap = await getDoc(doc(db, 'suggestions', s.id, 'upvotes', user!.uid));
              return uSnap.exists() ? s.id : null;
            } catch {
              return null;
            }
          })
        );
        if (!cancelled) {
          setUpvotedIds(new Set(upvoteChecks.filter((id): id is string => Boolean(id))));
        }
      } catch (error) {
        console.error('Suggestions load error:', error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadSuggestions();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const privateCount = useMemo(
    () => suggestions.filter((s) => s.visibility === 'private').length,
    [suggestions]
  );

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return suggestions.filter((s) => {
      if (categoryFilter === 'Mine') {
        if (s.visibility !== 'private') return false;
      } else if (categoryFilter === 'Saved') {
        if (!bookmarkedIds.has(s.id)) return false;
      } else if (categoryFilter !== 'All' && s.category !== categoryFilter) {
        return false;
      }
      if (classFilter !== 'All Classes' && s.studentClass !== classFilter && s.studentClass !== 'All Classes') {
        return false;
      }
      if (subjectFilter !== 'All' && s.subject !== subjectFilter) {
        return false;
      }
      if (q) {
        const hay = `${s.title} ${s.subject} ${s.chapter || ''} ${s.content} ${s.pdfName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [suggestions, classFilter, subjectFilter, categoryFilter, searchText, bookmarkedIds]);

  async function handleToggleBookmark(item: Suggestion) {
    if (!user) return;
    const isSaved = bookmarkedIds.has(item.id);
    const bmRef = doc(db, 'users', user.uid, 'bookmarks', item.id);
    try {
      if (isSaved) {
        await deleteDoc(bmRef);
        setBookmarkedIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      } else {
        await setDoc(bmRef, {
          suggestionId: item.id,
          createdAt: serverTimestamp(),
        });
        setBookmarkedIds((prev) => {
          const next = new Set(prev);
          next.add(item.id);
          return next;
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}/bookmarks/${item.id}`);
    }
  }

  async function handleToggleUpvote(item: Suggestion) {
    if (!user || item.visibility === 'private') return;
    const hasUpvoted = upvotedIds.has(item.id);
    const sugRef = doc(db, 'suggestions', item.id);
    const upvoteRef = doc(db, 'suggestions', item.id, 'upvotes', user.uid);
    const batch = writeBatch(db);

    if (hasUpvoted) {
      batch.delete(upvoteRef);
      batch.update(sugRef, {
        upvotesCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(upvoteRef, {
        userId: user.uid,
        createdAt: serverTimestamp(),
      });
      batch.update(sugRef, {
        upvotesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      setUpvotedIds((prev) => {
        const next = new Set(prev);
        if (hasUpvoted) next.delete(item.id);
        else next.add(item.id);
        return next;
      });
      setSuggestions((prev) =>
        prev.map((s) =>
          s.id === item.id
            ? { ...s, upvotesCount: Math.max(0, s.upvotesCount + (hasUpvoted ? -1 : 1)) }
            : s
        )
      );
      if (selected?.id === item.id) {
        setSelected((prev) =>
          prev
            ? { ...prev, upvotesCount: Math.max(0, prev.upvotesCount + (hasUpvoted ? -1 : 1)) }
            : prev
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `suggestions/${item.id}`);
    }
  }

  async function handleTogglePin(item: Suggestion) {
    if (!isAdmin) return;
    const nextPin = !item.pinned;
    try {
      await updateDoc(doc(db, 'suggestions', item.id), {
        pinned: nextPin,
        updatedAt: serverTimestamp(),
      });
      setSuggestions((prev) => {
        const updated = prev.map((s) => (s.id === item.id ? { ...s, pinned: nextPin } : s));
        updated.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
        });
        return updated;
      });
      if (selected?.id === item.id) setSelected({ ...item, pinned: nextPin });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `suggestions/${item.id}`);
    }
  }

  async function handleDelete(item: Suggestion) {
    if (!user || (item.authorId !== user.uid && !isAdmin)) return;
    try {
      await deleteDoc(doc(db, 'suggestions', item.id));
      setSuggestions((prev) => prev.filter((s) => s.id !== item.id));
      if (selected?.id === item.id) setSelected(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `suggestions/${item.id}`);
    }
  }

  async function handleReplacePdfLink(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !selected) return;
    if (selected.authorId !== user.uid && !isAdmin) return;
    const nextUrl = replacePdfInput.trim().slice(0, 1000);
    if (!nextUrl || !isSafeHttpUrl(nextUrl) || isLocalServerUploadUrl(nextUrl)) {
      setReplacePdfError('একটি সঠিক Google Drive বা https:// PDF লিংক দাও।');
      return;
    }
    setReplacingPdf(true);
    setReplacePdfError('');
    try {
      await updateDoc(doc(db, 'suggestions', selected.id), {
        pdfUrl: nextUrl,
        updatedAt: serverTimestamp(),
      });
      setSuggestions((prev) =>
        prev.map((s) => (s.id === selected.id ? { ...s, pdfUrl: nextUrl } : s))
      );
      setSelected((prev) => (prev ? { ...prev, pdfUrl: nextUrl } : prev));
      setReplacePdfInput('');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `suggestions/${selected.id}`);
      setReplacePdfError('লিংকটি আপডেট করা যায়নি। আবার চেষ্টা করো।');
    } finally {
      setReplacingPdf(false);
    }
  }

  async function handleReplacePdfFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user || !selected) return;
    if (selected.authorId !== user.uid && !isAdmin) return;
    setReplaceUploadingFile(true);
    setReplaceUploadPct(0);
    setReplacePdfError('');
    try {
      const detected = detectFileKind(file);
      const folder = detected === 'audio' ? 'audio' : detected === 'video' ? 'videos' : 'files';
      const uploaded = await uploadStudyAsset(file, folder, setReplaceUploadPct);
      await updateDoc(doc(db, 'suggestions', selected.id), {
        pdfUrl: uploaded.url,
        pdfName: uploaded.name,
        updatedAt: serverTimestamp(),
      });
      setSuggestions((prev) =>
        prev.map((s) =>
          s.id === selected.id ? { ...s, pdfUrl: uploaded.url, pdfName: uploaded.name } : s
        )
      );
      setSelected((prev) =>
        prev ? { ...prev, pdfUrl: uploaded.url, pdfName: uploaded.name } : prev
      );
      setShowFallbackFrame(false);
      setReplacePdfInput('');
    } catch (err) {
      setReplacePdfError(
        err instanceof Error ? err.message : 'ফাইল আপলোড করা যায়নি। আবার চেষ্টা করো।'
      );
    } finally {
      setReplaceUploadingFile(false);
      setReplaceUploadPct(0);
      if (replaceFileInputRef.current) replaceFileInputRef.current.value = '';
    }
  }

  async function handleQuickUpdateSubject(nextSubject: string) {
    if (!user || !selected || !nextSubject || nextSubject === selected.subject) return;
    if (selected.authorId !== user.uid && !isAdmin) return;
    setUpdatingSubject(true);
    setSubjectSavedToast(false);
    try {
      await updateDoc(doc(db, 'suggestions', selected.id), {
        subject: nextSubject,
        updatedAt: serverTimestamp(),
      });
      setSuggestions((prev) =>
        prev.map((s) => (s.id === selected.id ? { ...s, subject: nextSubject } : s))
      );
      setSelected((prev) => (prev ? { ...prev, subject: nextSubject } : prev));
      setSubjectSavedToast(true);
      window.setTimeout(() => setSubjectSavedToast(false), 2000);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `suggestions/${selected.id}`);
    } finally {
      setUpdatingSubject(false);
    }
  }

  async function handleSaveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !selected) return;
    if (selected.authorId !== user.uid && !isAdmin) return;
    const cleanTitle = editTitleInput.trim().slice(0, FIELD_LIMITS.SUGGESTION_TITLE_MAX);
    const cleanDesc = editDescInput.trim().slice(0, FIELD_LIMITS.SUGGESTION_CONTENT_MAX);
    if (cleanTitle.length < FIELD_LIMITS.SUGGESTION_TITLE_MIN) {
      setDetailsError('শিরোনাম অন্তত ৩ অক্ষরের হতে হবে।');
      return;
    }
    const hasAttach = Boolean(selected.pdfUrl || selected.imageUrl || selected.videoUrl || selected.extraLink);
    if (!hasAttach && !cleanDesc) {
      setDetailsError('বিবরণ লিখো অথবা কোনো ফাইল সংযুক্ত রাখো।');
      return;
    }
    setSavingDetails(true);
    setDetailsError('');
    try {
      await updateDoc(doc(db, 'suggestions', selected.id), {
        title: cleanTitle,
        content: cleanDesc,
        updatedAt: serverTimestamp(),
      });
      setSuggestions((prev) =>
        prev.map((s) =>
          s.id === selected.id ? { ...s, title: cleanTitle, content: cleanDesc } : s
        )
      );
      setSelected((prev) =>
        prev ? { ...prev, title: cleanTitle, content: cleanDesc } : prev
      );
      setEditingDetails(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `suggestions/${selected.id}`);
      setDetailsError('আপডেট করা যায়নি। আবার চেষ্টা করো।');
    } finally {
      setSavingDetails(false);
    }
  }

  async function uploadAndAssignFile(file: File, forceKind?: 'image' | 'video' | 'file') {
    const detected = forceKind === 'image' || forceKind === 'video' ? forceKind : detectFileKind(file);
    const folder =
      detected === 'image'
        ? 'photos'
        : detected === 'video'
        ? 'videos'
        : detected === 'audio'
        ? 'audio'
        : 'files';
    const res = await uploadStudyAsset(file, folder, setUploadPct);
    if (detected === 'image') {
      setImageUrl(res.url);
    } else if (detected === 'video') {
      setVideoUrl(res.url);
    } else {
      setPdfUrl(res.url);
      setPdfName(res.name);
    }
  }

  async function handlePdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPdf(true);
    setUploadPct(0);
    setFormError('');
    try {
      await uploadAndAssignFile(file);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ফাইল আপলোড হয়নি।');
    } finally {
      setUploadingPdf(false);
      setUploadPct(0);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  }

  async function handleAnyFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAny(true);
    setUploadPct(0);
    setFormError('');
    try {
      await uploadAndAssignFile(file);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ফাইল আপলোড হয়নি।');
    } finally {
      setUploadingAny(false);
      setUploadPct(0);
      if (anyFileInputRef.current) anyFileInputRef.current.value = '';
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setUploadPct(0);
    setFormError('');
    try {
      await uploadAndAssignFile(file, 'image');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ছবি আপলোড হয়নি।');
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
    setFormError('');
    try {
      await uploadAndAssignFile(file, 'video');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ভিডিও আপলোড হয়নি।');
    } finally {
      setUploadingVideo(false);
      setUploadPct(0);
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    const cleanTitle = title.trim().slice(0, FIELD_LIMITS.SUGGESTION_TITLE_MAX);
    const cleanContent = content.trim().slice(0, FIELD_LIMITS.SUGGESTION_CONTENT_MAX);
    if (cleanTitle.length < FIELD_LIMITS.SUGGESTION_TITLE_MIN) {
      setFormError('শিরোনাম অন্তত ৩ অক্ষরের হতে হবে।');
      return;
    }
    const hasAttachment = Boolean(
      pdfUrl.trim() || imageUrl.trim() || videoUrl.trim() || extraLink.trim()
    );
    if (!hasAttachment && !cleanContent) {
      setFormError('নোটের লেখা লিখো অথবা ফোন থেকে যেকোনো ফাইল/ছবি/ভিডিও/অডিও যোগ করো।');
      return;
    }
    if (pdfUrl.trim() && !isSafeHttpUrl(pdfUrl)) {
      setFormError('সঠিক PDF বা Google Drive লিংক দাও।');
      return;
    }
    if (imageUrl.trim() && !isSafeHttpUrl(imageUrl)) {
      setFormError('সঠিক ছবির লিংক দাও।');
      return;
    }
    if (videoUrl.trim() && !isSafeHttpUrl(videoUrl)) {
      setFormError('সঠিক YouTube লিংক দাও।');
      return;
    }
    if (extraLink.trim() && !isSafeHttpUrl(extraLink)) {
      setFormError('সঠিক অতিরিক্ত লিংক দাও।');
      return;
    }

    setSaving(true);
    setFormError('');
    const id = generateSafeId('sug');
    const authorName = (profile?.displayName || user.displayName || 'Student').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX);
    const authorClass = CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি';

    const attach = {
      pdfUrl: pdfUrl.trim().slice(0, 1000),
      pdfName: pdfName.trim().slice(0, 140),
      imageUrl: imageUrl.trim().slice(0, 1000),
      videoUrl: videoUrl.trim().slice(0, 1000),
      extraLink: extraLink.trim().slice(0, 1000),
      extraLinkLabel: extraLinkLabel.trim().slice(0, 80),
    };

    const targetVisibility: 'group' | 'private' = isAdmin ? noteVisibility : 'private';

    try {
      await setDoc(doc(db, 'suggestions', id), {
        id,
        authorId: user.uid,
        authorName,
        authorClass,
        title: cleanTitle,
        subject: subject.slice(0, FIELD_LIMITS.SUBJECT_MAX),
        studentClass,
        category,
        chapter: chapter.trim().slice(0, FIELD_LIMITS.SUGGESTION_CHAPTER_MAX),
        content: cleanContent,
        ...attach,
        upvotesCount: 0,
        pinned: false,
        visibility: targetVisibility,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const created: Suggestion = {
        id,
        authorId: user.uid,
        authorName,
        authorClass,
        title: cleanTitle,
        subject,
        studentClass,
        category,
        chapter: chapter.trim(),
        content: cleanContent,
        ...attach,
        upvotesCount: 0,
        pinned: false,
        visibility: targetVisibility,
        createdAt: { seconds: Math.floor(Date.now() / 1000) },
      };

      setSuggestions((prev) => [created, ...prev]);
      setTitle('');
      setChapter('');
      setContent('');
      setPdfUrl('');
      setPdfName('');
      setImageUrl('');
      setVideoUrl('');
      setExtraLink('');
      setExtraLinkLabel('');
      setShowCreate(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `suggestions/${id}`);
    } finally {
      setSaving(false);
    }
  }

  const selectedIsLocalUpload = Boolean(selected && isLocalServerUploadUrl(selected.pdfUrl));
  const selectedIsAudio = Boolean(selected && !selectedIsLocalUpload && isAudioUrl(selected.pdfUrl));
  const selectedIsDrive = Boolean(selected && !selectedIsAudio && isGoogleDriveUrl(selected.pdfUrl));
  const selectedIsDirectPdf = Boolean(
    selected && !selectedIsAudio && !selectedIsDrive && isPdfUrl(selected.pdfUrl, selected.pdfName)
  );
  const selectedPdfEmbed = selected && !selectedIsAudio ? toPdfViewerUrl(selected.pdfUrl) : null;
  const selectedOpenUrl = selected
    ? selectedIsDrive
      ? toDriveViewUrl(selected.pdfUrl) || selected.pdfUrl
      : selected.pdfUrl
    : '';
  const selectedDownloadUrl = selected ? toDownloadUrl(selected.pdfUrl) : '';
  const selectedYoutubeEmbed = selected ? toYouTubeEmbedUrl(selected.videoUrl) : null;
  const anyUploading = uploadingPdf || uploadingPhoto || uploadingVideo || uploadingAny;
  const hasCreateAttachment = Boolean(pdfUrl.trim() || imageUrl.trim() || videoUrl.trim() || extraLink.trim());

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-5 sm:space-y-8 pb-16 md:pb-12">
      {/* Banner Header */}
      <section className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden items-stretch">
        <div className="lg:col-span-7 p-4 sm:p-8 flex flex-col justify-center space-y-4">
          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
            SSC Success Point Family · সাজেশন, PDF ও স্টাডি লাইব্রেরি
          </p>
          <h1 className="font-display text-2xl sm:text-4xl font-bold text-slate-900 dark:text-slate-50 leading-tight">
            সাজেশন, PDF, ছবি ও বিবরণ হাব
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
            প্রতিটি বিষয়ের পূর্ণাঙ্গ সাজেশন, বিস্তারিত বিবরণ, PDF বই/শিট, হাতে লেখা খাতার ছবি, ভিডিও ক্লাস ও সূত্রাবলি একসাথে দেখো এবং পছন্দের সাজেশন সেভ করে রাখো।
          </p>
          <div className="pt-1">
            {user ? (
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                {isAdmin ? 'নতুন সাজেশন / PDF / ছবি যোগ করো' : 'আমার ব্যক্তিগত সাজেশন যোগ করো'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <LogIn className="h-4 w-4" />
                সব সাজেশন ও PDF দেখতে লগইন করো
              </button>
            )}
          </div>
        </div>
        <div className="lg:col-span-5 h-52 lg:h-auto overflow-hidden bg-slate-100 dark:bg-slate-800">
          <SafeImage
            src={ASSETS.suggestionsLibrary}
            alt="সাজেশন ও গণিতের নোটবুক"
            fallbackTitle="সাজেশন ও PDF লাইব্রেরি"
            className="h-full w-full object-cover"
          />
        </div>
      </section>

      {!user ? (
        <section className="space-y-4">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            নমুনা সাজেশনসমূহ (লগইন করে পুরো লাইব্রেরি ও PDF অ্যাক্সেস করো)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PREVIEW_SUGGESTIONS.map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2.5"
              >
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {item.studentClass} · {item.subject} · {item.category}
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {item.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.excerpt}
                </p>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <>
          {/* Filter & Search Bar */}
          <section className="space-y-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto no-scrollbar scroll-touch w-full">
              {(['All', 'Mine', 'Saved', ...SUGGESTION_CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat === 'All'
                    ? 'সব সাজেশন'
                    : cat === 'Mine'
                    ? `আমার নোট (${privateCount})`
                    : cat === 'Saved'
                    ? `সেভ করা (${bookmarkedIds.size})`
                    : CATEGORY_LABELS_BN[cat]}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value as SuggestionClassFilter)}
                  className="flex-1 min-w-[130px] sm:flex-none rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-semibold text-slate-800 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
                >
                  {SUGGESTION_CLASS_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {CLASS_LABELS_BN[c]}
                    </option>
                  ))}
                </select>

                <select
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="flex-1 min-w-[150px] sm:flex-none sm:max-w-[240px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs font-semibold text-slate-800 dark:text-slate-200 focus:border-teal-600 focus:outline-none"
                >
                  <option value="All">সব বিষয় / বই ({SUBJECTS.length})</option>
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative w-full sm:w-72 md:w-80 shrink-0">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="বিষয়, PDF বা অধ্যায় খুঁজো..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            </div>
          </section>

          {/* Suggestions Grid */}
          {loading ? (
            <p className="py-12 text-center text-sm text-slate-500">সাজেশন লোড হচ্ছে...</p>
          ) : filtered.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
              <p className="font-bold text-slate-900 dark:text-slate-100">
                {categoryFilter === 'Saved'
                  ? 'তুমি এখনো কোনো নোট সেভ করোনি।'
                  : categoryFilter === 'Mine'
                  ? 'তুমি এখনো কোনো ব্যক্তিগত নোট লেখোনি।'
                  : 'এখনো এই ফিল্টারে কোনো নোট বা সাজেশন নেই।'}
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {categoryFilter === 'Saved'
                  ? 'পছন্দের যেকোনো সাজেশন বা PDF-এ বুকমার্ক আইকনে ক্লিক করলেই এখানে সেভ হয়ে থাকবে।'
                  : categoryFilter === 'Mine'
                  ? 'তোমার তৈরি করা ব্যক্তিগত নোট, PDF ও ছবি শুধু তুমি নিজেই দেখতে পাবে।'
                  : 'ওনার ও অ্যাডমিনরা নতুন সাজেশন প্রকাশ করলে এখানে সবাই দেখতে পাবে।'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filtered.map((item) => {
                const isUpvoted = upvotedIds.has(item.id);
                const isSaved = bookmarkedIds.has(item.id);
                return (
                  <article
                    key={item.id}
                    className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-teal-600 dark:hover:border-teal-500 transition-colors"
                  >
                    {item.imageUrl && isSafeHttpUrl(item.imageUrl) && (
                      <button
                        type="button"
                        onClick={() => setSelected(item)}
                        className="h-40 w-full overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer"
                      >
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </button>
                    )}

                    <div className="p-5 flex-1 flex flex-col">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1 flex-wrap">
                        {item.visibility === 'private' && (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                            <Lock className="h-3 w-3" /> শুধু তোমার ·
                          </span>
                        )}
                        {item.pinned && item.visibility === 'group' ? 'পিন করা · ' : ''}
                        {CLASS_LABELS_BN[item.studentClass] || item.studentClass} ·{' '}
                        {CATEGORY_LABELS_BN[item.category]}
                        {item.pdfUrl
                          ? isAudioUrl(item.pdfUrl)
                            ? ' · অডিও'
                            : ` · ${getFileExtLabel(item.pdfUrl, item.pdfName)}`
                          : ''}
                        {item.videoUrl ? ' · ভিডিও' : ''}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSelected(item)}
                        className="text-left space-y-1.5 flex-1 cursor-pointer"
                      >
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                          {item.title}
                        </h3>
                        <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                          {item.subject}
                          {item.chapter ? ` · ${item.chapter}` : ''}
                        </p>
                        <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed pt-1">
                          {item.content.trim()
                            ? item.content.replace(/[#*_`]/g, '')
                            : item.pdfName
                            ? `সংযুক্ত ফাইল: ${item.pdfName}`
                            : item.videoUrl
                            ? 'সংযুক্ত ভিডিও ক্লাস'
                            : item.imageUrl
                            ? 'সংযুক্ত ছবি / নোট ফটো'
                            : 'সংযুক্ত রিসোর্স'}
                        </p>
                      </button>

                      <div className="mt-5 pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {item.authorName}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleToggleBookmark(item)}
                            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                              isSaved
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                                : 'text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                            title={isSaved ? 'সেভ তালিকা থেকে সরাও' : 'সেভ করে রাখো'}
                            aria-label="সেভ করো"
                          >
                            <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
                          </button>

                          {item.visibility === 'group' ? (
                            <button
                              type="button"
                              onClick={() => void handleToggleUpvote(item)}
                              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                isUpvoted
                                  ? 'bg-teal-700 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                              <span className="font-mono-num">{item.upvotesCount}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleDelete(item)}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="মুছে ফেলো"
                              aria-label="মুছে ফেলো"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {isAdmin && item.visibility === 'group' && (
                            <button
                              type="button"
                              onClick={() => void handleTogglePin(item)}
                              className={`p-1.5 rounded-md cursor-pointer ${
                                item.pinned
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-400 hover:text-slate-700'
                              }`}
                              title={item.pinned ? 'আনপিন করো' : 'পিন করো'}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Full Markdown + PDF + Photo + Video Viewer Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-pop-in w-full max-w-3xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 sm:py-4 shrink-0">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {CLASS_LABELS_BN[selected.studentClass] || selected.studentClass} ·{' '}
                  {selected.subject} · {CATEGORY_LABELS_BN[selected.category]}
                </p>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {selected.title}
                </h2>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {selected.visibility === 'private'
                    ? 'ব্যক্তিগত নোট — শুধু তুমি নিজেই দেখতে পাও'
                    : `পোস্ট করেছেন: ${selected.authorName} (সবার জন্য)`}{' '}
                  · {formatTimestampBn(selected.createdAt)}
                </p>
                {(selected.authorId === user?.uid || isAdmin) && (
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      বিষয় পরিবর্তন:
                    </label>
                    <select
                      value={selected.subject}
                      disabled={updatingSubject}
                      onChange={(e) => void handleQuickUpdateSubject(e.target.value)}
                      className="max-w-[230px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-base sm:text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-600 focus:outline-none disabled:opacity-60"
                    >
                      {!SUBJECTS.includes(selected.subject) && (
                        <option value={selected.subject}>{selected.subject}</option>
                      )}
                      {SUBJECTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setEditTitleInput(selected.title);
                        setEditDescInput(selected.content);
                        setDetailsError('');
                        setEditingDetails((v) => !v);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100 cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      {editingDetails ? 'বন্ধ করো' : 'বিবরণ লিখো / এডিট'}
                    </button>
                    {subjectSavedToast && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                        <Check className="h-3 w-3" /> আপডেট হয়েছে
                      </span>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="বন্ধ করো"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto scroll-touch px-4 sm:px-6 py-4 sm:py-5 space-y-5 sm:space-y-6">
              {/* Suggestion Photo */}
              {selected.imageUrl && isSafeHttpUrl(selected.imageUrl) && (
                <div className="space-y-2">
                  <img
                    src={selected.imageUrl}
                    alt={selected.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-96 object-contain rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                  />
                  <a
                    href={selected.imageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    ছবিটি পূর্ণ আকারে দেখো / ডাউনলোড করো
                  </a>
                </div>
              )}

              {/* Attached Audio / PDF / Any Study File Box + Preview */}
              {selected.pdfUrl && isSafeHttpUrl(selected.pdfUrl) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {selectedIsAudio ? (
                        <Headphones className="h-5 w-5 text-teal-700 dark:text-teal-400 shrink-0" />
                      ) : (
                        <span className="inline-flex h-8 min-w-10 items-center justify-center rounded-md bg-teal-100 dark:bg-teal-950 px-1.5 text-[10px] font-bold text-teal-800 dark:text-teal-300 shrink-0">
                          {getFileExtLabel(selected.pdfUrl, selected.pdfName)}
                        </span>
                      )}
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {selected.pdfName || (selectedIsAudio ? 'সংযুক্ত অডিও / ভয়েস নোট' : 'সংযুক্ত নোট ফাইল')}
                      </span>
                    </div>
                    {!selectedIsLocalUpload && (
                      <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
                        <a
                          href={selectedOpenUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          পূর্ণ স্ক্রিনে পড়ো
                        </a>
                        <a
                          href={selectedDownloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          download={selectedIsDrive ? undefined : selected.pdfName || true}
                          className="flex-1 sm:flex-none justify-center inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          ডাউনলোড করো
                        </a>
                      </div>
                    )}
                  </div>

                  {selectedIsLocalUpload ? (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-3.5 sm:p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200 leading-relaxed space-y-3">
                      <div className="space-y-1">
                        <p className="font-bold">এই পুরোনো ফাইলটি নতুন হোস্টিংয়ে এখনো আপলোড হয়নি</p>
                        <p className="text-xs leading-relaxed">
                          এক ক্লিকেই নিচ থেকে ফোন থেকে সরাসরি PDF/ফাইলটি আপলোড করে দাও — এরপর সবাই যেকোনো ব্রাউজারে পড়তে ও ডাউনলোড করতে পারবে।
                        </p>
                      </div>
                      {(selected.authorId === user?.uid || isAdmin) && (
                        <div className="space-y-3 pt-2 border-t border-amber-200/80 dark:border-amber-800/60">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              ref={replaceFileInputRef}
                              type="file"
                              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.csv,.epub,.zip,.mp3,.m4a,.wav,.ogg,application/pdf,audio/*"
                              onChange={handleReplacePdfFileUpload}
                              className="hidden"
                            />
                            <button
                              type="button"
                              disabled={replaceUploadingFile || replacingPdf}
                              onClick={() => replaceFileInputRef.current?.click()}
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                            >
                              <Upload className="h-3.5 w-3.5" />
                              {replaceUploadingFile
                                ? `আপলোড হচ্ছে... ${replaceUploadPct}%`
                                : 'ফোন থেকে PDF / ফাইল আপলোড করো'}
                            </button>
                          </div>
                          <form onSubmit={handleReplacePdfLink} className="space-y-1.5">
                            <label className="block text-[11px] font-medium opacity-90">
                              অথবা চাইলে Google Drive / https:// লিংক বসাও:
                            </label>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="url"
                                required
                                value={replacePdfInput}
                                onChange={(e) => setReplacePdfInput(e.target.value)}
                                placeholder="https://drive.google.com/file/d/.../view"
                                className="flex-1 min-w-0 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={replacingPdf || replaceUploadingFile}
                                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/60 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                              >
                                <Check className="h-3.5 w-3.5" />
                                {replacingPdf ? 'সেভ হচ্ছে...' : 'লিংক সেভ করো'}
                              </button>
                            </div>
                          </form>
                          {replacePdfError && (
                            <p className="text-xs font-medium text-rose-700 dark:text-rose-400">{replacePdfError}</p>
                          )}
                        </div>
                      )}
                    </div>
                  ) : selectedIsAudio ? (
                    <audio
                      src={selected.pdfUrl}
                      controls
                      preload="metadata"
                      className="w-full"
                    />
                  ) : selectedIsDirectPdf && !showFallbackFrame ? (
                    <PdfCanvasViewer
                      url={selected.pdfUrl}
                      fileName={selected.pdfName}
                      onTryFallbackViewer={selectedPdfEmbed ? () => setShowFallbackFrame(true) : undefined}
                    />
                  ) : selectedIsDrive && selectedPdfEmbed ? (
                    <div className="space-y-2">
                      <iframe
                        src={selectedPdfEmbed}
                        title={selected.pdfName || selected.title}
                        className="w-full h-96 sm:h-[460px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Brave বা কোনো ব্রাউজারে প্রিভিউ ব্লক দেখালে উপরের &ldquo;পূর্ণ স্ক্রিনে পড়ো&rdquo; বা &ldquo;ডাউনলোড করো&rdquo; বাটনে ট্যাপ করো।
                      </p>
                    </div>
                  ) : selectedPdfEmbed && showFallbackFrame ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => setShowFallbackFrame(false)}
                          className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          অ্যাপের PDF রিডারে ফিরে যাও
                        </button>
                      </div>
                      <iframe
                        src={selectedPdfEmbed}
                        title={selected.pdfName || selected.title}
                        className="w-full h-96 sm:h-[460px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        প্রিভিউ ব্লক দেখালে উপরের &ldquo;পূর্ণ স্ক্রিনে পড়ো&rdquo; বা &ldquo;ডাউনলোড করো&rdquo; বাটনে ট্যাপ করো।
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      এই {getFileExtLabel(selected.pdfUrl, selected.pdfName)} ফাইলটি দেখতে বা সেভ করতে উপরের ডাউনলোড বাটনে ট্যাপ করো।
                    </p>
                  )}
                </div>
              )}

              {/* Direct Uploaded Video or YouTube Embed */}
              {selected.videoUrl && isDirectVideoUrl(selected.videoUrl) ? (
                <div className="w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-black">
                  <video
                    src={selected.videoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-[420px] bg-black"
                  />
                </div>
              ) : selectedYoutubeEmbed ? (
                <div className="aspect-video w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-black">
                  <iframe
                    src={selectedYoutubeEmbed}
                    title={selected.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full"
                  />
                </div>
              ) : null}

              {/* Main Description / Prose (editable inline by author/admin) */}
              {editingDetails && (selected.authorId === user?.uid || isAdmin) ? (
                <form
                  onSubmit={handleSaveDetails}
                  className="rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/50 dark:bg-teal-950/30 p-3.5 sm:p-4 space-y-3"
                >
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      শিরোনাম
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={FIELD_LIMITS.SUGGESTION_TITLE_MAX}
                      value={editTitleInput}
                      onChange={(e) => setEditTitleInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      বিস্তারিত বিবরণ (Description)
                    </label>
                    <textarea
                      rows={4}
                      maxLength={FIELD_LIMITS.SUGGESTION_CONTENT_MAX}
                      value={editDescInput}
                      onChange={(e) => setEditDescInput(e.target.value)}
                      placeholder="এই সাজেশন বা PDF-এ কী কী আছে, কীভাবে পড়লে বেশি কাজে লাগবে — এখানে সুন্দর করে লেখো..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-sm leading-relaxed focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  {detailsError && (
                    <p className="text-xs font-medium text-rose-700 dark:text-rose-400">{detailsError}</p>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingDetails(false)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      বাতিল
                    </button>
                    <button
                      type="submit"
                      disabled={savingDetails}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {savingDetails ? 'সেভ হচ্ছে...' : 'পরিবর্তন সেভ করো'}
                    </button>
                  </div>
                </form>
              ) : selected.content.trim() ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1.5">
                  <p className="text-xs font-bold text-teal-800 dark:text-teal-300">বিবরণ</p>
                  <div className="study-prose text-slate-800 dark:text-slate-100">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{selected.content}</ReactMarkdown>
                  </div>
                </div>
              ) : null}

              {/* Extra Link */}
              {selected.extraLink && isSafeHttpUrl(selected.extraLink) && (
                <a
                  href={selected.extraLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg border border-teal-700/40 bg-teal-50/70 dark:bg-teal-950/40 px-4 py-2.5 text-sm font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-100"
                >
                  <Link2 className="h-4 w-4" />
                  {selected.extraLinkLabel || 'অতিরিক্ত রিসোর্স লিংক খোলো'}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 pb-safe bg-slate-50 dark:bg-slate-800/40 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleBookmark(selected)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                    bookmarkedIds.has(selected.id)
                      ? 'bg-amber-600 text-white'
                      : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <Bookmark className={`h-3.5 w-3.5 ${bookmarkedIds.has(selected.id) ? 'fill-current' : ''}`} />
                  {bookmarkedIds.has(selected.id) ? 'সেভ করা আছে' : 'সেভ করো'}
                </button>
                {selected.visibility === 'group' && (
                  <button
                    type="button"
                    onClick={() => void handleToggleUpvote(selected)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                      upvotedIds.has(selected.id)
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    উপকারী ({selected.upvotesCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(`${selected.title}\n\n${selected.content}`);
                    setCopiedId(selected.id);
                    window.setTimeout(() => setCopiedId(''), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedId === selected.id ? 'কপি হয়েছে' : 'কপি করো'}
                </button>
              </div>
              {(selected.authorId === user?.uid || isAdmin) && (
                <button
                  type="button"
                  onClick={() => void handleDelete(selected)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  মুছে ফেলো
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Suggestion / PDF / Photo Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-pop-in w-full max-w-2xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 sm:py-4 shrink-0">
              <div className="min-w-0 pr-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  {isAdmin ? 'নতুন সাজেশন / নোট / PDF প্রকাশ করো' : 'আমার ব্যক্তিগত নোট / PDF / ছবি সেভ করো'}
                </h2>
                {!isAdmin && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5 flex items-center gap-1">
                    <Lock className="h-3 w-3 shrink-0" />
                    এই নোটটি শুধু তুমি নিজেই দেখতে পাবে। সবার জন্য সাজেশন শুধুমাত্র ওনার ও অ্যাডমিন প্রকাশ করেন।
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="বন্ধ করো"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="flex-1 min-h-0 overflow-y-auto scroll-touch p-4 sm:p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  দ্রুত শুরু করতে বিষয়ের টেমপ্লেট বেছে নাও (ঐচ্ছিক)
                </label>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const tpl = SUBJECT_NOTE_TEMPLATES.find((t) => t.id === e.target.value);
                    if (!tpl) return;
                    setSubject(tpl.subject);
                    setStudentClass(tpl.studentClass);
                    setCategory(tpl.category);
                    if (!title.trim()) setTitle(tpl.titlePlaceholder);
                    if (!chapter.trim()) setChapter(tpl.chapterPlaceholder);
                    setContent(tpl.bodyTemplate);
                  }}
                  className="w-full rounded-lg border border-teal-600/40 bg-teal-50/50 dark:bg-teal-950/40 px-3 py-2 text-base sm:text-xs font-semibold text-teal-900 dark:text-teal-200 focus:border-teal-600 focus:outline-none"
                >
                  <option value="">— যেকোনো বিষয়ের রেডিমেড টেমপ্লেট সিলেক্ট করো —</option>
                  {SUBJECT_NOTE_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.subject} ({CATEGORY_LABELS_BN[tpl.category]})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  শিরোনাম
                </label>
                <input
                  type="text"
                  required
                  minLength={FIELD_LIMITS.SUGGESTION_TITLE_MIN}
                  maxLength={FIELD_LIMITS.SUGGESTION_TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="যেমন: SSC গণিত অধ্যায় ৯ ত্রিকোণমিতি ফাইনাল সাজেশন"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={studentClass}
                  onChange={(e) => setStudentClass(e.target.value as SuggestionClassFilter)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm"
                >
                  {SUGGESTION_CLASS_OPTIONS.map((c) => (
                    <option key={c} value={c}>{CLASS_LABELS_BN[c]}</option>
                  ))}
                </select>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SuggestionCategory)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-base sm:text-sm"
                >
                  {SUGGESTION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{CATEGORY_LABELS_BN[c]}</option>
                  ))}
                </select>
              </div>

              <input
                type="text"
                maxLength={FIELD_LIMITS.SUGGESTION_CHAPTER_MAX}
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="অধ্যায় বা টপিক (ঐচ্ছিক)"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-base sm:text-sm focus:border-teal-600 focus:outline-none"
              />

              {/* Attachments Box — Any Safe Phone Upload + Links */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    ফোন থেকে যেকোনো ফাইল যোগ করো (ছবি, ভিডিও, অডিও/ভয়েস, PDF, DOC, PPT, XLS, TXT, MD, CSV, EPUB, ZIP)
                  </p>
                  <input
                    ref={anyFileInputRef}
                    type="file"
                    onChange={handleAnyFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => anyFileInputRef.current?.click()}
                    disabled={anyUploading}
                    className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingAny ? `আপলোড ${uploadPct}%` : 'যেকোনো ফাইল যোগ করো (ফোন থেকে)'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                        <FileText className="h-3 w-3" /> PDF / অডিও / ডকুমেন্ট / ZIP
                      </span>
                      <input
                        ref={pdfInputRef}
                        type="file"
                        onChange={handlePdfUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => pdfInputRef.current?.click()}
                        disabled={anyUploading}
                        className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" /> {uploadingPdf ? `${uploadPct}%` : 'ফোন থেকে'}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={pdfUrl}
                        onChange={(e) => setPdfUrl(e.target.value)}
                        placeholder="https://drive.google.com/... বা ফাইল আপলোড করো"
                        className="flex-1 min-w-0 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-xs"
                      />
                      {pdfUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setPdfUrl('');
                            setPdfName('');
                          }}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          aria-label="ফাইল সরাও"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {pdfUrl && isGoogleDriveUrl(pdfUrl) ? (
                      <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                        ✓ Google Drive লিংক শনাক্ত হয়েছে — Netlify ও সব ব্রাউজারে চলবে!
                      </p>
                    ) : pdfUrl && isAudioUrl(pdfUrl) ? (
                      <audio src={pdfUrl} controls preload="metadata" className="w-full pt-1" />
                    ) : pdfUrl && !isAudioUrl(pdfUrl) && pdfName ? (
                      <p className="text-[11px] font-medium text-teal-700 dark:text-teal-400 truncate">
                        সংযুক্ত ({getFileExtLabel(pdfUrl, pdfName)}): {pdfName}
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        সরাসরি &ldquo;ফোন থেকে&rdquo; বাটনে ট্যাপ করে যেকোনো PDF/ফাইল (২০ MB পর্যন্ত) আপলোড করো — অথবা Google Drive লিংক পেস্ট করো।
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                        <ImageIcon className="h-3 w-3" /> সাজেশন / খাতার ছবি
                      </span>
                      <input ref={photoInputRef} type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        disabled={anyUploading}
                        className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" /> {uploadingPhoto ? `${uploadPct}%` : 'ফোন থেকে'}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={imageUrl}
                        onChange={(e) => setImageUrl(e.target.value)}
                        placeholder="https://... বা ছবি আপলোড করো"
                        className="flex-1 min-w-0 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-xs"
                      />
                      {imageUrl && (
                        <button
                          type="button"
                          onClick={() => setImageUrl('')}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          aria-label="ছবি সরাও"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {imageUrl && isSafeHttpUrl(imageUrl) && (
                      <img
                        src={imageUrl}
                        alt="নোট ছবির প্রিভিউ"
                        referrerPolicy="no-referrer"
                        className="h-20 rounded-md border border-slate-200 dark:border-slate-700 object-cover mt-1"
                      />
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                        <Video className="h-3 w-3" /> ভিডিও / YouTube লিংক
                      </span>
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
                        disabled={anyUploading}
                        className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="h-3 w-3" /> {uploadingVideo ? `${uploadPct}%` : 'ফোন থেকে'}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                        placeholder="https://youtu.be/... বা ভিডিও আপলোড করো"
                        className="flex-1 min-w-0 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-xs"
                      />
                      {videoUrl && (
                        <button
                          type="button"
                          onClick={() => setVideoUrl('')}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          aria-label="ভিডিও সরাও"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {videoUrl && isDirectVideoUrl(videoUrl) && (
                      <video
                        src={videoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-32 rounded-md border border-slate-200 dark:border-slate-700 bg-black mt-1"
                      />
                    )}
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                      <Link2 className="h-3 w-3" /> অতিরিক্ত লিংক
                    </span>
                    <input
                      type="url"
                      value={extraLink}
                      onChange={(e) => setExtraLink(e.target.value)}
                      placeholder="https://..."
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-xs"
                    />
                  </div>
                </div>
                {anyUploading && (
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-[11px] font-semibold text-teal-700 dark:text-teal-400">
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
                  <label className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    বিস্তারিত বিবরণ (Description) {hasCreateAttachment ? '· ঐচ্ছিক' : ''}
                  </label>
                  <span className="text-[11px] font-mono-num text-slate-400">
                    {content.length}/{FIELD_LIMITS.SUGGESTION_CONTENT_MAX}
                  </span>
                </div>
                <textarea
                  required={!hasCreateAttachment}
                  rows={5}
                  maxLength={FIELD_LIMITS.SUGGESTION_CONTENT_MAX}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="এই সাজেশন বা PDF-এ কী কী টপিক আছে, কোন পরীক্ষার জন্য বেশি জরুরি বা কীভাবে পড়বে—সুন্দর করে বিস্তারিত লেখো..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-base sm:text-sm leading-relaxed focus:border-teal-600 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  ভালো বিবরণ লিখলে অন্য শিক্ষার্থীরা সহজেই বুঝতে পারবে সাজেশনটি কোন টপিক বা সমস্যার জন্য।
                </p>
              </div>

              {formError && (
                <p className="text-sm font-medium text-rose-700 dark:text-rose-400">{formError}</p>
              )}

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">কে দেখতে পাবে:</span>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="radio"
                      name="noteVisibility"
                      checked={noteVisibility === 'group'}
                      onChange={() => setNoteVisibility('group')}
                      className="accent-teal-700"
                    />
                    সবার জন্য (ওনার/অ্যাডমিন সাজেশন)
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="radio"
                      name="noteVisibility"
                      checked={noteVisibility === 'private'}
                      onChange={() => setNoteVisibility('private')}
                      className="accent-teal-700"
                    />
                    শুধু আমি (ব্যক্তিগত নোট)
                  </label>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2 pb-1 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving
                    ? 'সেভ হচ্ছে...'
                    : isAdmin && noteVisibility === 'group'
                    ? 'সবার জন্য প্রকাশ করো'
                    : 'ব্যক্তিগতভাবে সেভ করো'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
