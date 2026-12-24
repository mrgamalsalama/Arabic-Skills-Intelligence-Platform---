import { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  Compass,
  CreditCard,
  Eye,
  FileCheck2,
  GraduationCap,
  HeartHandshake,
  HelpCircle,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Shield,
  Sparkles,
  Target,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { ROLE_METADATA, type UserRole } from '../../shared/rbac.ts';
import { AdminSecuritySettingsModal } from '../auth/AdminSecuritySettingsModal.tsx';
import { PWAInstallButton } from '../pwa/PWAInstallButton.tsx';
import { NotificationBellMenu } from './NotificationBellMenu.tsx';
import type { NavSection } from '../views/OverviewView.tsx';

interface AppShellProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onReplayOnboarding: () => void;
  children: React.ReactNode;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'لوحة التحكم',
  teacher: 'لوحة المعلم والواجبات',
  practice: 'التدريب التكيفي',
  masar: 'اختبارات مسار التكيفية',
  ai_tutor: 'المرشد الذكي التربوي',
  tracks: 'المسارات التعليمية',
  parent: 'بوابة ولي الأمر',
  reports: 'التقارير والتحليلات',
  skills: 'خريطة المهارات',
  questions: 'بنك الأسئلة',
  organizations: 'المؤسسات والمدارس',
  subscriptions: 'الاشتراكات والباقات',
  members: 'الأعضاء والصلاحيات',
  classrooms: 'الفصول الدراسية',
  audit: 'سجل الأحداث',
};

