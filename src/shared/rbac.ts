export type UserRole =
  | 'platform_super_admin'
  | 'organization_admin'
  | 'academic_supervisor'
  | 'teacher'
  | 'student'
  | 'parent';

export type OrgRole = Exclude<UserRole, 'platform_super_admin'>;

export type Permission =
  | 'platform:manage_organizations'
  | 'platform:manage_subscriptions'
  | 'platform:manage_central_content'
  | 'platform:view_global_analytics'
  | 'org:manage_settings'
  | 'org:manage_members'
  | 'org:manage_classrooms'
  | 'org:view_reports'
  | 'org:view_audit_logs'
  | 'academic:review_content'
  | 'academic:view_all_classrooms'
  | 'teacher:view_own_classrooms'
  | 'teacher:manage_assignments'
  | 'student:practice_skills'
  | 'student:view_own_progress'
  | 'parent:view_children_progress';

export const ALL_ROLES: readonly UserRole[] = [
  'platform_super_admin',
  'organization_admin',
  'academic_supervisor',
  'teacher',
  'student',
  'parent',
] as const;

export const ORG_ROLES: readonly OrgRole[] = [
  'organization_admin',
  'academic_supervisor',
  'teacher',
  'student',
  'parent',
] as const;

export const ROLE_METADATA: Record<
  UserRole,
  {
    labelAr: string;
    shortAr: string;
    descriptionAr: string;
    workspaceTitleAr: string;
  }
> = {
  platform_super_admin: {
    labelAr: 'مدير المنصة العام',
    shortAr: 'إدارة المنصة',
    descriptionAr: 'إدارة المؤسسات التعليمية، الاشتراكات، خريطة المهارات المركزية، وحوكمة المنصة.',
    workspaceTitleAr: 'لوحة إدارة المنصة العامة',
  },
  organization_admin: {
    labelAr: 'مدير المدرسة / المؤسسة',
    shortAr: 'إدارة المدرسة',
    descriptionAr: 'إعداد المدرسة، إدارة المعلمين والطلاب والفصول، ومتابعة مؤشرات الإتقان المؤسسي.',
    workspaceTitleAr: 'لوحة مدير المؤسسة',
  },
  academic_supervisor: {
    labelAr: 'المشرف الأكاديمي',
    shortAr: 'الإشراف الأكاديمي',
    descriptionAr: 'تحليل أداء الصفوف والمهارات، متابعة الخطط العلاجية، ومراجعة جودة المحتوى.',
    workspaceTitleAr: 'لوحة المشرف الأكاديمي',
  },
  teacher: {
    labelAr: 'المعلم',
    shortAr: 'المعلم',
    descriptionAr: 'إدارة الفصول المسندة، متابعة إتقان الطلاب، وتشخيص أنماط الأخطاء وتوجيه العلاج.',
    workspaceTitleAr: 'لوحة المعلم',
  },
  student: {
    labelAr: 'الطالب',
    shortAr: 'الطالب',
    descriptionAr: 'التدريب التكيفي على مهارات اللغة العربية، متابعة الإتقان الشخصي، والاستفادة من المرشد الذكي.',
    workspaceTitleAr: 'مساحة الطالب التعليمية',
  },
  parent: {
    labelAr: 'ولي الأمر',
    shortAr: 'ولي الأمر',
    descriptionAr: 'متابعة تقدم الأبناء، قراءة تقارير الإتقان المبسطة، ومعرفة المهارات التي تحتاج إلى دعم.',
    workspaceTitleAr: 'بوابة ولي الأمر',
  },
};

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  platform_super_admin: [
    'platform:manage_organizations',
    'platform:manage_subscriptions',
    'platform:manage_central_content',
    'platform:view_global_analytics',
    'org:manage_settings',
    'org:manage_members',
    'org:manage_classrooms',
    'org:view_reports',
    'org:view_audit_logs',
    'academic:review_content',
    'academic:view_all_classrooms',
    'teacher:view_own_classrooms',
    'teacher:manage_assignments',
  ],
  organization_admin: [
    'org:manage_settings',
    'org:manage_members',
    'org:manage_classrooms',
    'org:view_reports',
    'org:view_audit_logs',
    'academic:view_all_classrooms',
  ],
  academic_supervisor: [
    'org:view_reports',
    'org:view_audit_logs',
    'academic:review_content',
    'academic:view_all_classrooms',
  ],
  teacher: [
    'teacher:view_own_classrooms',
    'teacher:manage_assignments',
  ],
  student: [
    'student:practice_skills',
    'student:view_own_progress',
  ],
  parent: [
    'parent:view_children_progress',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function canAccessOrganization(params: {
  platformRole: string;
  memberships: Array<{ organizationId: number; status: string }>;
  targetOrganizationId: number;
}): boolean {
  if (params.platformRole === 'platform_super_admin') {
    return true;
  }
  return params.memberships.some(
    (m) => m.organizationId === params.targetOrganizationId && m.status === 'active'
  );
}

export function isValidOrgRole(value: string): value is OrgRole {
  return (ORG_ROLES as readonly string[]).includes(value);
}

export function isValidUserRole(value: string): value is UserRole {
  return (ALL_ROLES as readonly string[]).includes(value);
}
