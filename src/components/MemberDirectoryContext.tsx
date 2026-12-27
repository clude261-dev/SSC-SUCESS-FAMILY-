import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { UserProfile } from '../types';
import { useAuth } from './AuthContext';

export interface ResolvedMember {
  uid: string;
  displayName: string;
  username?: string;
  photoURL?: string;
  studentClass?: string;
  role?: UserProfile['role'];
}

interface MemberDirectoryContextValue {
  members: UserProfile[];
  memberMap: Map<string, UserProfile>;
  resolveMember: (
    uid?: string,
    fallbackName?: string,
    fallbackPhoto?: string
  ) => ResolvedMember;
}

const MemberDirectoryContext = createContext<MemberDirectoryContextValue | null>(null);

export function MemberDirectoryProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, authReady } = useAuth();
  const [members, setMembers] = useState<UserProfile[]>([]);

  useEffect(() => {
    if (!authReady || !user) {
      setMembers([]);
      return;
    }

    const q = query(
      collection(db, 'users'),
      where('visibility', '==', 'group'),
      limit(500)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as UserProfile)
          .filter((m) => m.status !== 'removed');
        const roleRank: Record<string, number> = { owner: 0, admin: 1, member: 2 };
        list.sort((a, b) => {
          const rankDiff = (roleRank[a.role] ?? 2) - (roleRank[b.role] ?? 2);
          if (rankDiff !== 0) return rankDiff;
          return (a.displayName || '').localeCompare(b.displayName || '');
        });
        setMembers(list);
      },
      (err) => {
        console.warn('Member directory sync skipped:', err);
      }
    );

    return unsub;
  }, [authReady, user]);

  // Always prefer the freshest local profile snapshot for the current signed-in user
  const mergedMembers = useMemo(() => {
    if (!profile) return members;
    let found = false;
    const next = members.map((m) => {
      if (m.uid === profile.uid) {
        found = true;
        return profile;
      }
      return m;
    });
    if (!found && profile.status !== 'removed') {
      next.unshift(profile);
    }
    return next;
  }, [members, profile]);

  const memberMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const m of mergedMembers) {
      map.set(m.uid, m);
    }
    return map;
  }, [mergedMembers]);

  const resolveMember = useCallback(
    (uid?: string, fallbackName?: string, fallbackPhoto?: string): ResolvedMember => {
      if (uid) {
        const found = memberMap.get(uid);
        if (found) {
          return {
            uid: found.uid,
            displayName: found.displayName || fallbackName || 'সদস্য',
            username: found.username,
            photoURL: found.photoURL || fallbackPhoto || '',
            studentClass: found.studentClass,
            role: found.role,
          };
        }
      }
      return {
        uid: uid || '',
        displayName: fallbackName || 'সদস্য',
        photoURL: fallbackPhoto || '',
      };
    },
    [memberMap]
  );

  return (
    <MemberDirectoryContext.Provider value={{ members: mergedMembers, memberMap, resolveMember }}>
      {children}
    </MemberDirectoryContext.Provider>
  );
}

export function useMemberDirectory(): MemberDirectoryContextValue {
  const ctx = useContext(MemberDirectoryContext);
  if (!ctx) throw new Error('useMemberDirectory must be used inside MemberDirectoryProvider');
  return ctx;
}
