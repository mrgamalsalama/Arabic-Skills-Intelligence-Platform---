import type { NavSection } from '../components/views/OverviewView.tsx';

export type NotificationPriority = 'urgent' | 'action' | 'info';

export type NotificationCategory =
  | 'masar_governance'
  | 'masar_live'
  | 'masar_goal'
  | 'writing_review'
  | 'assignment'
  | 'question_review'
  | 'privacy_retention'
  | 'parent_report'
  | 'remediation_plan'
  | 'intervention_batch';

export interface PlatformNotificationItemDto {
  key: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  titleAr: string;
  bodyAr: string;
  targetSection: NavSection;
  createdAt: string;
  isRead: boolean;
  metaLabelAr?: string;
}

export interface NotificationsFeedDto {
  items: PlatformNotificationItemDto[];
  unreadCount: number;
  urgentCount: number;
  generatedAt: string;
}

export const NOTIFICATION_PRIORITY_META: Record<
  NotificationPriority,
  { labelAr: string; dotClass: string; badgeClass: string }
> = {
  urgent: {
    labelAr: 'عاجل',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  action: {
    labelAr: 'إجراء مطلوب',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  info: {
    labelAr: 'تحديث',
    dotClass: 'bg-[#0F5C5C]',
    badgeClass: 'bg-teal-50 text-[#0F5C5C] border-teal-200',
  },
};
