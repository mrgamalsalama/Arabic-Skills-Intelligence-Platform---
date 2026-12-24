import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { AdminPortalScreen } from './components/auth/AdminPortalScreen.tsx';
import { SignInScreen } from './components/auth/SignInScreen.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { AppShell } from './components/layout/AppShell.tsx';
import { InteractiveOnboardingGuide } from './components/onboarding/InteractiveOnboardingGuide.tsx';
import type { NavSection } from './components/views/OverviewView.tsx';
import { OfflineIndicator } from './components/pwa/OfflineIndicator.tsx';
import type { TrackType } from './shared/skills.ts';

const OverviewView = lazy(() =>
  import('./components/views/OverviewView.tsx').then((m) => ({ default: m.OverviewView }))
);
const PracticeHubView = lazy(() =>
  import('./components/views/PracticeHubView.tsx').then((m) => ({ default: m.PracticeHubView }))
);
const QuestionBankView = lazy(() =>
  import('./components/views/QuestionBankView.tsx').then((m) => ({ default: m.QuestionBankView }))
);
const SkillsMapView = lazy(() =>
  import('./components/views/SkillsMapView.tsx').then((m) => ({ default: m.SkillsMapView }))
);
const OrganizationsView = lazy(() =>
  import('./components/views/OrganizationsView.tsx').then((m) => ({ default: m.OrganizationsView }))
);
const MembersView = lazy(() =>
  import('./components/views/MembersView.tsx').then((m) => ({ default: m.MembersView }))
);
const ClassroomsView = lazy(() =>
  import('./components/views/ClassroomsView.tsx').then((m) => ({ default: m.ClassroomsView }))
);
const AuditLogsView = lazy(() =>
  import('./components/views/AuditLogsView.tsx').then((m) => ({ default: m.AuditLogsView }))
);
const TeacherWorkspaceView = lazy(() =>
  import('./components/views/TeacherWorkspaceView.tsx').then((m) => ({
    default: m.TeacherWorkspaceView,
  }))
);
const ParentPortalView = lazy(() =>
  import('./components/views/ParentPortalView.tsx').then((m) => ({ default: m.ParentPortalView }))
);
const ExecutiveReportsView = lazy(() =>
  import('./components/views/ExecutiveReportsView.tsx').then((m) => ({
    default: m.ExecutiveReportsView,
  }))
);
const TracksHubView = lazy(() =>
  import('./components/views/TracksHubView.tsx').then((m) => ({ default: m.TracksHubView }))
);
const SubscriptionsView = lazy(() =>
  import('./components/views/SubscriptionsView.tsx').then((m) => ({
    default: m.SubscriptionsView,
  }))
);
const AiTutorView = lazy(() =>
  import('./components/views/AiTutorView.tsx').then((m) => ({ default: m.AiTutorView }))
);
const MasarView = lazy(() =>
  import('./components/views/MasarView.tsx').then((m) => ({ default: m.MasarView }))
);

function SectionLoadingFallback() {
  return (
    <div className="min-h-[360px] flex items-center justify-center p-8">
      <div className="text-center space-y-3">
        <div className="w-9 h-9 rounded-xl bg-[#0F5C5C]/10 border border-[#0F5C5C]/20 flex items-center justify-center mx-auto">
          <div className="w-4 h-4 rounded-full border-2 border-[#0F5C5C] border-t-transparent animate-spin" />
        </div>
        <p className="text-sm text-slate-600">جاري تحميل القسم...</p>
      </div>
    </div>
  );
}

