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
  | 'academic:publish_units'
  | 'academic:view_all_classrooms'
  | 'teacher:view_own_classrooms'
  | 'teacher:manage_assignments'
  | 'teacher:propose_units'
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
    descriptionAr:
      'إعداد المدرسة، إدارة المعلمين والطلاب والفصول، منح الصلاحيات للمشرفين والمعلمين، ومتابعة مؤشرات الإتقان المؤسسي.',
    workspaceTitleAr: 'لوحة مدير المؤسسة',
  },
  academic_supervisor: {
    labelAr: 'المشرف الأكاديمي',
    shortAr: 'الإشراف الأكاديمي',
    descriptionAr:
      'تحليل أداء الصفوف والمهارات، إنشاء واعتماد الوحدات المهارية وبنك الأسئلة، ومنح صلاحيات تربوية للمعلمين.',
    workspaceTitleAr: 'لوحة المشرف الأكاديمي',
  },
  teacher: {
    labelAr: 'المعلم',
    shortAr: 'المعلم',
    descriptionAr:
      'إدارة الفصول المسندة، إسناد الواجبات، اقتراح الوحدات المهارية، وتشخيص أنماط الأخطاء وتوجيه العلاج.',
    workspaceTitleAr: 'لوحة المعلم',
  },
  student: {
    labelAr: 'الطالب',
    shortAr: 'الطالب',
    descriptionAr:
      'التدريب التكيفي على الوحدات والمهارات المصغّرة، التشخيص السريع، مختبر الإعراب البصري، والمراجعة المتباعدة.',
    workspaceTitleAr: 'مساحة الطالب التعليمية',
  },
  parent: {
    labelAr: 'ولي الأمر',
    shortAr: 'ولي الأمر',
    descriptionAr:
      'متابعة تقدم الأبناء، الاطلاع على خريطة الفجوات وشهادات الإتقان الموثّقة، ومعرفة سبل الدعم المنزلي.',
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
    'academic:publish_units',
    'academic:view_all_classrooms',
    'teacher:view_own_classrooms',
    'teacher:manage_assignments',
    'teacher:propose_units',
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
    'academic:publish_units',
    'academic:view_all_classrooms',
    'teacher:propose_units',
  ],
  teacher: [
    'teacher:view_own_classrooms',
    'teacher:manage_assignments',
    'teacher:propose_units',
  ],
  student: [
    'student:practice_skills',
    'student:view_own_progress',
  ],
  parent: [
    'parent:view_children_progress',
  ],
};

// ============================================================
// HIERARCHICAL ROLE PREVIEW MATRIX
// ============================================================

export const ALLOWED_PREVIEW_ROLES: Record<UserRole, readonly UserRole[]> = {
  platform_super_admin: [
    'platform_super_admin',
    'organization_admin',
    'academic_supervisor',
    'teacher',
    'student',
    'parent',
  ],
  organization_admin: [
    'organization_admin',
    'academic_supervisor',
    'teacher',
    'student',
    'parent',
  ],
  academic_supervisor: ['academic_supervisor', 'teacher', 'student', 'parent'],
  teacher: ['teacher', 'student', 'parent'],
  student: ['student'],
  parent: ['parent'],
};

export function getAllowedPreviewRoles(realRole: UserRole): readonly UserRole[] {
  return ALLOWED_PREVIEW_ROLES[realRole] ?? [realRole];
}

export function canPreviewRole(realRole: UserRole, targetRole: UserRole): boolean {
  return getAllowedPreviewRoles(realRole).includes(targetRole);
}

// ============================================================
// HIERARCHICAL PERMISSION DELEGATION MATRIX
// (School Admin -> Academic Supervisor & Teacher; Academic Supervisor -> Teacher)
// ============================================================

export interface DelegatablePermissionMeta {
  permission: Permission;
  labelAr: string;
  descriptionAr: string;
}