export function AppShell({
  activeSection,
  onSelectSection,
  onReplayOnboarding,
  children,
}: AppShellProps) {
  const {
    profile,
    memberships,
    allOrganizations,
    activeOrgId,
    realRole,
    activeRole,
    allowedPreviewRoles,
    canPreviewAnyRole,
    isPreviewRole,
    hasEffectiveActivePermission,
    setActiveOrgId,
    setPreviewRole,
    lockAdminSession,
    logout,
  } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [helpMenuOpen, setHelpMenuOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  const isRealSuperAdmin = realRole === 'platform_super_admin';
  const showSuperAdminControls = isRealSuperAdmin && !isPreviewRole;

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    {
      id: 'overview',
      label: 'لوحة التحكم',
      icon: LayoutDashboard,
      visible: true,
    },
    {
      id: 'teacher',
      label: 'لوحة المعلم والواجبات',
      icon: ClipboardList,
      visible:
        hasEffectiveActivePermission('teacher:view_own_classrooms') ||
        hasEffectiveActivePermission('academic:view_all_classrooms'),
    },
    {
      id: 'practice',
      label: 'التدريب التكيفي',
      icon: Target,
      visible: activeRole === 'student' || activeRole === 'platform_super_admin',
    },
    {
      id: 'masar',
      label: 'اختبارات مسار',
      icon: Compass,
      visible:
        activeRole === 'platform_super_admin' ||
        activeRole === 'organization_admin' ||
        activeRole === 'academic_supervisor' ||
        activeRole === 'teacher' ||
        activeRole === 'student',
    },
    {
      id: 'ai_tutor',
      label: 'المرشد الذكي',
      icon: Sparkles,
      visible:
        activeRole === 'student' ||
        activeRole === 'teacher' ||
        activeRole === 'academic_supervisor' ||
        activeRole === 'platform_super_admin',
    },
    {
      id: 'parent',
      label: 'بوابة ولي الأمر',
      icon: HeartHandshake,
      visible: activeRole === 'parent' || activeRole === 'platform_super_admin',
    },
    {
      id: 'reports',
      label: 'التقارير والتحليلات',
      icon: BarChart3,
      visible: hasEffectiveActivePermission('org:view_reports'),
    },
    {
      id: 'tracks',
      label: 'المسارات التعليمية',
      icon: Layers,
      visible: true,
    },
    {
      id: 'skills',
      label: 'خريطة المهارات',
      icon: BookOpen,
      visible: activeRole !== 'student' && activeRole !== 'parent',
    },
    {
      id: 'questions',
      label: 'بنك الأسئلة',
      icon: FileCheck2,
      visible:
        activeRole === 'platform_super_admin' ||
        activeRole === 'academic_supervisor' ||
        activeRole === 'teacher' ||
        hasEffectiveActivePermission('academic:review_content'),
    },
    {
      id: 'organizations',
      label: activeRole === 'platform_super_admin' ? 'المؤسسات والمدارس' : 'إعدادات المؤسسة',
      icon: Building2,
      visible:
        hasEffectiveActivePermission('platform:manage_organizations') ||
        hasEffectiveActivePermission('org:manage_settings'),
    },
    {
      id: 'subscriptions',
      label: 'الاشتراكات والباقات',
      icon: CreditCard,
      visible:
        hasEffectiveActivePermission('platform:manage_subscriptions') ||
        hasEffectiveActivePermission('org:manage_settings'),
    },
    {
      id: 'members',
      label: 'الأعضاء والصلاحيات',
      icon: Users,
      visible:
        hasEffectiveActivePermission('org:manage_members') ||
        hasEffectiveActivePermission('academic:view_all_classrooms') ||
        activeRole === 'academic_supervisor',
    },
    {
      id: 'classrooms',
      label: 'الفصول الدراسية',
      icon: GraduationCap,
      visible:
        hasEffectiveActivePermission('org:manage_classrooms') ||
        hasEffectiveActivePermission('academic:view_all_classrooms') ||
        hasEffectiveActivePermission('teacher:view_own_classrooms'),
    },
    {
      id: 'audit',
      label: 'سجل الأحداث',
      icon: Shield,
      visible: hasEffectiveActivePermission('org:view_audit_logs'),
    },
  ];

  const orgOptions = isRealSuperAdmin
    ? allOrganizations.map((o) => ({ id: o.id, name: o.name }))
    : memberships.map((m) => ({ id: m.organizationId, name: m.organizationName }));

  const handleNavClick = (section: NavSection) => {
    onSelectSection(section);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F7F9FA] text-slate-900 flex">
      {/* Desktop RTL Sidebar (Right side in RTL) */}
      <aside
        data-tour-id="sidebar-nav"
        className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-white border-l border-slate-200 sticky top-0 h-screen"
      >
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#0F5C5C] text-white flex items-center justify-center font-display font-bold text-sm shrink-0">
            م
          </div>
          <span className="font-display font-bold text-base text-slate-900 truncate">
            منصة المهارات العربية
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="التنقل الرئيسي">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-teal-50 text-[#0F5C5C]'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        {/* User Footer inside Sidebar */}
        <div className="p-4 border-t border-slate-200 space-y-2.5 shrink-0">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate">
              {profile?.fullName}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {ROLE_METADATA[activeRole].labelAr}
            </div>
          </div>

          {showSuperAdminControls && (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setSecurityModalOpen(true)}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#0F5C5C] bg-teal-50/70 hover:bg-teal-50 border border-teal-200/80 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>أمان البوابة</span>
              </button>
              <button
                type="button"
                onClick={() => void lockAdminSession()}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>قفل الجلسة</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col z-50 border-l border-slate-200">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display font-bold text-base text-slate-900">
                منصة المهارات العربية
              </span>
              <button
                type="button"
                aria-label="إغلاق القائمة"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems
                .filter((item) => item.visible)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                        active
                          ? 'bg-teal-50 text-[#0F5C5C]'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-2">
              {showSuperAdminControls && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setSecurityModalOpen(true);
                    }}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#0F5C5C] bg-teal-50/70 border border-teal-200/80 rounded-lg"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>أمان البوابة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void lockAdminSession();
                    }}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>قفل الجلسة</span>
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (Clean 3-zone SaaS Workspace Header) */}
        <header
          data-tour-id="top-header"
          className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30"
        >
          {/* Zone 1: Mobile menu button + Contextual Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="فتح القائمة"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -mr-2 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                {ROLE_METADATA[activeRole].shortAr}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {SECTION_TITLES[activeSection]}
              </span>
            </div>
          </div>

          {/* Zone 2: Tenant (Organization) Switcher */}
          <div className="flex items-center gap-3 shrink-0">
            {orgOptions.length > 0 && (
              <div data-tour-id="org-switcher" className="flex items-center gap-2">
                <label htmlFor="org-select" className="sr-only">
                  اختيار المؤسسة
                </label>
                <select
                  id="org-select"
                  value={activeOrgId ?? ''}
                  onChange={(e) =>
                    setActiveOrgId(e.target.value ? Number(e.target.value) : null)
                  }
                  className="max-w-[180px] sm:max-w-[240px] px-3 py-1.5 text-xs font-medium text-slate-800 bg-[#F7F9FA] border border-slate-300 rounded-lg truncate"
                >
                  {orgOptions.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* PWA Install Action (only visible when installable or on iOS outside standalone) */}
            <PWAInstallButton />

            {/* Closed-Loop Role-Aware Notification Bell */}
            <NotificationBellMenu
              organizationId={activeOrgId}
              activeRole={activeRole}
              onNavigate={onSelectSection}
            />

            {/* Zone 3: Help Menu (Replay Interactive Onboarding + Role Guide Preview for Super Admin) */}
            <div className="relative" data-tour-id="help-menu">
              <button
                type="button"
                onClick={() => setHelpMenuOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <HelpCircle className="w-4 h-4 text-[#0F5C5C]" />
                <span>مساعدة</span>
              </button>

              {helpMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setHelpMenuOpen(false)}
                  />
                  <div className="absolute left-0 mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-lg py-2 z-40">
                    <button
                      type="button"
                      onClick={() => {
                        setHelpMenuOpen(false);
                        onReplayOnboarding();
                      }}
                      className="w-full px-4 py-2.5 text-right text-xs font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Compass className="w-4 h-4 text-[#0F5C5C] shrink-0" />
                      <span>إعادة عرض دليل الاستخدام</span>
                    </button>

                    {canPreviewAnyRole && (
                      <div className="mt-1 pt-2 border-t border-slate-100">
                        <div className="px-4 py-1 text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5" />
                          <span>معاينة واجهة الأدوار التابعة</span>
                        </div>
                        {allowedPreviewRoles.map((r: UserRole) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              setPreviewRole(r === realRole ? null : r);
                              onSelectSection('overview');
                              setHelpMenuOpen(false);
                            }}
                            className={`w-full px-4 py-1.5 text-right text-xs transition-colors cursor-pointer ${
                              activeRole === r
                                ? 'bg-teal-50 text-[#0F5C5C] font-semibold'
                                : 'text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {ROLE_METADATA[r].labelAr}
                            {r === realRole ? ' (دورك الأساسي)' : ''}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Hierarchical Role Preview Notice */}
        {isPreviewRole && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-8 py-2.5 flex items-center justify-between gap-4 text-xs text-amber-950">
            <span>
              أنت تعاين حاليًا واجهة ودليل الاستخدام لدور{' '}
              <strong>{ROLE_METADATA[activeRole].labelAr}</strong> بصلاحيات هذا الدور فقط.
            </span>
            <button
              type="button"
              onClick={() => {
                setPreviewRole(null);
                onSelectSection('overview');
              }}
              className="font-semibold underline hover:text-amber-900 whitespace-nowrap cursor-pointer"
            >
              العودة لدور {ROLE_METADATA[realRole].labelAr}
            </button>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>

      {securityModalOpen && isRealSuperAdmin && (
        <AdminSecuritySettingsModal onClose={() => setSecurityModalOpen(false)} />
      )}
    </div>
  );
}