function PlatformWorkspace() {
  const {
    firebaseUser,
    profile,
    isAdminPortalUnlocked,
    activeOrgId,
    activeRole,
    hasEffectiveActivePermission,
    loading,
    error,
    refreshSession,
  } = useAuth();
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [skillsSubjectFilter, setSkillsSubjectFilter] = useState<string>('all');
  const [selectedTrackParam, setSelectedTrackParam] = useState<TrackType | undefined>(undefined);
  const [questionsSkillFilter, setQuestionsSkillFilter] = useState<number | undefined>(undefined);
  const [questionsUnitFilter, setQuestionsUnitFilter] = useState<number | undefined>(undefined);
  const [practiceSkillFilter, setPracticeSkillFilter] = useState<number | undefined>(undefined);
  const [manualOnboardingSignal, setManualOnboardingSignal] = useState(0);
  const lastAutoRoutedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Role-smart landing: open the primary workspace directly for students, teachers, and parents
  useEffect(() => {
    if (!profile) {
      lastAutoRoutedKeyRef.current = null;
      return;
    }
    const routeKey = `${profile.id}:${activeRole}`;
    if (lastAutoRoutedKeyRef.current === routeKey) return;
    lastAutoRoutedKeyRef.current = routeKey;

    if (activeRole === 'student') {
      setActiveSection('practice');
    } else if (activeRole === 'teacher') {
      setActiveSection('teacher');
    } else if (activeRole === 'parent') {
      setActiveSection('parent');
    } else {
      setActiveSection('overview');
    }
  }, [profile, activeRole]);

  const navigateToPath = useCallback((nextPath: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  const isAdminRoute = pathname === '/admin-portal' || pathname.startsWith('/admin-portal/');

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F9FA] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-[#0F5C5C] text-white font-display font-bold text-lg flex items-center justify-center mx-auto">
            م
          </div>
          <p className="text-sm text-slate-600">جاري تجهيز مساحة منصة المهارات العربية...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    if (isAdminRoute) {
      return (
        <AdminPortalScreen
          isAdminRoute
          onNavigateHome={() => navigateToPath('/')}
        />
      );
    }
    return <SignInScreen onOpenAdminPortal={() => navigateToPath('/admin-portal')} />;
  }

  if (error && !profile) {
    return (
      <div className="min-h-screen bg-[#F7F9FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
          <h1 className="font-display text-lg font-bold text-slate-900">
            تعذّر تحميل بيانات الجلسة
          </h1>
          <p className="text-sm text-slate-600">{error}</p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return isAdminRoute ? (
      <AdminPortalScreen isAdminRoute onNavigateHome={() => navigateToPath('/')} />
    ) : (
      <SignInScreen onOpenAdminPortal={() => navigateToPath('/admin-portal')} />
    );
  }

  // Non-owner trying to access /admin-portal sees dedicated access-denied gate
  if (isAdminRoute && profile.platformRole !== 'platform_super_admin') {
    return <AdminPortalScreen isAdminRoute onNavigateHome={() => navigateToPath('/')} />;
  }

  // Platform Super Admin MUST unlock with personal security PIN regardless of entry URL
  if (profile.platformRole === 'platform_super_admin' && !isAdminPortalUnlocked) {
    return (
      <AdminPortalScreen
        isAdminRoute={isAdminRoute}
        onNavigateHome={() => navigateToPath('/')}
      />
    );
  }

  const handleOpenOnboarding = () => {
    setActiveSection('overview');
    setManualOnboardingSignal((n) => n + 1);
  };

  const canAccessQuestionBank =
    activeRole === 'platform_super_admin' ||
    activeRole === 'academic_supervisor' ||
    activeRole === 'teacher' ||
    hasEffectiveActivePermission('academic:review_content');

  const canAccessPractice =
    activeRole === 'student' || activeRole === 'platform_super_admin';

  const canAccessSkillsMap = activeRole !== 'student' && activeRole !== 'parent';

  const canAccessAiTutor =
    activeRole === 'student' ||
    activeRole === 'teacher' ||
    activeRole === 'academic_supervisor' ||
    activeRole === 'platform_super_admin';

  const handleNavigate = (section: NavSection, param?: string) => {
    if (section === 'skills' && param) {
      setSkillsSubjectFilter(param);
    } else if (section === 'skills') {
      setSkillsSubjectFilter('all');
    }
    if (
      section === 'tracks' &&
      (param === 'micro_skills' ||
        param === 'linguistic_foundations' ||
        param === 'graded_grammar')
    ) {
      setSelectedTrackParam(param);
    } else if (section === 'tracks') {
      setSelectedTrackParam(undefined);
    }
    if (section === 'questions') {
      setQuestionsSkillFilter(undefined);
      setQuestionsUnitFilter(undefined);
    }
    if (section === 'practice') {
      setPracticeSkillFilter(undefined);
    }
    setActiveSection(section);
  };

  const handleOpenSkillQuestions = (skillId: number) => {
    if (!canAccessQuestionBank) return;
    setQuestionsUnitFilter(undefined);
    setQuestionsSkillFilter(skillId);
    setActiveSection('questions');
  };

  const handleOpenUnitQuestions = (unitId: number) => {
    if (!canAccessQuestionBank) return;
    setQuestionsSkillFilter(undefined);
    setQuestionsUnitFilter(unitId);
    setActiveSection('questions');
  };

  const handleStartSkillPractice = (skillId: number) => {
    if (!canAccessPractice) return;
    setPracticeSkillFilter(skillId);
    setActiveSection('practice');
  };

  // Guard view rendering strictly against active role & effective permissions (server enforces independently too)
  const renderSection = () => {
    if (
      activeSection === 'teacher' &&
      (hasEffectiveActivePermission('teacher:view_own_classrooms') ||
        hasEffectiveActivePermission('academic:view_all_classrooms'))
    ) {
      return <TeacherWorkspaceView onNavigate={(sec) => handleNavigate(sec)} />;
    }
    if (activeSection === 'practice' && canAccessPractice) {
      return <PracticeHubView initialSkillId={practiceSkillFilter} />;
    }
    if (
      activeSection === 'masar' &&
      (activeRole === 'platform_super_admin' ||
        activeRole === 'organization_admin' ||
        activeRole === 'academic_supervisor' ||
        activeRole === 'teacher' ||
        activeRole === 'student')
    ) {
      return (
        <MasarView
          onStartPracticeSkill={canAccessPractice ? handleStartSkillPractice : undefined}
        />
      );
    }
    if (activeSection === 'ai_tutor' && canAccessAiTutor) {
      return <AiTutorView onNavigate={(sec) => handleNavigate(sec)} />;
    }
    if (
      activeSection === 'parent' &&
      (activeRole === 'parent' || activeRole === 'platform_super_admin')
    ) {
      return <ParentPortalView onNavigate={(sec) => handleNavigate(sec)} />;
    }
    if (activeSection === 'reports' && hasEffectiveActivePermission('org:view_reports')) {
      return <ExecutiveReportsView />;
    }
    if (activeSection === 'tracks') {
      return (
        <TracksHubView
          initialTrack={selectedTrackParam}
          onStartSkillPractice={canAccessPractice ? handleStartSkillPractice : undefined}
          onOpenSkillsMap={
            canAccessSkillsMap ? (subjectCode) => handleNavigate('skills', subjectCode) : undefined
          }
          onOpenUnitQuestions={canAccessQuestionBank ? handleOpenUnitQuestions : undefined}
        />
      );
    }
    if (activeSection === 'skills' && canAccessSkillsMap) {
      return (
        <SkillsMapView
          initialSubjectFilter={skillsSubjectFilter}
          onOpenSkillQuestions={canAccessQuestionBank ? handleOpenSkillQuestions : undefined}
          onStartSkillPractice={canAccessPractice ? handleStartSkillPractice : undefined}
        />
      );
    }
    if (activeSection === 'questions' && canAccessQuestionBank) {
      return (
        <QuestionBankView
          initialSkillId={questionsSkillFilter}
          initialUnitId={questionsUnitFilter}
        />
      );
    }
    if (
      activeSection === 'organizations' &&
      (hasEffectiveActivePermission('platform:manage_organizations') ||
        hasEffectiveActivePermission('org:manage_settings'))
    ) {
      return <OrganizationsView />;
    }
    if (
      activeSection === 'subscriptions' &&
      (hasEffectiveActivePermission('platform:manage_subscriptions') ||
        hasEffectiveActivePermission('org:manage_settings'))
    ) {
      return <SubscriptionsView />;
    }
    if (
      activeSection === 'members' &&
      (hasEffectiveActivePermission('org:manage_members') ||
        hasEffectiveActivePermission('academic:view_all_classrooms') ||
        activeRole === 'academic_supervisor')
    ) {
      return <MembersView />;
    }
    if (
      activeSection === 'classrooms' &&
      (hasEffectiveActivePermission('org:manage_classrooms') ||
        hasEffectiveActivePermission('academic:view_all_classrooms') ||
        hasEffectiveActivePermission('teacher:view_own_classrooms'))
    ) {
      return <ClassroomsView />;
    }
    if (activeSection === 'audit' && hasEffectiveActivePermission('org:view_audit_logs')) {
      return <AuditLogsView />;
    }
    return (
      <OverviewView
        onNavigate={handleNavigate}
        onOpenOnboarding={handleOpenOnboarding}
      />
    );
  };

  return (
    <AppShell
      activeSection={activeSection}
      onSelectSection={(sec) => handleNavigate(sec)}
      onReplayOnboarding={handleOpenOnboarding}
    >
      <ErrorBoundary
        key={activeSection}
        scopeLabel={activeSection}
        onResetHome={() => handleNavigate('overview')}
      >
        <Suspense fallback={<SectionLoadingFallback />}>{renderSection()}</Suspense>
      </ErrorBoundary>

      <InteractiveOnboardingGuide
        organizationId={activeOrgId}
        role={activeRole}
        manualOpenSignal={manualOnboardingSignal}
      />
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary scopeLabel="root">
      <AuthProvider>
        <PlatformWorkspace />
        <OfflineIndicator />
      </AuthProvider>
    </ErrorBoundary>
  );
}