export const DELEGATABLE_PERMISSION_CATALOG: Record<string, DelegatablePermissionMeta> = {
  'academic:publish_units': {
    permission: 'academic:publish_units',
    labelAr: 'نشر الوحدات المهارية مباشرةً',
    descriptionAr: 'السماح بنشر الوحدات المهارية فور إنشائها دون انتظار اعتماد المشرف الأكاديمي.',
  },
  'academic:review_content': {
    permission: 'academic:review_content',
    labelAr: 'مراجعة واعتماد بنك الأسئلة',
    descriptionAr: 'السماح بمراجعة مسودات الأسئلة والموافقة على نشرها للطلاب.',
  },
  'org:view_reports': {
    permission: 'org:view_reports',
    labelAr: 'عرض التقارير والتحليلات المؤسسية',
    descriptionAr: 'الاطلاع على تقارير الإتقان وتقرير التشخيص الأولي على مستوى المدرسة.',
  },
  'academic:view_all_classrooms': {
    permission: 'academic:view_all_classrooms',
    labelAr: 'استعراض جميع فصول المدرسة',
    descriptionAr: 'متابعة مؤشرات الأداء في كافة الفصول الدراسية بالمؤسسة.',
  },
  'org:manage_classrooms': {
    permission: 'org:manage_classrooms',
    labelAr: 'إدارة الفصول وتسكين الطلاب',
    descriptionAr: 'إنشاء فصول دراسية جديدة وتسكين الطلاب وإسناد المعلمين.',
  },
  'org:manage_members': {
    permission: 'org:manage_members',
    labelAr: 'إدارة أعضاء المدرسة',
    descriptionAr: 'إضافة وتعديل المعلمين والطلاب وأولياء الأمور (فردي وإكسيل).',
  },
  'teacher:manage_assignments': {
    permission: 'teacher:manage_assignments',
    labelAr: 'إنشاء وإدارة الواجبات المهارية',
    descriptionAr: 'إسناد واجبات مهارية وتقييم تسليمات الطلاب في الفصول.',
  },
};

export function getGrantablePermissionsForTarget(
  actorRole: UserRole,
  targetRole: OrgRole
): readonly Permission[] {
  if (actorRole === 'platform_super_admin' || actorRole === 'organization_admin') {
    if (targetRole === 'academic_supervisor') {
      return ['org:manage_classrooms', 'org:manage_members', 'teacher:manage_assignments'];
    }
    if (targetRole === 'teacher') {
      return [
        'academic:publish_units',
        'academic:review_content',
        'org:view_reports',
        'academic:view_all_classrooms',
        'org:manage_classrooms',
      ];
    }
    return [];
  }

  if (actorRole === 'academic_supervisor') {
    if (targetRole === 'teacher') {
      return [
        'academic:publish_units',
        'academic:review_content',
        'org:view_reports',
        'academic:view_all_classrooms',
      ];
    }
    return [];
  }

  return [];
}

export function canDelegatePermissionsTo(actorRole: UserRole, targetRole: OrgRole): boolean {
  return getGrantablePermissionsForTarget(actorRole, targetRole).length > 0;
}

export function sanitizeDelegatedPermissions(
  role: UserRole,
  delegatedPermissions?: readonly string[] | null
): Permission[] {
  if (!delegatedPermissions || delegatedPermissions.length === 0) return [];
  if (role === 'student' || role === 'parent' || role === 'platform_super_admin') return [];

  const maxAllowed = new Set<Permission>(
    getGrantablePermissionsForTarget('organization_admin', role as OrgRole)
  );
  return delegatedPermissions.filter((p): p is Permission => maxAllowed.has(p as Permission));
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function hasEffectivePermission(
  role: UserRole,
  permission: Permission,
  delegatedPermissions?: readonly string[] | null
): boolean {
  if (hasPermission(role, permission)) return true;
  if (!delegatedPermissions || delegatedPermissions.length === 0) return false;
  const validDelegated = sanitizeDelegatedPermissions(role, delegatedPermissions);
  return validDelegated.includes(permission);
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
