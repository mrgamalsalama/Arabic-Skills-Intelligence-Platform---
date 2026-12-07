import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { apiClient } from '../lib/apiClient.ts';
import type { UserRole } from '../shared/rbac.ts';
import type {
  MembershipDto,
  OrganizationSummaryDto,
  SubjectDto,
  UserProfileDto,
} from '../shared/types.ts';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfileDto | null;
  memberships: MembershipDto[];
  allOrganizations: OrganizationSummaryDto[];
  subjects: SubjectDto[];
  activeOrgId: number | null;
  activeOrgName: string | null;
  activeRole: UserRole;
  isPreviewRole: boolean;
  loading: boolean;
  signingIn: boolean;
  error: string | null;
  setActiveOrgId: (orgId: number | null) => void;
  setPreviewRole: (role: UserRole | null) => void;
  refreshSession: () => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [memberships, setMemberships] = useState<MembershipDto[]>([]);
  const [allOrganizations, setAllOrganizations] = useState<OrganizationSummaryDto[]>([]);
  const [subjects, setSubjects] = useState<SubjectDto[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<number | null>(null);
  const [previewRole, setPreviewRoleState] = useState<UserRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSessionData = useCallback(async () => {
    try {
      setError(null);
      const meData = await apiClient.getMe();
      const subjectsData = await apiClient.getSubjects();

      setProfile(meData.user);
      setMemberships(meData.memberships);
      setAllOrganizations(meData.allOrganizations);
      setSubjects(subjectsData.subjects);

      setActiveOrgIdState((current) => {
        if (current !== null) {
          const existsInAll = meData.allOrganizations.some((o) => o.id === current);
          const existsInMember = meData.memberships.some((m) => m.organizationId === current);
          if (existsInAll || existsInMember) return current;
        }
        if (meData.memberships.length > 0) {
          return meData.memberships[0].organizationId;
        }
        if (meData.allOrganizations.length > 0) {
          return meData.allOrganizations[0].id;
        }
        return null;
      });
    } catch (err) {
      console.error('Failed to load session data:', err);
      setError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات الجلسة.');
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setLoading(true);
        await loadSessionData();
        setLoading(false);
      } else {
        setProfile(null);
        setMemberships([]);
        setAllOrganizations([]);
        setSubjects([]);
        setActiveOrgIdState(null);
        setPreviewRoleState(null);
        setLoading(false);
      }
    });
    return () => unsubscribe();
  }, [loadSessionData]);

  const loginWithGoogle = useCallback(async () => {
    try {
      setSigningIn(true);
      setError(null);
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setError('تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.');
      } else {
        setError('تعذّر إتمام تسجيل الدخول بحساب Google. يرجى المحاولة مجددًا.');
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const setActiveOrgId = useCallback((orgId: number | null) => {
    setActiveOrgIdState(orgId);
  }, []);

  const setPreviewRole = useCallback(
    (role: UserRole | null) => {
      // Only platform_super_admin can preview other role experiences & onboarding guides
      if (profile?.platformRole !== 'platform_super_admin') {
        return;
      }
      setPreviewRoleState(role);
    },
    [profile?.platformRole]
  );

  const realRole: UserRole = useMemo(() => {
    if (profile?.platformRole === 'platform_super_admin') {
      return 'platform_super_admin';
    }
    const activeMembership = memberships.find((m) => m.organizationId === activeOrgId);
    if (activeMembership) {
      return activeMembership.role;
    }
    return memberships[0]?.role ?? 'student';
  }, [profile, memberships, activeOrgId]);

  const activeRole: UserRole = previewRole ?? realRole;

  const activeOrgName = useMemo(() => {
    if (activeOrgId === null) return null;
    const fromAll = allOrganizations.find((o) => o.id === activeOrgId);
    if (fromAll) return fromAll.name;
    const fromMem = memberships.find((m) => m.organizationId === activeOrgId);
    return fromMem?.organizationName ?? null;
  }, [activeOrgId, allOrganizations, memberships]);

  const value: AuthContextValue = {
    firebaseUser,
    profile,
    memberships,
    allOrganizations,
    subjects,
    activeOrgId,
    activeOrgName,
    activeRole,
    isPreviewRole: previewRole !== null && previewRole !== realRole,
    loading,
    signingIn,
    error,
    setActiveOrgId,
    setPreviewRole,
    refreshSession: loadSessionData,
    loginWithGoogle,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
