import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Headphones,
  Heart,
  Image as ImageIcon,
  Link2,
  Loader2,
  LogIn,
  MessageCircle,
  Search,
  Send,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CLASS_LABELS_BN, SUBJECTS, formatTimestampBn } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { isSafePhotoUrl } from '../lib/imageCompress';
import {
  detectFileKind,
  getDownloadAttr,
  getFileExtLabel,
  isAudioUrl,
  isDirectVideoUrl,
  isGoogleDriveUrl,
  isImageUrl,
  isLocalServerUploadUrl,
  isPdfUrl,
  isSafeHttpUrl,
  toDownloadUrl,
  toDriveViewUrl,
  toPdfViewerUrl,
  toYouTubeEmbedUrl,
  uploadStudyAsset,
} from '../lib/storage';
import {
  FIELD_LIMITS,
  PostComment,
  PostLike,
  PostMediaType,
  SocialPost,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { useMemberDirectory } from './MemberDirectoryContext';
import { PdfCanvasViewer } from './PdfCanvasViewer';

type FeedFilter = 'all' | 'image' | 'video' | 'file' | 'mine';

interface FeedViewProps {
  onSelectProfile?: (uid: string) => void;
}

export function FeedView({ onSelectProfile }: FeedViewProps) {
  const { user, profile, authReady, isAdmin, signInWithGoogle } = useAuth();
  const { resolveMember } = useMemberDirectory();
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [animLikeId, setAnimLikeId] = useState('');
  const [filter, setFilter] = useState<FeedFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [zoomImageUrl, setZoomImageUrl] = useState('');
  const [activePdfPost, setActivePdfPost] = useState<SocialPost | null>(null);
  const [pdfFallbackFrame, setPdfFallbackFrame] = useState(false);

  // Composer state
  const [postText, setPostText] = useState('');
  const [postSubject, setPostSubject] = useState('');
  const [mediaType, setMediaType] = useState<PostMediaType>('none');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaName, setMediaName] = useState('');
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [posting, setPosting] = useState(false);

  // Comments state (one active expanded post at a time to keep Firestore reads low)
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  // Likes list modal (see who liked a post)
  const [likesModalPost, setLikesModalPost] = useState<SocialPost | null>(null);
  const [likesList, setLikesList] = useState<PostLike[]>([]);
  const [loadingLikes, setLoadingLikes] = useState(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Real-time feed stream
  useEffect(() => {
    if (!authReady || !user) {
      setPosts([]);
      return;
    }
    setLoading(true);
    const q = query(
      collection(db, 'posts'),
      where('visibility', '==', 'group'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as SocialPost);
        list.sort((a, b) => (b.createdAt?.seconds ?? Date.now() / 1000) - (a.createdAt?.seconds ?? Date.now() / 1000));
        setPosts(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'posts');
      }
    );
    return unsub;
  }, [authReady, user]);

  // Real-time comments for whichever post is expanded
  useEffect(() => {
    if (!openCommentsPostId || !authReady || !user) {
      setComments([]);
      return;
    }
    setLoadingComments(true);
    const q = query(
      collection(db, 'posts', openCommentsPostId, 'comments'),
      where('postId', '==', openCommentsPostId),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as PostComment);
        list.sort((a, b) => (a.createdAt?.seconds ?? Date.now() / 1000) - (b.createdAt?.seconds ?? Date.now() / 1000));
        setComments(list);
        setLoadingComments(false);
      },
      (error) => {
        setLoadingComments(false);
        handleFirestoreError(error, OperationType.LIST, `posts/${openCommentsPostId}/comments`);
      }
    );
    return unsub;
  }, [openCommentsPostId, authReady, user]);

  // Fetch current user's likes for visible posts once when posts load
  useEffect(() => {
    if (!user || posts.length === 0) return;
    let cancelled = false;
    async function loadMyLikes() {
      const next = new Set<string>();
      await Promise.all(
        posts.slice(0, 30).map(async (p) => {
          try {
            const snap = await getDocs(
              query(collection(db, 'posts', p.id, 'likes'), where('userId', '==', user!.uid), limit(1))
            );
            if (!snap.empty) next.add(p.id);
          } catch {
            // ignore
          }
        })
      );
      if (!cancelled) setLikedIds(next);
    }
    void loadMyLikes();
    return () => {
      cancelled = true;
    };
  }, [user, posts.length]);

  async function handleFilePick(
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'video' | 'file'
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploading(true);
    setUploadPct(5);
    setUploadError('');
    try {
      const resolvedKind = kind === 'file' ? detectFileKind(file) : kind;
      const folder =
        resolvedKind === 'image'
          ? 'photos'
          : resolvedKind === 'video'
          ? 'videos'
          : resolvedKind === 'audio'
          ? 'audio'
          : 'files';
      const uploaded = await uploadStudyAsset(file, folder, (pct) => setUploadPct(pct));
      setMediaType(resolvedKind);
      setMediaUrl(uploaded.url);
      setMediaName(uploaded.name);
      setShowLinkInput(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'ফাইল আপলোড করা যায়নি।');
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  }

  function clearMedia() {
    setMediaType('none');
    setMediaUrl('');
    setMediaName('');
    setUploadError('');
    setShowLinkInput(false);
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!user || posting || uploading) return;
    const cleanText = postText.trim().slice(0, FIELD_LIMITS.POST_TEXT_MAX);
    const cleanUrl = mediaUrl.trim();
    if (!cleanText && (!cleanUrl || mediaType === 'none')) return;
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      setUploadError('অনুগ্রহ করে সঠিক ফাইল বা https:// লিংক দাও।');
      return;
    }

    setPosting(true);
    setUploadError('');
    const postId = generateSafeId('post');
    const finalMediaType: PostMediaType = cleanUrl
      ? mediaType === 'none'
        ? toYouTubeEmbedUrl(cleanUrl) || isDirectVideoUrl(cleanUrl)
          ? 'video'
          : isAudioUrl(cleanUrl)
          ? 'audio'
          : isImageUrl(cleanUrl)
          ? 'image'
          : 'file'
        : mediaType
      : 'none';

    try {
      const payload: Record<string, unknown> = {
        id: postId,
        authorId: user.uid,
        authorName: (profile?.displayName || user.displayName || 'Student').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        authorPhoto: (profile?.photoURL || user.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        authorClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        text: cleanText,
        mediaType: finalMediaType,
        likesCount: 0,
        commentsCount: 0,
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (postSubject) payload.subject = postSubject.slice(0, FIELD_LIMITS.SUBJECT_MAX);
      if (cleanUrl) {
        payload.mediaUrl = cleanUrl.slice(0, 1000);
        if (mediaName) payload.mediaName = mediaName.slice(0, 140);
      }

      await setDoc(doc(db, 'posts', postId), payload);
      setPostText('');
      setPostSubject('');
      clearMedia();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
    } finally {
      setPosting(false);
    }
  }

  async function handleToggleLike(post: SocialPost) {
    if (!user) return;
    const isLiked = likedIds.has(post.id);
    setAnimLikeId(post.id);
    window.setTimeout(() => setAnimLikeId(''), 320);

    setLikedIds((prev) => {
      const next = new Set(prev);
      if (isLiked) next.delete(post.id);
      else next.add(post.id);
      return next;
    });

    const batch = writeBatch(db);
    const postRef = doc(db, 'posts', post.id);
    const likeRef = doc(db, 'posts', post.id, 'likes', user.uid);

    if (isLiked) {
      batch.delete(likeRef);
      batch.update(postRef, {
        likesCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(likeRef, {
        userId: user.uid,
        userName: (profile?.displayName || user.displayName || 'ফ্যামিলি মেম্বার').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        userPhoto: (profile?.photoURL || user.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        userClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        likesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (isLiked) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      handleFirestoreError(error, OperationType.UPDATE, `posts/${post.id}`);
    }
  }

  async function openLikesModal(post: SocialPost) {
    if (!user) return;
    setLikesModalPost(post);
    setLikesList([]);
    setLoadingLikes(true);
    try {
      const snap = await getDocs(query(collection(db, 'posts', post.id, 'likes'), limit(100)));
      const list = snap.docs.map((d) => d.data() as PostLike);
      list.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setLikesList(list);
    } catch (error) {
      console.error('Likes list load error:', error);
    } finally {
      setLoadingLikes(false);
    }
  }

  async function handleAddComment(e: React.FormEvent, post: SocialPost) {
    e.preventDefault();
    if (!user || sendingComment) return;
    const clean = commentText.trim().slice(0, FIELD_LIMITS.COMMENT_TEXT_MAX);
    if (!clean) return;
    setSendingComment(true);
    setCommentText('');

    const commentId = generateSafeId('cmt');
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'posts', post.id, 'comments', commentId), {
        id: commentId,
        postId: post.id,
        authorId: user.uid,
        authorName: (profile?.displayName || user.displayName || 'Student').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        authorPhoto: (profile?.photoURL || user.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        authorClass: CLASS_LABELS_BN[profile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        text: clean,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', post.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `posts/${post.id}/comments/${commentId}`);
    } finally {
      setSendingComment(false);
    }
  }

  async function handleDeletePost(post: SocialPost) {
    if (!user || (post.authorId !== user.uid && !isAdmin)) return;
    try {
      await deleteDoc(doc(db, 'posts', post.id));
      if (openCommentsPostId === post.id) setOpenCommentsPostId(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
    }
  }

  async function handleDeleteComment(post: SocialPost, comment: PostComment) {
    if (!user || (comment.authorId !== user.uid && !isAdmin)) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id, 'comments', comment.id));
      batch.update(doc(db, 'posts', post.id), {
        commentsCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}/comments/${comment.id}`);
    }
  }

  if (!authReady) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center text-sm text-slate-500">
        ফিড লোড হচ্ছে...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-400">
            <ImageIcon className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            কমিউনিটি পোস্ট ফিড
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            ফোন থেকে সরাসরি ছবি, ভিডিও, খাতার নোট বা PDF পোস্ট করো, বন্ধুদের পোস্টে লাইক ও কমেন্ট করো। যুক্ত হতে গুগল দিয়ে লগইন করো।
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-800 active:scale-95 transition-all cursor-pointer"
          >
            <LogIn className="h-4 w-4" />
            গুগল দিয়ে লগইন করো
          </button>
        </div>
      </div>
    );
  }

  const filteredPosts = posts.filter((p) => {
    if (filter === 'mine' && p.authorId !== user.uid) return false;
    if (filter === 'image' && p.mediaType !== 'image') return false;
    if (filter === 'video' && p.mediaType !== 'video') return false;
    if (filter === 'file' && p.mediaType !== 'file' && p.mediaType !== 'audio') return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return `${p.authorName} ${p.subject || ''} ${p.text} ${p.mediaName || ''}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="mx-auto max-w-2xl px-3 sm:px-4 py-4 sm:py-6 pb-16 md:pb-12 space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            কমিউনিটি ফিড
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ফোন থেকে ছবি, ভিডিও, নোট বা যেকোনো আপডেট শেয়ার করো
          </p>
        </div>
      </div>

      {/* Social Post Composer */}
      <form
        onSubmit={handleCreatePost}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs"
      >
        <div className="flex items-start gap-3">
          {(() => {
            const myPhoto = profile?.photoURL || user.photoURL || '';
            return myPhoto && isSafePhotoUrl(myPhoto) ? (
              <img
                src={myPhoto}
                alt={profile?.displayName || 'প্রোফাইল'}
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white shrink-0">
                {(profile?.displayName || user.displayName || 'S').slice(0, 1).toUpperCase()}
              </span>
            );
          })()}
          <textarea
            rows={2}
            maxLength={FIELD_LIMITS.POST_TEXT_MAX}
            value={postText}
            onChange={(e) => setPostText(e.target.value)}
            placeholder="কী শেয়ার করতে চাও? প্রশ্ন, নোটস, খাতার ছবি বা পড়ার অভিজ্ঞতা লেখো..."
            className="flex-1 min-w-0 resize-none rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
          />
        </div>

        {/* Upload progress */}
        {uploading && (
          <div className="space-y-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/50 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-teal-800 dark:text-teal-300">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ফোন থেকে আপলোড হচ্ছে...
              </span>
              <span className="font-mono-num">{uploadPct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-teal-200/70 dark:bg-teal-900 overflow-hidden">
              <div
                className="h-full bg-teal-700 dark:bg-teal-400 transition-all duration-150"
                style={{ width: `${uploadPct}%` }}
              />
            </div>
          </div>
        )}

        {uploadError && (
          <p className="text-xs font-medium text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 rounded-lg px-3 py-2">
            {uploadError}
          </p>
        )}

        {/* Attached media preview */}
        {mediaUrl && !uploading && (
          <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 overflow-hidden p-2">
            <button
              type="button"
              onClick={clearMedia}
              className="absolute top-2 right-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900 cursor-pointer"
              aria-label="মিডিয়া সরিয়ে ফেলো"
            >
              <X className="h-4 w-4" />
            </button>

            {mediaType === 'image' && isSafeHttpUrl(mediaUrl) && (
              <img
                src={mediaUrl}
                alt="প্রিভিউ"
                referrerPolicy="no-referrer"
                className="max-h-72 w-full rounded-lg object-contain bg-slate-900/5"
              />
            )}

            {mediaType === 'video' && isSafeHttpUrl(mediaUrl) && (
              toYouTubeEmbedUrl(mediaUrl) ? (
                <iframe
                  src={toYouTubeEmbedUrl(mediaUrl) || ''}
                  title="ভিডিও প্রিভিউ"
                  className="w-full aspect-video rounded-lg"
                  allowFullScreen
                />
              ) : (
                <video
                  src={mediaUrl}
                  controls
                  playsInline
                  className="max-h-72 w-full rounded-lg bg-black"
                />
              )
            )}

            {mediaType === 'audio' && isSafeHttpUrl(mediaUrl) && (
              <div className="space-y-2 px-2 py-2 pr-10">
                <div className="flex items-center gap-2 min-w-0">
                  <Headphones className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {mediaName || 'অডিও / ভয়েস নোট'}
                  </p>
                </div>
                <audio src={mediaUrl} controls preload="metadata" className="w-full" />
              </div>
            )}

            {mediaType === 'file' && (
              <div className="flex items-center gap-3 px-2 py-2 pr-10">
                <span className="flex h-10 min-w-10 px-1.5 items-center justify-center rounded-lg bg-teal-100 dark:bg-teal-950 text-[10px] font-bold text-teal-800 dark:text-teal-300 shrink-0">
                  {getFileExtLabel(mediaUrl, mediaName)}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {mediaName || 'সংযুক্ত নোট ফাইল'}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{mediaUrl}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Optional external link input */}
        {showLinkInput && !mediaUrl && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5">
            <select
              value={mediaType}
              onChange={(e) => setMediaType(e.target.value as PostMediaType)}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-2 text-base sm:text-xs font-semibold"
            >
              <option value="image">ছবির লিংক</option>
              <option value="video">YouTube / ভিডিও লিংক</option>
              <option value="audio">অডিও / ভয়েস লিংক</option>
              <option value="file">PDF / Drive লিংক</option>
            </select>
            <input
              type="url"
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder="https://... লিংক পেস্ট করো"
              className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs"
            />
          </div>
        )}

        {/* Hidden phone file pickers */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handleFilePick(e, 'image')}
          className="hidden"
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          onChange={(e) => void handleFilePick(e, 'video')}
          className="hidden"
        />
        <input
          ref={fileInputRef}
          type="file"
          onChange={(e) => void handleFilePick(e, 'file')}
          className="hidden"
        />

        {/* Composer Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar scroll-touch max-w-full">
            <button
              type="button"
              disabled={uploading}
              onClick={() => imageInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2 sm:px-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              title="ফোন থেকে ছবি আপলোড"
            >
              <ImageIcon className="h-4 w-4" />
              ছবি
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => videoInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2 sm:px-2.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              title="ফোন থেকে ভিডিও আপলোড"
            >
              <Video className="h-4 w-4" />
              ভিডিও
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2 sm:px-2.5 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              title="ফোন থেকে যেকোনো ফাইল (PDF, অডিও, DOC, PPT, ZIP ইত্যাদি)"
            >
              <Upload className="h-4 w-4" />
              যেকোনো ফাইল
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                setShowLinkInput((v) => !v);
                if (!showLinkInput && mediaType === 'none') setMediaType('video');
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2 sm:px-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              title="লিংক যুক্ত করো"
            >
              <Link2 className="h-4 w-4" />
              লিংক
            </button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <select
              value={postSubject}
              onChange={(e) => setPostSubject(e.target.value)}
              aria-label="বিষয় ট্যাগ"
              className="max-w-[170px] flex-1 sm:flex-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-base sm:text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="">বিষয় (ঐচ্ছিক)</option>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={(!postText.trim() && !mediaUrl.trim()) || posting || uploading}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="h-4 w-4" />
              {posting ? 'পোস্ট হচ্ছে...' : 'পোস্ট'}
            </button>
          </div>
        </div>
      </form>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto no-scrollbar scroll-touch">
          {(
            [
              ['all', 'সব পোস্ট'],
              ['image', 'ছবি'],
              ['video', 'ভিডিও'],
              ['file', 'ফাইল/নোট'],
              ['mine', 'আমার পোস্ট'],
            ] as Array<[FeedFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                filter === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="পোস্ট খুঁজো..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-9 pr-3 py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Feed Stream */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          পোস্ট লোড হচ্ছে...
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <p className="font-bold text-slate-800 dark:text-slate-100">এখনো কোনো পোস্ট নেই</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            প্রথম পোস্টটি তুমিই করো—ফোন থেকে খাতার ছবি, ভিডিও বা ছোট নোট শেয়ার করে দাও!
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => {
            const isLiked = likedIds.has(post.id);
            const canDelete = post.authorId === user.uid || isAdmin;
            const ytEmbed = post.mediaType === 'video' ? toYouTubeEmbedUrl(post.mediaUrl) : null;
            const commentsOpen = openCommentsPostId === post.id;
            const author = resolveMember(post.authorId, post.authorName, post.authorPhoto);

            return (
              <article
                key={post.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs"
              >
                {/* Post Header */}
                <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2.5">
                  <button
                    type="button"
                    onClick={() => onSelectProfile?.(post.authorId)}
                    className="flex items-center gap-3 min-w-0 text-left hover:opacity-85 transition-opacity cursor-pointer"
                  >
                    {author.photoURL && isSafePhotoUrl(author.photoURL) ? (
                      <img
                        src={author.photoURL}
                        alt={author.displayName}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-sm font-bold text-slate-700 dark:text-slate-100 shrink-0">
                        {author.displayName.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {author.displayName}
                        {author.username ? (
                          <span className="ml-1.5 text-[11px] font-medium text-teal-700 dark:text-teal-400">
                            @{author.username}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {post.authorClass || 'সদস্য'}
                        {post.subject ? ` · ${post.subject}` : ''} · {formatTimestampBn(post.createdAt)}
                      </p>
                    </div>
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleDeletePost(post)}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                      title="পোস্ট মুছো"
                      aria-label="পোস্ট মুছো"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Post Text */}
                {post.text && (
                  <p className="px-4 pb-3 text-[15px] sm:text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                    {post.text}
                  </p>
                )}

                {/* Post Media */}
                {post.mediaUrl && isSafeHttpUrl(post.mediaUrl) && (
                  <div className="bg-slate-50 dark:bg-slate-950 border-y border-slate-100 dark:border-slate-800">
                    {post.mediaType === 'image' && (
                      <button
                        type="button"
                        onClick={() => setZoomImageUrl(post.mediaUrl || '')}
                        className="block w-full cursor-zoom-in"
                      >
                        <img
                          src={post.mediaUrl}
                          alt={post.mediaName || 'পোস্টের ছবি'}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-[480px] object-contain mx-auto"
                        />
                      </button>
                    )}

                    {post.mediaType === 'video' &&
                      (ytEmbed ? (
                        <iframe
                          src={ytEmbed}
                          title={post.mediaName || 'ভিডিও'}
                          className="w-full aspect-video"
                          allowFullScreen
                        />
                      ) : (
                        <video
                          src={post.mediaUrl}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-[460px] bg-black"
                        />
                      ))}

                    {(post.mediaType === 'audio' || (post.mediaType === 'file' && isAudioUrl(post.mediaUrl))) && (
                      <div className="px-4 py-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Headphones className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {post.mediaName || 'অডিও / ভয়েস নোট'}
                            </p>
                          </div>
                          <a
                            href={toDownloadUrl(post.mediaUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={getDownloadAttr(post.mediaUrl, post.mediaName)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600 shrink-0"
                          >
                            <Download className="h-3 w-3" />
                            সেভ
                          </a>
                        </div>
                        <audio src={post.mediaUrl} controls preload="metadata" className="w-full" />
                      </div>
                    )}

                    {post.mediaType === 'file' && !isAudioUrl(post.mediaUrl) && (
                      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex h-10 min-w-11 px-1.5 items-center justify-center rounded-xl bg-teal-100 dark:bg-teal-950 text-[10px] font-bold text-teal-800 dark:text-teal-300 shrink-0">
                            {getFileExtLabel(post.mediaUrl, post.mediaName)}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {post.mediaName || 'সংযুক্ত নোট ফাইল'}
                            </p>
                            <p className="text-[11px] text-slate-500">দেখতে বা ডাউনলোড করতে ট্যাপ করো</p>
                          </div>
                        </div>
                        {isLocalServerUploadUrl(post.mediaUrl) ? (
                          <span className="inline-flex items-center gap-1 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                            হোস্টিংয়ে নেই
                          </span>
                        ) : isPdfUrl(post.mediaUrl, post.mediaName) || isGoogleDriveUrl(post.mediaUrl) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPdfFallbackFrame(false);
                              setActivePdfPost(post);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 shrink-0 cursor-pointer"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            পড়ো
                          </button>
                        ) : (
                          <a
                            href={toDownloadUrl(post.mediaUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={getDownloadAttr(post.mediaUrl, post.mediaName)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 shrink-0"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            খোলো
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Engagement Summary Row (click to see who liked / commented) */}
                {(post.likesCount > 0 || post.commentsCount > 0) && (
                  <div className="flex items-center justify-between gap-2 px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
                    {post.likesCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => void openLikesModal(post)}
                        className="inline-flex items-center gap-1.5 min-w-0 font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:underline cursor-pointer"
                      >
                        <Heart className="h-3.5 w-3.5 fill-rose-500 text-rose-500 shrink-0" />
                        <span className="truncate">
                          <span className="font-mono-num">{post.likesCount}</span> জন লাইক দিয়েছেন<span className="hidden sm:inline"> — তালিকা দেখো</span>
                        </span>
                      </button>
                    ) : (
                      <span />
                    )}
                    {post.commentsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenCommentsPostId(commentsOpen ? null : post.id);
                          setCommentText('');
                        }}
                        className="font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        <span className="font-mono-num">{post.commentsCount}</span>টি কমেন্ট
                      </button>
                    )}
                  </div>
                )}

                {/* Action Bar */}
                <div className="grid grid-cols-3 divide-x divide-slate-100 dark:divide-slate-800 px-2 py-1.5">
                  <div className="flex h-10 items-center justify-center">
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(post)}
                      className={`flex h-full flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        isLiked
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Heart
                        className={`h-4 w-4 ${isLiked ? 'fill-current' : ''} ${
                          animLikeId === post.id ? 'animate-like-pop' : ''
                        }`}
                      />
                      <span>{isLiked ? 'লাইক করা' : 'লাইক'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setOpenCommentsPostId(commentsOpen ? null : post.id);
                      setCommentText('');
                    }}
                    className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      commentsOpen
                        ? 'text-teal-700 dark:text-teal-400 bg-teal-50/70 dark:bg-teal-950/50'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span className="font-mono-num">{post.commentsCount}</span>
                    <span className="hidden sm:inline">কমেন্ট</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(post.text || post.mediaUrl || '');
                      setCopiedId(post.id);
                      window.setTimeout(() => setCopiedId(''), 1500);
                    }}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copiedId === post.id ? (
                      <>
                        <Check className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        <span>কপি</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Expandable Live Comments Section */}
                {commentsOpen && (
                  <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-4 py-3 space-y-3">
                    {loadingComments ? (
                      <p className="text-xs text-slate-500">কমেন্ট লোড হচ্ছে...</p>
                    ) : comments.length === 0 ? (
                      <p className="text-xs text-slate-500">প্রথম কমেন্টটি তুমি দাও।</p>
                    ) : (
                      <div className="space-y-2.5 max-h-60 overflow-y-auto scroll-touch">
                        {comments.map((cmt) => {
                          const canDelCmt = cmt.authorId === user.uid || isAdmin;
                          const cAuthor = resolveMember(cmt.authorId, cmt.authorName, cmt.authorPhoto);
                          return (
                            <div key={cmt.id} className="flex items-start gap-2.5">
                              <button
                                type="button"
                                onClick={() => onSelectProfile?.(cmt.authorId)}
                                className="shrink-0 mt-0.5 cursor-pointer"
                                aria-label={`${cAuthor.displayName}-এর প্রোফাইল`}
                              >
                                {cAuthor.photoURL && isSafePhotoUrl(cAuthor.photoURL) ? (
                                  <img
                                    src={cAuthor.photoURL}
                                    alt={cAuthor.displayName}
                                    referrerPolicy="no-referrer"
                                    className="h-7 w-7 rounded-full object-cover"
                                  />
                                ) : (
                                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-[11px] font-bold">
                                    {cAuthor.displayName.slice(0, 1).toUpperCase()}
                                  </span>
                                )}
                              </button>
                              <div className="flex-1 min-w-0 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => onSelectProfile?.(cmt.authorId)}
                                    className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer text-left"
                                  >
                                    {cAuthor.displayName}
                                    <span className="font-normal text-slate-400">
                                      {' '}
                                      · {formatTimestampBn(cmt.createdAt)}
                                    </span>
                                  </button>
                                  {canDelCmt && (
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteComment(post, cmt)}
                                      className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                                      aria-label="কমেন্ট মুছো"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                                <p className="text-xs text-slate-700 dark:text-slate-200 mt-0.5 whitespace-pre-wrap break-words">
                                  {cmt.text}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <form
                      onSubmit={(e) => void handleAddComment(e, post)}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        enterKeyHint="send"
                        maxLength={FIELD_LIMITS.COMMENT_TEXT_MAX}
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder="কমেন্ট লেখো..."
                        className="flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!commentText.trim() || sendingComment}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 shrink-0 cursor-pointer"
                        aria-label="কমেন্ট পাঠাও"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Who Liked Modal / Bottom Sheet */}
      {likesModalPost && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => setLikesModalPost(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-pop-in w-full max-w-md max-h-[80dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl pb-safe"
          >
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Heart className="h-4 w-4 fill-rose-500 text-rose-500 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  যারা লাইক দিয়েছেন (<span className="font-mono-num">{likesList.length || likesModalPost.likesCount}</span>)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLikesModalPost(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="বন্ধ করো"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto scroll-touch px-4 sm:px-5 py-3 divide-y divide-slate-100 dark:divide-slate-800">
              {loadingLikes ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  তালিকা লোড হচ্ছে...
                </div>
              ) : likesList.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  এখনো কোনো লাইকের তথ্য পাওয়া যায়নি।
                </p>
              ) : (
                likesList.map((liker) => {
                  const r = resolveMember(liker.userId, liker.userName, liker.userPhoto);
                  const displayName = r.displayName || 'ফ্যামিলি মেম্বার';
                  return (
                    <button
                      key={liker.userId}
                      type="button"
                      onClick={() => {
                        setLikesModalPost(null);
                        onSelectProfile?.(liker.userId);
                      }}
                      className="w-full flex items-center justify-between gap-3 py-2.5 text-left hover:opacity-85 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {r.photoURL && isSafePhotoUrl(r.photoURL) ? (
                          <img
                            src={r.photoURL}
                            alt={displayName}
                            referrerPolicy="no-referrer"
                            className="h-9 w-9 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                        ) : (
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 dark:bg-rose-950/60 text-xs font-bold text-rose-700 dark:text-rose-300 shrink-0">
                            {displayName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {displayName}
                            {r.username ? (
                              <span className="ml-1 text-[11px] font-medium text-teal-700 dark:text-teal-400">
                                @{r.username}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {liker.userClass || 'ফ্যামিলি সদস্য'} · {formatTimestampBn(liker.createdAt)}
                          </p>
                        </div>
                      </div>
                      <Heart className="h-4 w-4 fill-rose-500 text-rose-500 shrink-0" />
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* In-App PDF / Drive Reader Modal (WhatsApp-style) */}
      {activePdfPost && activePdfPost.mediaUrl && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-pop-in w-full max-w-3xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-5 py-3 shrink-0">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {activePdfPost.mediaName || 'সংযুক্ত PDF ফাইল'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  পোস্ট করেছেন: {activePdfPost.authorName}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={
                    isGoogleDriveUrl(activePdfPost.mediaUrl)
                      ? toDriveViewUrl(activePdfPost.mediaUrl) || activePdfPost.mediaUrl
                      : activePdfPost.mediaUrl
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="পূর্ণ স্ক্রিনে পড়ো"
                  aria-label="পূর্ণ স্ক্রিনে পড়ো"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
                <a
                  href={toDownloadUrl(activePdfPost.mediaUrl)}
                  target="_blank"
                  rel="noreferrer"
                  download={getDownloadAttr(activePdfPost.mediaUrl, activePdfPost.mediaName)}
                  className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="ডাউনলোড করো"
                  aria-label="ডাউনলোড করো"
                >
                  <Download className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setActivePdfPost(null)}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="বন্ধ করো"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto scroll-touch p-3 sm:p-4">
              {isGoogleDriveUrl(activePdfPost.mediaUrl) || pdfFallbackFrame ? (
                <iframe
                  src={toPdfViewerUrl(activePdfPost.mediaUrl) || activePdfPost.mediaUrl}
                  title={activePdfPost.mediaName || 'PDF প্রিভিউ'}
                  className="w-full h-[65dvh] sm:h-[520px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
                />
              ) : (
                <PdfCanvasViewer
                  url={activePdfPost.mediaUrl}
                  fileName={activePdfPost.mediaName}
                  onTryFallbackViewer={
                    toPdfViewerUrl(activePdfPost.mediaUrl)
                      ? () => setPdfFallbackFrame(true)
                      : undefined
                  }
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3"
          onClick={() => setZoomImageUrl('')}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setZoomImageUrl('')}
            className="absolute top-[calc(1rem+env(safe-area-inset-top,0px))] right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
            aria-label="বন্ধ করো"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={zoomImageUrl}
            alt="বড় ছবি"
            referrerPolicy="no-referrer"
            className="max-h-[90dvh] max-w-full object-contain rounded-lg"
          />
        </div>
      )}
    </div>
  );
}
