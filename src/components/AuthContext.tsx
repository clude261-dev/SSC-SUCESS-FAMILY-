import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import { ADMIN_EMAIL } from '../lib/constants';
import { FIELD_LIMITS, StudentClass, TargetGroup, UserProfile } from '../types';

export type WelcomeMode = 'setup' | 'returning' | null;

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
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
    studentClass: StudentClass;
    targetGroup: TargetGroup;
    bio: string;
  }) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [welcomeMode, setWelcomeMode] = useState<WelcomeMode>(null);
  const freshLoginRef = React.useRef(false);

  const isSiteOwner = Boolean(user?.emailVerified && user?.email === ADMIN_EMAIL);
  const isRemoved = !isSiteOwner && profile?.status === 'removed';
  const isAdmin = isSiteOwner || (!isRemoved && (profile?.role === 'admin' || profile?.role === 'owner'));

  const syncUserProfile = useCallback(async (firebaseUser: User) => {
    const userRef = doc(db, 'users', firebaseUser.uid);
    const ownerAccount = Boolean(firebaseUser.emailVerified && firebaseUser.email === ADMIN_EMAIL);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        // Seamless migration: ensure status field exists, only abraraminutshob@gmail.com holds 'owner'
        if (ownerAccount && (data.role !== 'owner' || data.status !== 'active')) {
          await updateDoc(userRef, {
            role: 'owner',
            status: 'active',
            updatedAt: serverTimestamp(),
          });
          const refreshed = await getDoc(userRef);
          if (refreshed.exists()) {
            setProfile(refreshed.data() as UserProfile);
            return;
          }
        } else if (!ownerAccount && data.role === 'owner') {
          await updateDoc(userRef, {
            role: 'member',
            status: 'active',
            updatedAt: serverTimestamp(),
          });
          const refreshed = await getDoc(userRef);
          if (refreshed.exists()) {
            setProfile(refreshed.data() as UserProfile);
            return;
          }
        } else if (!data.status) {
          await updateDoc(userRef, {
            status: 'active',
            updatedAt: serverTimestamp(),
          });
          const refreshed = await getDoc(userRef);
          if (refreshed.exists()) {
            setProfile(refreshed.data() as UserProfile);
            return;
          }
        }
        setProfile(data);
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

        // Store PII email strictly in owner-only private subcollection
        if (firebaseUser.email) {
          const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');
          try {
            await setDoc(privateRef, {
              uid: firebaseUser.uid,
              email: firebaseUser.email.slice(0, 200),
              createdAt: serverTimestamp(),
            });
          } catch (privateErr) {
            handleFirestoreError(privateErr, OperationType.CREATE, `users/${firebaseUser.uid}/private/info`);
          }
        }

        const freshSnap = await getDoc(userRef);
        if (freshSnap.exists()) {
          setProfile(freshSnap.data() as UserProfile);
        }
        // Brand-new account: trigger animated welcome + account name setup!
        setWelcomeMode('setup');
        return;
      }

      // Existing account: show setup if they never finished it on this device after fresh login,
      // otherwise show smooth returning welcome animation on fresh Google login.
      const onboardKey = `ssc_onboarded_${firebaseUser.uid}`;
      if (freshLoginRef.current) {
        freshLoginRef.current = false;
        if (!localStorage.getItem(onboardKey)) {
          setWelcomeMode('setup');
        } else {
          setWelcomeMode('returning');
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          await syncUserProfile(firebaseUser);
        } catch (err) {
          console.error('Profile sync failed:', err);
          setAuthError('প্রোফাইল লোড করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করো।');
        }
      } else {
        setProfile(null);
        setWelcomeMode(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [syncUserProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError('');
    try {
      freshLoginRef.current = true;
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      freshLoginRef.current = false;
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        return;
      }
      setAuthError('গুগল লগইন সম্পন্ন হয়নি। পপ-আপ ব্লকার বন্ধ রেখে আবার চেষ্টা করো।');
    }
  }, []);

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
      studentClass: StudentClass;
      targetGroup: TargetGroup;
      bio: string;
    }) => {
      if (!user || isRemoved) return;
      const userRef = doc(db, 'users', user.uid);
      const cleanName = updates.displayName.trim().slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX);
      if (!cleanName) return;

      const payload: Record<string, unknown> = {
        displayName: cleanName,
        photoURL: (user.photoURL || profile?.photoURL || '').slice(0, 500),
        studentClass: updates.studentClass,
        targetGroup: updates.targetGroup,
        bio: updates.bio.trim().slice(0, FIELD_LIMITS.BIO_MAX),
        status: profile?.status || 'active',
        updatedAt: serverTimestamp(),
      };

      try {
        await updateDoc(userRef, payload);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                displayName: cleanName,
                studentClass: updates.studentClass,
                targetGroup: updates.targetGroup,
                bio: updates.bio.trim().slice(0, FIELD_LIMITS.BIO_MAX),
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
