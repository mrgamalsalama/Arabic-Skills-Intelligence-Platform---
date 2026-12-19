import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import {
  apiClient,
  clearAdminElevationToken,
  registerAdminPinRequiredHandler,
  setAdminElevationToken,
} from '../lib/apiClient.ts';
import {
  canPreviewRole,
  getAllowedPreviewRoles,
  hasEffectivePermission,
  hasPermission,
  sanitizeDelegatedPermissions,
  type Permission,
  type UserRole,
} from '../shared/rbac.ts';
import type {
  AdminSecurityStatusDto,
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
  adminSecurity: AdminSecurityStatusDto | null;
  isAdminPortalUnlocked: boolean;
  activeOrgId: number | null;
  activeOrgName: string | null;
  realRole: UserRole;
  activeRole: UserRole;
  activeDelegatedPermissions: Permission[];
  allowedPreviewRoles: readonly UserRole[];
  canPreviewAnyRole: boolean;
  isPreviewRole: boolean;
  hasEffectiveActivePermission: (permission: Permission) => boolean;
  loading: boolean;
  signingIn: boolean;
  error: string | null;
  setActiveOrgId: (orgId: number | null) => void;
  setPreviewRole: (role: UserRole | null) => void;
  refreshSession: () => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  unlockAdminWithPin: (pin: string) => Promise<void>;
  setupInitialAdminPin: (pin: string) => Promise<void>;
  changeAdminPin: (currentPin: string, newPin: string) => Promise<void>;
  lockAdminSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfileDto | null>(null);
  const [memberships, setMemberships] = useState<MembershipDto[]>([]);
  const [allOrganizations, setAllOrganizations] = useState<OrganizationSummaryDto[]>([]);
  const [subjects, setSubjects] = useState<SubjectDto[]>([]);
  const [adminSecurity, setAdminSecurity] = useState<AdminSecurityStatusDto | null>(null);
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
      setAdminSecurity(meData.adminSecurity ?? null);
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
    registerAdminPinRequiredHandler(() => {
      setAdminSecurity((prev) => (prev ? { ...prev, unlocked: false, expiresAt: null } : prev));
      setAllOrganizations([]);
    });
    return () => registerAdminPinRequiredHandler(null);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setLoading(true);
        await loadSessionData();
        setLoading(false);
      } else {
        clearAdminElevationToken();
        setProfile(null);
        setMemberships([]);
        setAllOrganizations([]);
        setSubjects([]);
        setAdminSecurity(null);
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

  const unlockAdminWithPin = useCallback(
    async (pin: string) => {
      const res = await apiClient.verifyAdminPin(pin);
      setAdminElevationToken(res.token);
      await loadSessionData();
    },
    [loadSessionData]
  );

  const setupInitialAdminPin = useCallback(
    async (pin: string) => {
      const res = await apiClient.setupAdminPin(pin);
      setAdminElevationToken(res.token);
      await loadSessionData();
    },
    [loadSessionData]
  );

  const changeAdminPin = useCallback(
    async (currentPin: string, newPin: string) => {
      const res = await apiClient.changeAdminPin(currentPin, newPin);
      setAdminElevationToken(res.token);
      const nextStatus = await apiClient.getAdminSecurityStatus();
      setAdminSecurity(nextStatus);
    },
    []
  );

  const lockAdminSession = useCallback(async () => {
    try {
      await apiClient.lockAdminSession();
    } catch {
      // Clear local memory token regardless of transient network errors
    } finally {
      clearAdminElevationToken();
      setAllOrganizations([]);
      setPreviewRoleState(null);
      setAdminSecurity((prev) =>
        prev ? { ...prev, unlocked: false, expiresAt: null } : prev
      );
    }
  }, []);

  const logout = useCallback(async () => {
    clearAdminElevationToken();
    setAdminSecurity(null);
    await signOut(auth);
  }, []);

  const setActiveOrgId = useCallback((orgId: number | null) => {
    setActiveOrgIdState(orgId);
    setPreviewRoleState(null);
  }, []);

  const isAdminPortalUnlocked = useMemo(() => {
    if (!profile) return false;
    if (profile.platformRole !== 'platform_super_admin') return true;
    return Boolean(adminSecurity?.unlocked);
  }, [profile, adminSecurity]);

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

  const activeDelegatedPermissions: Permission[] = useMemo(() => {
    if (realRole === 'platform_super_admin') return [];
    const activeMembership = memberships.find((m) => m.organizationId === activeOrgId);
    return sanitizeDelegatedPermissions(realRole, activeMembership?.delegatedPermissions);
  }, [realRole, memberships, activeOrgId]);

  const allowedPreviewRoles = useMemo(() => getAllowedPreviewRoles(realRole), [realRole]);
  const canPreviewAnyRole = allowedPreviewRoles.length > 1;

  const setPreviewRole = useCallback(
    (role: UserRole | null) => {
      if (role === null || role === realRole) {
        setPreviewRoleState(null);
        return;
      }
      if (!canPreviewRole(realRole, role)) {
        return;
      }
      setPreviewRoleState(role);
    },
    [realRole]
  );

  useEffect(() => {
    if (previewRole !== null && !canPreviewRole(realRole, previewRole)) {
      setPreviewRoleState(null);
    }
  }, [previewRole, realRole]);

  const isPreviewRole = previewRole !== null && previewRole !== realRole;
  const activeRole: UserRole = isPreviewRole ? previewRole : realRole;

  // CRITICAL: When previewing another role, evaluate ONLY the previewed role's base permissions
  // so no elevated or delegated privileges from the real actor ever leak into the previewed UI.
  const hasEffectiveActivePermission = useCallback(
    (permission: Permission): boolean => {
      if (isPreviewRole) {
        return hasPermission(activeRole, permission);
      }
      return hasEffectivePermission(activeRole, permission, activeDelegatedPermissions);
    },
    [isPreviewRole, activeRole, activeDelegatedPermissions]
  );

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
    adminSecurity,
    isAdminPortalUnlocked,
    activeOrgId,
    activeOrgName,
    realRole,
    activeRole,
    activeDelegatedPermissions,
    allowedPreviewRoles,
    canPreviewAnyRole,
    isPreviewRole,
    hasEffectiveActivePermission,
    loading,
    signingIn,
    error,
    setActiveOrgId,
    setPreviewRole,
    refreshSession: loadSessionData,
    loginWithGoogle,
    unlockAdminWithPin,
    setupInitialAdminPin,
    changeAdminPin,
    lockAdminSession,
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
