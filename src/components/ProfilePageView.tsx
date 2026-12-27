import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Edit3,
  Heart,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  MessageSquare,
  Search,
  Send,
  Settings,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
import { CLASS_LABELS_BN, GROUP_LABELS_BN, formatTimestampBn } from '../lib/constants';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { isSafePhotoUrl, uploadProfileImage } from '../lib/imageCompress';
import {
  detectFileKind,
  getFileExtLabel,
  isAudioUrl,
  isSafeHttpUrl,
  toYouTubeEmbedUrl,
  uploadStudyAsset,
} from '../lib/storage';
import {
  FIELD_LIMITS,
  FollowRecord,
  PostComment,
  PostLike,
  PostMediaType,
  SocialPost,
  UserProfile,
  generateSafeId,
} from '../types';
import { useAuth } from './AuthContext';
import { useMemberDirectory } from './MemberDirectoryContext';

interface ProfilePageViewProps {
  profileUid: string | null;
  onSelectProfile: (uid: string) => void;
  onOpenEditModal: () => void;
  onOpenSettings: () => void;
  onMessageMember: (targetUid: string) => void;
}

type ProfilePostTab = 'all' | 'image' | 'video' | 'file';

export function ProfilePageView({
  profileUid,
  onSelectProfile,
  onOpenEditModal,
  onOpenSettings,
  onMessageMember,
}: ProfilePageViewProps) {
  const { user, profile: myProfile, isAdmin, updateProfileData } = useAuth();
  const { members, memberMap, resolveMember } = useMemberDirectory();

  const targetUid = profileUid || user?.uid || '';
  const isMe = Boolean(user && targetUid === user.uid);

  const [fetchedProfile, setFetchedProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postTab, setPostTab] = useState<ProfilePostTab>('all');
  const [memberSearch, setMemberSearch] = useState('');

  // Follow state
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [followListModal, setFollowListModal] = useState<'followers' | 'following' | null>(null);
  const [followList, setFollowList] = useState<FollowRecord[]>([]);
  const [loadingFollowList, setLoadingFollowList] = useState(false);

  // Quick avatar / cover upload directly on own profile
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState('');
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  // Quick post composer on own profile
  const [postText, setPostText] = useState('');
  const [mediaType, setMediaType] = useState<PostMediaType>('none');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaName, setMediaName] = useState('');
  const [uploadingPostMedia, setUploadingPostMedia] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState('');
  const postImgRef = useRef<HTMLInputElement | null>(null);
  const postVidRef = useRef<HTMLInputElement | null>(null);
  const postFileRef = useRef<HTMLInputElement | null>(null);

  // Likes & Comments state
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [likesModalPost, setLikesModalPost] = useState<SocialPost | null>(null);
  const [likesList, setLikesList] = useState<PostLike[]>([]);
  const [loadingLikes, setLoadingLikes] = useState(false);

  const viewedProfile = isMe ? myProfile || fetchedProfile : memberMap.get(targetUid) || fetchedProfile;

  // Live fetch profile doc for fresh follower/following counts
  useEffect(() => {
    if (!targetUid) return;
    const unsub = onSnapshot(
      doc(db, 'users', targetUid),
      (snap) => {
        if (snap.exists()) {
          setFetchedProfile(snap.data() as UserProfile);
        }
      },
      (err) => {
        console.warn('Profile fetch error:', err);
      }
    );
    return unsub;
  }, [targetUid]);

  // Check if current user follows targetUid
  useEffect(() => {
    if (!user || !targetUid || isMe) {
      setIsFollowing(false);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'users', targetUid, 'followers', user.uid))
      .then((snap) => {
        if (!cancelled) setIsFollowing(snap.exists());
      })
      .catch(() => {
        if (!cancelled) setIsFollowing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, targetUid, isMe]);

  // Load this member's posts in real time
  useEffect(() => {
    if (!user || !targetUid) {
      setPosts([]);
      return;
    }
    setLoadingPosts(true);
    const q = query(
      collection(db, 'posts'),
      where('visibility', '==', 'group'),
      where('authorId', '==', targetUid),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as SocialPost);
        list.sort((a, b) => (b.createdAt?.seconds ?? Date.now() / 1000) - (a.createdAt?.seconds ?? Date.now() / 1000));
        setPosts(list);
        setLoadingPosts(false);
      },
      (error) => {
        setLoadingPosts(false);
        handleFirestoreError(error, OperationType.LIST, 'posts');
      }
    );
    return unsub;
  }, [user, targetUid]);

  // Check which of these posts I liked
  useEffect(() => {
    if (!user || posts.length === 0) return;
    let cancelled = false;
    Promise.all(
      posts.slice(0, 30).map(async (p) => {
        try {
          const snap = await getDoc(doc(db, 'posts', p.id, 'likes', user.uid));
          return snap.exists() ? p.id : null;
        } catch {
          return null;
        }
      })
    ).then((ids) => {
      if (!cancelled) setLikedIds(new Set(ids.filter((id): id is string => Boolean(id))));
    });
    return () => {
      cancelled = true;
    };
  }, [user, posts.length]);

  // Real-time comments for expanded post
  useEffect(() => {
    if (!openCommentsPostId || !user) {
      setComments([]);
      return;
    }
    const q = query(
      collection(db, 'posts', openCommentsPostId, 'comments'),
      where('postId', '==', openCommentsPostId),
      limit(60)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => d.data() as PostComment);
      list.sort((a, b) => (a.createdAt?.seconds ?? Date.now() / 1000) - (b.createdAt?.seconds ?? Date.now() / 1000));
      setComments(list);
    });
    return unsub;
  }, [openCommentsPostId, user]);

  async function handleQuickPhotoChange(e: React.ChangeEvent<HTMLInputElement>, kind: 'avatar' | 'cover') {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !myProfile || !isMe) return;
    setPhotoFeedback('');
    if (kind === 'avatar') setUploadingAvatar(true);
    else setUploadingCover(true);
    try {
      const newUrl = await uploadProfileImage(file, kind);
      await updateProfileData({
        displayName: myProfile.displayName,
        username: myProfile.username,
        photoURL: kind === 'avatar' ? newUrl : myProfile.photoURL,
        coverURL: kind === 'cover' ? newUrl : myProfile.coverURL,
        studentClass: myProfile.studentClass,
        targetGroup: myProfile.targetGroup,
        bio: myProfile.bio || '',
      });
      setPhotoFeedback(kind === 'avatar' ? 'প্রোফাইল ছবি আপডেট হয়েছে!' : 'কভার ছবি আপডেট হয়েছে!');
      window.setTimeout(() => setPhotoFeedback(''), 2500);
    } catch (err) {
      setPhotoFeedback(err instanceof Error ? err.message : 'ছবি বদলানো যায়নি।');
    } finally {
      if (kind === 'avatar') setUploadingAvatar(false);
      else setUploadingCover(false);
    }
  }

  async function handleToggleFollow() {
    if (!user || !myProfile || !viewedProfile || isMe || followBusy) return;
    setFollowBusy(true);
    const prevFollowing = isFollowing;
    setIsFollowing(!prevFollowing);

    const targetRef = doc(db, 'users', targetUid);
    const myRef = doc(db, 'users', user.uid);
    const followerDoc = doc(db, 'users', targetUid, 'followers', user.uid);
    const followingDoc = doc(db, 'users', user.uid, 'following', targetUid);

    const batch = writeBatch(db);
    if (prevFollowing) {
      batch.delete(followerDoc);
      batch.delete(followingDoc);
      batch.update(targetRef, {
        followersCount: Math.max(0, (viewedProfile.followersCount ?? 1) - 1),
        updatedAt: serverTimestamp(),
      });
      batch.update(myRef, {
        followingCount: Math.max(0, (myProfile.followingCount ?? 1) - 1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(followerDoc, {
        uid: user.uid,
        displayName: (myProfile.displayName || user.displayName || 'সদস্য').slice(0, 80),
        username: (myProfile.username || '').slice(0, 24),
        photoURL: (myProfile.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        createdAt: serverTimestamp(),
      });
      batch.set(followingDoc, {
        uid: targetUid,
        displayName: (viewedProfile.displayName || 'সদস্য').slice(0, 80),
        username: (viewedProfile.username || '').slice(0, 24),
        photoURL: (viewedProfile.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        createdAt: serverTimestamp(),
      });
      batch.update(targetRef, {
        followersCount: (viewedProfile.followersCount ?? 0) + 1,
        updatedAt: serverTimestamp(),
      });
      batch.update(myRef, {
        followingCount: (myProfile.followingCount ?? 0) + 1,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      setIsFollowing(prevFollowing);
      handleFirestoreError(error, OperationType.WRITE, `users/${targetUid}/followers/${user.uid}`);
    } finally {
      setFollowBusy(false);
    }
  }

  async function openFollowList(kind: 'followers' | 'following') {
    if (!targetUid) return;
    setFollowListModal(kind);
    setFollowList([]);
    setLoadingFollowList(true);
    try {
      const snap = await getDocs(query(collection(db, 'users', targetUid, kind), limit(80)));
      setFollowList(snap.docs.map((d) => d.data() as FollowRecord));
    } catch (err) {
      console.error('Follow list load error:', err);
    } finally {
      setLoadingFollowList(false);
    }
  }

  async function handlePostMediaPick(e: React.ChangeEvent<HTMLInputElement>, kind: 'image' | 'video' | 'file') {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPostMedia(true);
    setUploadPct(5);
    setPostError('');
    try {
      const resolvedKind = kind === 'file' ? detectFileKind(file) : kind;
      const folder =
        resolvedKind === 'image' ? 'photos' : resolvedKind === 'video' ? 'videos' : resolvedKind === 'audio' ? 'audio' : 'files';
      const uploaded = await uploadStudyAsset(file, folder, setUploadPct);
      setMediaType(resolvedKind);
      setMediaUrl(uploaded.url);
      setMediaName(uploaded.name);
    } catch (err) {
      setPostError(err instanceof Error ? err.message : 'ফাইল আপলোড করা যায়নি।');
    } finally {
      setUploadingPostMedia(false);
      setUploadPct(0);
    }
  }

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !isMe || posting || uploadingPostMedia) return;
    const cleanText = postText.trim().slice(0, FIELD_LIMITS.POST_TEXT_MAX);
    const cleanUrl = mediaUrl.trim();
    if (!cleanText && (!cleanUrl || mediaType === 'none')) return;
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      setPostError('অনুগ্রহ করে সঠিক ফাইল বা https:// লিংক দাও।');
      return;
    }

    setPosting(true);
    setPostError('');
    const postId = generateSafeId('post');
    try {
      const payload: Record<string, unknown> = {
        id: postId,
        authorId: user.uid,
        authorName: (myProfile?.displayName || user.displayName || 'Student').slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        authorPhoto: (myProfile?.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        authorClass: CLASS_LABELS_BN[myProfile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        text: cleanText,
        mediaType: cleanUrl ? mediaType : 'none',
        likesCount: 0,
        commentsCount: 0,
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanUrl) {
        payload.mediaUrl = cleanUrl.slice(0, 1000);
        if (mediaName) payload.mediaName = mediaName.slice(0, 140);
      }
      await setDoc(doc(db, 'posts', postId), payload);
      setPostText('');
      setMediaType('none');
      setMediaUrl('');
      setMediaName('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `posts/${postId}`);
    } finally {
      setPosting(false);
    }
  }

  async function handleToggleLike(post: SocialPost) {
    if (!user) return;
    const isLiked = likedIds.has(post.id);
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
      batch.update(postRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
    } else {
      batch.set(likeRef, {
        userId: user.uid,
        userName: (myProfile?.displayName || user.displayName || 'সদস্য').slice(0, 80),
        userPhoto: (myProfile?.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        userClass: CLASS_LABELS_BN[myProfile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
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
    setLikesModalPost(post);
    setLikesList([]);
    setLoadingLikes(true);
    try {
      const snap = await getDocs(query(collection(db, 'posts', post.id, 'likes'), limit(100)));
      const list = snap.docs.map((d) => d.data() as PostLike);
      list.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setLikesList(list);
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
        authorName: (myProfile?.displayName || user.displayName || 'Student').slice(0, 80),
        authorPhoto: (myProfile?.photoURL || '').slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX),
        authorClass: CLASS_LABELS_BN[myProfile?.studentClass || 'Class 10'] || '১০ম শ্রেণি',
        text: clean,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', post.id), { commentsCount: increment(1), updatedAt: serverTimestamp() });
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
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `posts/${post.id}`);
    }
  }

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (postTab === 'image' && p.mediaType !== 'image') return false;
      if (postTab === 'video' && p.mediaType !== 'video') return false;
      if (postTab === 'file' && p.mediaType !== 'file' && p.mediaType !== 'audio') return false;
      return true;
    });
  }, [posts, postTab]);

  const matchedMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase().replace(/^@/, '');
    if (!q) return members;
    return members.filter(
      (m) =>
        (m.displayName || '').toLowerCase().includes(q) ||
        (m.username || '').toLowerCase().includes(q)
    );
  }, [members, memberSearch]);

  if (!viewedProfile) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center text-sm text-slate-500">
        প্রোফাইল লোড হচ্ছে...
      </div>
    );
  }

  const followersCount = viewedProfile.followersCount ?? 0;
  const followingCount = viewedProfile.followingCount ?? 0;
  const roleLabel =
    viewedProfile.role === 'owner'
      ? 'ওয়েবসাইট ওনার'
      : viewedProfile.role === 'admin'
      ? 'অ্যাডমিন'
      : 'সদস্য';

  return (
    <div className="mx-auto max-w-5xl px-3 sm:px-6 py-4 sm:py-6 pb-20 md:pb-12 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Main Profile Column */}
      <div className="lg:col-span-8 space-y-4">
        {/* Profile Header Card (TikTok / Facebook style) */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          {/* Cover Banner */}
          <div className="relative h-36 sm:h-44 bg-gradient-to-br from-teal-700 via-teal-800 to-slate-900">
            {viewedProfile.coverURL && isSafePhotoUrl(viewedProfile.coverURL) && (
              <img
                src={viewedProfile.coverURL}
                alt="কভার ছবি"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
            {isMe && (
              <button
                type="button"
                disabled={uploadingCover}
                onClick={() => coverInputRef.current?.click()}
                className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-950/65 hover:bg-slate-950/85 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-xs cursor-pointer"
              >
                {uploadingCover ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
                কভার বদলাও
              </button>
            )}
          </div>

          {/* Avatar & Action Buttons Row */}
          <div className="px-4 sm:px-6 pb-5">
            <div className="-mt-10 sm:-mt-14 flex flex-wrap items-end justify-between gap-2.5 sm:gap-3">
              <div className="relative shrink-0">
                {viewedProfile.photoURL && isSafePhotoUrl(viewedProfile.photoURL) ? (
                  <img
                    src={viewedProfile.photoURL}
                    alt={viewedProfile.displayName}
                    referrerPolicy="no-referrer"
                    className="h-20 w-20 sm:h-28 sm:w-28 rounded-full object-cover border-4 border-white dark:border-slate-900 bg-slate-100 shadow-md"
                  />
                ) : (
                  <div className="flex h-20 w-20 sm:h-28 sm:w-28 items-center justify-center rounded-full border-4 border-white dark:border-slate-900 bg-teal-700 text-2xl sm:text-3xl font-bold text-white shadow-md">
                    {(viewedProfile.displayName || 'S').slice(0, 1).toUpperCase()}
                  </div>
                )}
                {isMe && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                    className="absolute bottom-1 right-1 flex h-9 w-9 items-center justify-center rounded-full bg-teal-700 text-white border-2 border-white dark:border-slate-900 shadow hover:bg-teal-800 cursor-pointer"
                    title="প্রোফাইল ছবি বদলাও"
                    aria-label="প্রোফাইল ছবি বদলাও"
                  >
                    {uploadingAvatar ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 pt-2">
                {isMe ? (
                  <>
                    <button
                      type="button"
                      onClick={onOpenEditModal}
                      className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-xl bg-teal-700 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                    >
                      <Edit3 className="h-4 w-4" />
                      প্রোফাইল এডিট
                    </button>
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-teal-600 cursor-pointer shrink-0"
                      aria-label="সেটিংস"
                    >
                      <Settings className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={followBusy}
                      onClick={() => void handleToggleFollow()}
                      className={`inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-xl px-3 sm:px-4 text-xs sm:text-sm font-semibold active:scale-95 transition-all whitespace-nowrap cursor-pointer ${
                        isFollowing
                          ? 'border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                          : 'bg-teal-700 text-white hover:bg-teal-800'
                      }`}
                    >
                      {isFollowing ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                      {isFollowing ? 'ফলোয়িং' : 'ফলো করো'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onMessageMember(targetUid)}
                      className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-teal-600 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="h-4 w-4" />
                      মেসেজ
                    </button>
                  </>
                )}
              </div>
            </div>

            {photoFeedback && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400">
                <Check className="h-3.5 w-3.5" />
                {photoFeedback}
              </p>
            )}

            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleQuickPhotoChange(e, 'avatar')}
              className="hidden"
            />
            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleQuickPhotoChange(e, 'cover')}
              className="hidden"
            />

            {/* Name, @handle, Metadata */}
            <div className="mt-3 space-y-1">
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50 leading-tight">
                {viewedProfile.displayName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {viewedProfile.username ? `@${viewedProfile.username} · ` : ''}
                {roleLabel} · {CLASS_LABELS_BN[viewedProfile.studentClass] || viewedProfile.studentClass} ·{' '}
                {GROUP_LABELS_BN[viewedProfile.targetGroup] || viewedProfile.targetGroup}
              </p>
              {viewedProfile.bio && (
                <p className="text-sm text-slate-700 dark:text-slate-200 pt-1 leading-relaxed max-w-xl">
                  {viewedProfile.bio}
                </p>
              )}
            </div>

            {/* Social Stats Row */}
            <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-6 text-sm">
              <button
                type="button"
                onClick={() => void openFollowList('followers')}
                className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1 items-center text-center sm:text-left hover:opacity-80 cursor-pointer"
              >
                <span className="font-bold font-mono-num text-slate-900 dark:text-slate-100">{followersCount}</span>
                <span className="text-slate-500 dark:text-slate-400 text-[11px] sm:text-xs">ফলোয়ার</span>
              </button>
              <button
                type="button"
                onClick={() => void openFollowList('following')}
                className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1 items-center text-center sm:text-left hover:opacity-80 cursor-pointer"
              >
                <span className="font-bold font-mono-num text-slate-900 dark:text-slate-100">{followingCount}</span>
                <span className="text-slate-500 dark:text-slate-400 text-[11px] sm:text-xs">ফলোয়িং</span>
              </button>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1 items-center text-center sm:text-left">
                <span className="font-bold font-mono-num text-slate-900 dark:text-slate-100">{posts.length}</span>
                <span className="text-slate-500 dark:text-slate-400 text-[11px] sm:text-xs">পোস্ট</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1 items-center text-center sm:text-left">
                <span className="font-bold font-mono-num text-teal-700 dark:text-teal-400">
                  {viewedProfile.points ?? 0}
                </span>
                <span className="text-slate-500 dark:text-slate-400 text-[11px] sm:text-xs">পয়েন্ট</span>
              </div>
            </div>
          </div>
        </section>

        {/* Own Profile Quick Post Composer */}
        {isMe && (
          <form
            onSubmit={handleCreatePost}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.POST_TEXT_MAX}
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              placeholder="তোমার প্রোফাইলে ছবি, ভিডিও বা নোট শেয়ার করো..."
              className="w-full resize-none rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
            />
            {uploadingPostMedia && (
              <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                আপলোড হচ্ছে... {uploadPct}%
              </p>
            )}
            {postError && <p className="text-xs text-rose-600 dark:text-rose-400">{postError}</p>}
            {mediaUrl && !uploadingPostMedia && (
              <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 p-2 bg-slate-50 dark:bg-slate-800/60">
                <button
                  type="button"
                  onClick={() => {
                    setMediaUrl('');
                    setMediaName('');
                    setMediaType('none');
                  }}
                  className="absolute top-2 right-2 h-7 w-7 flex items-center justify-center rounded-full bg-slate-900/70 text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                {mediaType === 'image' && (
                  <img src={mediaUrl} alt="প্রিভিউ" className="max-h-56 w-full object-contain rounded-lg" />
                )}
                {mediaType === 'video' && (
                  <video src={mediaUrl} controls playsInline className="max-h-56 w-full rounded-lg bg-black" />
                )}
                {(mediaType === 'file' || mediaType === 'audio') && (
                  <p className="text-xs font-semibold truncate pr-8 py-1">{mediaName || mediaUrl}</p>
                )}
              </div>
            )}

            <input ref={postImgRef} type="file" accept="image/*" onChange={(e) => void handlePostMediaPick(e, 'image')} className="hidden" />
            <input ref={postVidRef} type="file" accept="video/*" onChange={(e) => void handlePostMediaPick(e, 'video')} className="hidden" />
            <input ref={postFileRef} type="file" onChange={(e) => void handlePostMediaPick(e, 'file')} className="hidden" />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => postImgRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                >
                  <ImageIcon className="h-4 w-4" /> ছবি
                </button>
                <button
                  type="button"
                  onClick={() => postVidRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                >
                  <Video className="h-4 w-4" /> ভিডিও
                </button>
                <button
                  type="button"
                  onClick={() => postFileRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 cursor-pointer"
                >
                  <Upload className="h-4 w-4" /> ফাইল
                </button>
              </div>
              <button
                type="submit"
                disabled={(!postText.trim() && !mediaUrl) || posting || uploadingPostMedia}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                {posting ? 'পোস্ট হচ্ছে...' : 'পোস্ট করো'}
              </button>
            </div>
          </form>
        )}

        {/* Post Filter Tabs */}
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 w-fit max-w-full overflow-x-auto">
          {(
            [
              ['all', 'সব পোস্ট'],
              ['image', 'ছবি'],
              ['video', 'ভিডিও'],
              ['file', 'ফাইল/নোট'],
            ] as Array<[ProfilePostTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPostTab(id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                postTab === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Profile Posts Stream */}
        {loadingPosts ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
            পোস্ট লোড হচ্ছে...
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-1.5">
            <p className="font-bold text-slate-800 dark:text-slate-100">এখনো কোনো পোস্ট নেই</p>
            <p className="text-xs text-slate-500">
              {isMe ? 'উপর থেকে তোমার প্রথম ছবি, ভিডিও বা নোট শেয়ার করো!' : 'এই সদস্য এখনো কিছু পোস্ট করেননি।'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredPosts.map((post) => {
              const author = resolveMember(post.authorId, post.authorName, post.authorPhoto);
              const isLiked = likedIds.has(post.id);
              const commentsOpen = openCommentsPostId === post.id;
              const ytEmbed = post.mediaType === 'video' ? toYouTubeEmbedUrl(post.mediaUrl) : null;
              const canDel = user && (post.authorId === user.uid || isAdmin);

              return (
                <article
                  key={post.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2">
                    <div className="flex items-center gap-3 min-w-0">
                      {author.photoURL && isSafePhotoUrl(author.photoURL) ? (
                        <img
                          src={author.photoURL}
                          alt={author.displayName}
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white shrink-0">
                          {author.displayName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {author.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {author.username ? `@${author.username} · ` : ''}
                          {formatTimestampBn(post.createdAt)}
                        </p>
                      </div>
                    </div>
                    {canDel && (
                      <button
                        type="button"
                        onClick={() => void handleDeletePost(post)}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                        aria-label="পোস্ট মুছো"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {post.text && (
                    <p className="px-4 pb-3 text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words leading-relaxed">
                      {post.text}
                    </p>
                  )}

                  {post.mediaUrl && isSafeHttpUrl(post.mediaUrl) && (
                    <div className="bg-slate-50 dark:bg-slate-950 border-y border-slate-100 dark:border-slate-800">
                      {post.mediaType === 'image' && (
                        <img
                          src={post.mediaUrl}
                          alt={post.mediaName || 'ছবি'}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-[420px] object-contain mx-auto"
                        />
                      )}
                      {post.mediaType === 'video' &&
                        (ytEmbed ? (
                          <iframe src={ytEmbed} title="ভিডিও" className="w-full aspect-video" allowFullScreen />
                        ) : (
                          <video src={post.mediaUrl} controls playsInline preload="metadata" className="w-full max-h-[420px] bg-black" />
                        ))}
                      {(post.mediaType === 'audio' || (post.mediaType === 'file' && isAudioUrl(post.mediaUrl))) && (
                        <div className="p-3.5">
                          <audio src={post.mediaUrl} controls preload="metadata" className="w-full" />
                        </div>
                      )}
                      {post.mediaType === 'file' && !isAudioUrl(post.mediaUrl) && (
                        <div className="flex items-center justify-between gap-3 px-4 py-3">
                          <span className="text-xs font-bold text-teal-700 dark:text-teal-400 truncate">
                            [{getFileExtLabel(post.mediaUrl, post.mediaName)}] {post.mediaName || 'নোট ফাইল'}
                          </span>
                          {post.mediaUrl.startsWith('/api/uploads/') ? (
                            <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-2.5 py-1 rounded-lg shrink-0">
                              হোস্টিংয়ে নেই
                            </span>
                          ) : (
                            <a
                              href={post.mediaUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-semibold text-white bg-teal-700 px-3 py-1.5 rounded-lg shrink-0"
                            >
                              খোলো
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between px-4 py-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => void handleToggleLike(post)}
                        className={`inline-flex items-center gap-1.5 font-semibold cursor-pointer ${
                          isLiked ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} />
                        <span className="font-mono-num">{post.likesCount}</span>
                      </button>
                      {post.likesCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void openLikesModal(post)}
                          className="text-slate-500 hover:underline cursor-pointer"
                        >
                          কারা লাইক দিয়েছে
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenCommentsPostId(commentsOpen ? null : post.id);
                        setCommentText('');
                      }}
                      className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span className="font-mono-num">{post.commentsCount}</span> কমেন্ট
                    </button>
                  </div>

                  {commentsOpen && (
                    <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-4 py-3 space-y-2.5">
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {comments.map((cmt) => {
                          const cAuthor = resolveMember(cmt.authorId, cmt.authorName, cmt.authorPhoto);
                          return (
                            <div key={cmt.id} className="text-xs bg-white dark:bg-slate-900 rounded-lg border border-slate-200/70 dark:border-slate-800 px-3 py-2">
                              <button
                                type="button"
                                onClick={() => onSelectProfile(cmt.authorId)}
                                className="font-bold text-slate-900 dark:text-slate-100 hover:underline cursor-pointer"
                              >
                                {cAuthor.displayName}
                              </button>
                              <p className="text-slate-700 dark:text-slate-200 mt-0.5">{cmt.text}</p>
                            </div>
                          );
                        })}
                      </div>
                      <form onSubmit={(e) => void handleAddComment(e, post)} className="flex gap-2">
                        <input
                          type="text"
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder="কমেন্ট লেখো..."
                          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-base sm:text-xs"
                        />
                        <button
                          type="submit"
                          disabled={!commentText.trim() || sendingComment}
                          className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                        >
                          পাঠাও
                        </button>
                      </form>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Sidebar: Find Friends / Accounts */}
      <aside className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 lg:sticky lg:top-20">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            সদস্য ও অ্যাকাউন্ট ({matchedMembers.length})
          </h2>
        </div>
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="নাম বা @ইউজারনেম লিখো..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-2 text-base sm:text-xs focus:border-teal-600 focus:outline-none"
          />
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
          {matchedMembers.map((m) => (
            <button
              key={m.uid}
              type="button"
              onClick={() => onSelectProfile(m.uid)}
              className={`w-full flex items-center gap-3 py-2.5 px-1.5 rounded-lg text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer ${
                m.uid === targetUid ? 'bg-teal-50/70 dark:bg-teal-950/30' : ''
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
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {m.displayName}
                  {m.uid === user?.uid ? ' (তুমি)' : ''}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {m.username ? `@${m.username} · ` : ''}
                  {CLASS_LABELS_BN[m.studentClass] || m.studentClass}
                </p>
              </div>
            </button>
          ))}
        </div>
      </aside>

      {/* Followers / Following List Modal */}
      {followListModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4" role="dialog" aria-modal="true">
          <div className="animate-pop-in w-full max-w-sm max-h-[75dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {followListModal === 'followers' ? 'ফলোয়ার তালিকা' : 'ফলোয়িং তালিকা'}
              </h3>
              <button
                type="button"
                onClick={() => setFollowListModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {loadingFollowList ? (
                <p className="py-8 text-center text-xs text-slate-500">লোড হচ্ছে...</p>
              ) : followList.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">তালিকা এখনো খালি।</p>
              ) : (
                followList.map((entry) => {
                  const r = resolveMember(entry.uid, entry.displayName, entry.photoURL);
                  return (
                    <button
                      key={entry.uid}
                      type="button"
                      onClick={() => {
                        setFollowListModal(null);
                        onSelectProfile(entry.uid);
                      }}
                      className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-left cursor-pointer"
                    >
                      {r.photoURL && isSafePhotoUrl(r.photoURL) ? (
                        <img src={r.photoURL} alt={r.displayName} className="h-9 w-9 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white shrink-0">
                          {r.displayName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{r.displayName}</p>
                        {r.username && <p className="text-[11px] text-slate-500">@{r.username}</p>}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Post Likes List Modal */}
      {likesModalPost && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4" role="dialog" aria-modal="true">
          <div className="animate-pop-in w-full max-w-sm max-h-[75dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xl pb-safe">
            <div className="sm:hidden mx-auto mt-2.5 mb-1 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 shrink-0" />
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">যাঁরা লাইক দিয়েছেন</h3>
              <button
                type="button"
                onClick={() => setLikesModalPost(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {loadingLikes ? (
                <p className="py-8 text-center text-xs text-slate-500">লোড হচ্ছে...</p>
              ) : likesList.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">এখনো কেউ লাইক দেয়নি।</p>
              ) : (
                likesList.map((lk) => {
                  const r = resolveMember(lk.userId, lk.userName, lk.userPhoto);
                  return (
                    <button
                      key={lk.userId}
                      type="button"
                      onClick={() => {
                        setLikesModalPost(null);
                        onSelectProfile(lk.userId);
                      }}
                      className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-left cursor-pointer"
                    >
                      {r.photoURL && isSafePhotoUrl(r.photoURL) ? (
                        <img src={r.photoURL} alt={r.displayName} className="h-8 w-8 rounded-full object-cover shrink-0" />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-100 dark:bg-rose-950 text-xs font-bold text-rose-700 dark:text-rose-300 shrink-0">
                          {r.displayName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{r.displayName}</p>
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
