import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  browserLocalPersistence,
  getRedirectResult,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import { ADMIN_EMAIL } from '../lib/constants';
import {
  FIELD_LIMITS,
  StudentClass,
  TargetGroup,
  USERNAME_PATTERN,
  UserProfile,
  normalizeUsername,
} from '../types';

export type WelcomeMode = 'setup' | 'returning' | null;

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  signingIn: boolean;
  isSiteOwner: boolean;
  isAdmin: boolean;
  isRemoved: boolean;
  authError: string;
  welcomeMode: WelcomeMode;
  dismissWelcome: () => void;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updateProfileData: (updates: {
    displayName: string;
    username?: string;
    photoURL?: string;
    coverURL?: string;
    studentClass: StudentClass;
    targetGroup: TargetGroup;
    bio: string;
  }) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapFirebaseAuthError(error: unknown): string | null {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error);

  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    msg.includes('popup-closed-by-user') ||
    msg.includes('cancelled-popup-request')
  ) {
    return null;
  }
  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return `এই ওয়েবসাইট ডোমেইনটি (${host || 'বর্তমান ডোমেইন'}) এখনো Firebase লগইনের জন্য অনুমোদিত নয়। Firebase Console → Authentication → Settings → Authorized domains-এ "${host}" যোগ করে আবার চেষ্টা করো।`;
  }
  if (code === 'auth/network-request-failed' || msg.includes('network-request-failed')) {
    return 'ইন্টারনেট সংযোগ দুর্বল। নেটওয়ার্ক চেক করে আবার চেষ্টা করো।';
  }
  if (code === 'auth/web-storage-unsupported' || msg.includes('web-storage-unsupported')) {
    return 'ব্রাউজারের কুকি ও স্টোরেজ চালু করে আবার চেষ্টা করো।';
  }
  if (code === 'auth/user-disabled' || msg.includes('user-disabled')) {
    return 'এই গুগল অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।';
  }
  if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
    return 'পপ-আপ ব্লক করা হয়েছে। ব্রাউজারের পপ-আপ অনুমতি চালু করে অথবা সরাসরি Chrome/Safari-তে খুলে আবার চেষ্টা করো।';
  }
  return 'গুগল লগইন সম্পন্ন হয়নি। আবার চেষ্টা করো অথবা Chrome/Safari ব্রাউজারে খুলে লগইন করো।';
}

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [welcomeMode, setWelcomeMode] = useState<WelcomeMode>(null);
  const freshLoginRef = useRef(false);

  const normalizedEmail = (user?.email || '').toLowerCase();
  const isSiteOwner = Boolean(user?.emailVerified && normalizedEmail === ADMIN_EMAIL.toLowerCase());
  const isRemoved = !isSiteOwner && profile?.status === 'removed';
  const isAdmin = isSiteOwner || (!isRemoved && (profile?.role === 'admin' || profile?.role === 'owner'));

  const syncUserProfile = useCallback(async (firebaseUser: User) => {
    const userRef = doc(db, 'users', firebaseUser.uid);
    const ownerAccount = Boolean(
      firebaseUser.emailVerified && (firebaseUser.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );

    // Clear legacy guest task key if present
    try {
      localStorage.removeItem('ssc_guest_tasks');
    } catch {
      // ignore storage errors
    }

    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      if (ownerAccount && (data.role !== 'owner' || data.status !== 'active')) {
        await updateDoc(userRef, {
          role: 'owner',
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        const refreshed = await getDoc(userRef);
        setProfile(refreshed.exists() ? (refreshed.data() as UserProfile) : { ...data, role: 'owner', status: 'active' });
      } else if (!ownerAccount && data.role === 'owner') {
        await updateDoc(userRef, {
          role: 'member',
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        const refreshed = await getDoc(userRef);
        setProfile(refreshed.exists() ? (refreshed.data() as UserProfile) : { ...data, role: 'member', status: 'active' });
      } else if (!data.status) {
        await updateDoc(userRef, {
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        const refreshed = await getDoc(userRef);
        setProfile(refreshed.exists() ? (refreshed.data() as UserProfile) : { ...data, status: 'active' });
      } else {
        setProfile(data);
      }
    } else {
      const defaultName = (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Student')
        .trim()
        .slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX);
      const role = ownerAccount ? 'owner' : 'member';

      const newProfile: Record<string, unknown> = {
        uid: firebaseUser.uid,
        displayName: defaultName,
        photoURL: (firebaseUser.photoURL || '').slice(0, 500),
        studentClass: ownerAccount ? 'Mentor' : 'Class 10',
        targetGroup: 'Science',
        bio: '',
        points: 0,
        quizzesCompleted: 0,
        role,
        status: 'active',
        visibility: 'group',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(userRef, newProfile);

      // Store PII email strictly in owner-only private subcollection (non-blocking if transiently denied)
      if (firebaseUser.email) {
        try {
          await setDoc(doc(db, 'users', firebaseUser.uid, 'private', 'info'), {
            uid: firebaseUser.uid,
            email: firebaseUser.email.slice(0, 200),
            createdAt: serverTimestamp(),
          });
        } catch (privateErr) {
          console.warn('Private profile email sync skipped:', privateErr);
        }
      }

      const freshSnap = await getDoc(userRef);
      if (freshSnap.exists()) {
        setProfile(freshSnap.data() as UserProfile);
      }
      setWelcomeMode('setup');
      return;
    }

    const onboardKey = `ssc_onboarded_${firebaseUser.uid}`;
    if (freshLoginRef.current) {
      freshLoginRef.current = false;
      try {
        if (!localStorage.getItem(onboardKey)) {
          setWelcomeMode('setup');
        } else {
          setWelcomeMode('returning');
        }
      } catch {
        setWelcomeMode('returning');
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    // Ensure local session persistence so users stay logged in across refreshes
    setPersistence(auth, browserLocalPersistence).catch(() => {
      // ignore persistence fallback warnings in restricted browsers
    });

    // Complete redirect-based login if triggered on mobile/popup-blocked browser
    getRedirectResult(auth)
      .then((result) => {
        if (result?.user && mounted) {
          freshLoginRef.current = true;
        }
      })
      .catch((err) => {
        if (!mounted) return;
        const friendly = mapFirebaseAuthError(err);
        if (friendly) setAuthError(friendly);
      });

    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!mounted) return;
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          setAuthError('');
          await syncUserProfile(firebaseUser);
        } catch (err) {
          console.error('Profile sync failed:', err);
          if (mounted) {
            setAuthError('প্রোফাইল লোড করতে সমস্যা হয়েছে। ইন্টারনেট চেক করে পেজটি রিফ্রেশ করো।');
          }
        }
      } else {
        setProfile(null);
        setWelcomeMode(null);
      }
      if (mounted) setAuthReady(true);
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, [syncUserProfile]);

  const signInWithGoogle = useCallback(async () => {
    if (signingIn) return;
    setAuthError('');
    setSigningIn(true);
    freshLoginRef.current = true;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      freshLoginRef.current = false;
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';

      // Automatically fall back to redirect sign-in on top-level mobile browsers where popups are blocked
      if (
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') &&
        !isInIframe()
      ) {
        try {
          freshLoginRef.current = true;
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError) {
          freshLoginRef.current = false;
          const redirectFriendly = mapFirebaseAuthError(redirectError);
          if (redirectFriendly) setAuthError(redirectFriendly);
          return;
        }
      }

      const friendly = mapFirebaseAuthError(error);
      if (friendly) setAuthError(friendly);
    } finally {
      setSigningIn(false);
    }
  }, [signingIn]);

  const signOutUser = useCallback(async () => {
    setAuthError('');
    setWelcomeMode(null);
    await signOut(auth);
    setProfile(null);
  }, []);

  const dismissWelcome = useCallback(() => {
    if (user?.uid) {
      try {
        localStorage.setItem(`ssc_onboarded_${user.uid}`, '1');
      } catch {
        // ignore storage errors
      }
    }
    setWelcomeMode(null);
  }, [user?.uid]);

  const updateProfileData = useCallback(
    async (updates: {
      displayName: string;
      username?: string;
      photoURL?: string;
      coverURL?: string;
      studentClass: StudentClass;
      targetGroup: TargetGroup;
      bio: string;
    }) => {
      if (!user || isRemoved) return;
      const userRef = doc(db, 'users', user.uid);
      const cleanName = updates.displayName.trim().slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX);
      if (!cleanName) {
        throw new Error('তোমার নাম ফাঁকা রাখা যাবে না।');
      }

      const prevUsername = normalizeUsername(profile?.username || '');
      const hasUsernameField = updates.username !== undefined;
      const rawNextUsername = hasUsernameField ? (updates.username || '').trim() : prevUsername;
      const cleanUsername = rawNextUsername ? normalizeUsername(rawNextUsername) : '';

      if (cleanUsername && !USERNAME_PATTERN.test(cleanUsername)) {
        throw new Error('ইউজারনেমে শুধু ইংরেজি ছোট হাতের অক্ষর, সংখ্যা বা _ ব্যবহার করো (৩–২৪ অক্ষর)।');
      }

      const changingUsername = hasUsernameField && cleanUsername !== prevUsername;
      if (changingUsername && cleanUsername) {
        const claimSnap = await getDoc(doc(db, 'usernames', cleanUsername));
        if (claimSnap.exists() && claimSnap.data()?.uid !== user.uid) {
          throw new Error(`@${cleanUsername} ইউজারনেমটি আগেই কেউ নিয়েছে। অন্য একটি নাম দাও।`);
        }
      }

      const nextPhoto = (
        updates.photoURL !== undefined
          ? updates.photoURL
          : profile?.photoURL || user.photoURL || ''
      )
        .trim()
        .slice(0, FIELD_LIMITS.PHOTO_DATA_URL_MAX);

      const nextCover = (
        updates.coverURL !== undefined ? updates.coverURL : profile?.coverURL || ''
      )
        .trim()
        .slice(0, FIELD_LIMITS.COVER_DATA_URL_MAX);

      const cleanBio = updates.bio.trim().slice(0, FIELD_LIMITS.BIO_MAX);

      const payload: Record<string, unknown> = {
        displayName: cleanName,
        username: cleanUsername,
        photoURL: nextPhoto,
        coverURL: nextCover,
        studentClass: updates.studentClass,
        targetGroup: updates.targetGroup,
        bio: cleanBio,
        status: profile?.status || 'active',
        updatedAt: serverTimestamp(),
      };

      try {
        if (changingUsername) {
          const batch = writeBatch(db);
          if (prevUsername && USERNAME_PATTERN.test(prevUsername)) {
            batch.delete(doc(db, 'usernames', prevUsername));
          }
          if (cleanUsername) {
            batch.set(doc(db, 'usernames', cleanUsername), {
              uid: user.uid,
              username: cleanUsername,
              createdAt: serverTimestamp(),
            });
          }
          batch.update(userRef, payload);
          await batch.commit();
        } else {
          await updateDoc(userRef, payload);
        }

        setProfile((prev) =>
          prev
            ? {
                ...prev,
                displayName: cleanName,
                username: cleanUsername,
                photoURL: nextPhoto,
                coverURL: nextCover,
                studentClass: updates.studentClass,
                targetGroup: updates.targetGroup,
                bio: cleanBio,
                status: prev.status || 'active',
              }
            : prev
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, profile, isRemoved]
  );

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      if (snap.exists()) {
        setProfile(snap.data() as UserProfile);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
    }
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        signingIn,
        isSiteOwner,
        isAdmin,
        isRemoved,
        authError,
        welcomeMode,
        dismissWelcome,
        clearAuthError: () => setAuthError(''),
        signInWithGoogle,
        signOutUser,
        updateProfileData,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
