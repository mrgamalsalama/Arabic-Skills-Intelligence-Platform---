import { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { SignInScreen } from './components/auth/SignInScreen.tsx';
import { AppShell } from './components/layout/AppShell.tsx';
import { InteractiveOnboardingGuide } from './components/onboarding/InteractiveOnboardingGuide.tsx';
import { OverviewView, type NavSection } from './components/views/OverviewView.tsx';
import { SkillsMapView } from './components/views/SkillsMapView.tsx';
import { OrganizationsView } from './components/views/OrganizationsView.tsx';
import { MembersView } from './components/views/MembersView.tsx';
import { ClassroomsView } from './components/views/ClassroomsView.tsx';
import { AuditLogsView } from './components/views/AuditLogsView.tsx';
import { hasPermission } from './shared/rbac.ts';

function PlatformWorkspace() {
  const { firebaseUser, profile, activeOrgId, activeRole, loading, error, refreshSession } =
    useAuth();
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [skillsSubjectFilter, setSkillsSubjectFilter] = useState<string>('all');
  const [manualOnboardingSignal, setManualOnboardingSignal] = useState(0);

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
    return <SignInScreen />;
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
    return <SignInScreen />;
  }

  const handleOpenOnboarding = () => {
    setActiveSection('overview');
    setManualOnboardingSignal((n) => n + 1);
  };

  const handleNavigate = (section: NavSection, subjectCode?: string) => {
    if (section === 'skills' && subjectCode) {
      setSkillsSubjectFilter(subjectCode);
    } else if (section === 'skills') {
      setSkillsSubjectFilter('all');
    }
    setActiveSection(section);
  };

  // Guard view rendering strictly against active role permissions (server enforces independently too)
  const renderSection = () => {
    if (activeSection === 'skills') {
      return <SkillsMapView initialSubjectFilter={skillsSubjectFilter} />;
    }
    if (
      activeSection === 'organizations' &&
      (hasPermission(activeRole, 'platform:manage_organizations') ||
        hasPermission(activeRole, 'org:manage_settings'))
    ) {
      return <OrganizationsView />;
    }
    if (
      activeSection === 'members' &&
      (hasPermission(activeRole, 'org:manage_members') ||
        hasPermission(activeRole, 'academic:view_all_classrooms'))
    ) {
      return <MembersView />;
    }
    if (
      activeSection === 'classrooms' &&
      (hasPermission(activeRole, 'org:manage_classrooms') ||
        hasPermission(activeRole, 'academic:view_all_classrooms') ||
        hasPermission(activeRole, 'teacher:view_own_classrooms'))
    ) {
      return <ClassroomsView />;
    }
    if (activeSection === 'audit' && hasPermission(activeRole, 'org:view_audit_logs')) {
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
      {renderSection()}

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
    <AuthProvider>
      <PlatformWorkspace />
    </AuthProvider>
  );
}
