import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronLeft,
  RefreshCw,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import {
  NOTIFICATION_PRIORITY_META,
  type NotificationsFeedDto,
  type PlatformNotificationItemDto,
} from '../../shared/notifications.ts';
import type { UserRole } from '../../shared/rbac.ts';
import type { NavSection } from '../views/OverviewView.tsx';

interface NotificationBellMenuProps {
  organizationId: number | null;
  activeRole: UserRole;
  onNavigate: (section: NavSection) => void;
}

function formatRelativeAr(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60_000));
  if (mins < 1) return 'الآن';
  if (mins < 60) return `منذ ${mins} د`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `منذ ${hrs} س`;
  const days = Math.floor(hrs / 24);
  return `منذ ${days} يوم`;
}

export function NotificationBellMenu({
  organizationId,
  activeRole,
  onNavigate,
}: NotificationBellMenuProps) {
  const [open, setOpen] = useState(false);
  const [feed, setFeed] = useState<NotificationsFeedDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.getNotifications(organizationId, activeRole);
      setFeed(data);
    } catch {
      // Fail quietly in header bell so workspace remains undisturbed
    } finally {
      setLoading(false);
    }
  }, [organizationId, activeRole]);

  useEffect(() => {
    void loadFeed();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadFeed();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [loadFeed]);

  const handleItemClick = async (item: PlatformNotificationItemDto) => {
    setOpen(false);
    if (!item.isRead) {
      setFeed((prev) => {
        if (!prev) return prev;
        const nextItems = prev.items.map((i) =>
          i.key === item.key ? { ...i, isRead: true } : i
        );
        return {
          ...prev,
          items: nextItems,
          unreadCount: nextItems.filter((i) => !i.isRead).length,
          urgentCount: nextItems.filter((i) => !i.isRead && i.priority === 'urgent').length,
        };
      });
      void apiClient
        .markNotificationsRead({
          organizationId,
          notificationKeys: [item.key],
        })
        .catch(() => undefined);
    }
    onNavigate(item.targetSection);
  };

  const handleMarkAllRead = async () => {
    if (!feed) return;
    const unreadKeys = feed.items.filter((i) => !i.isRead).map((i) => i.key);
    if (unreadKeys.length === 0) return;
    setMarkingAll(true);
    try {
      await apiClient.markNotificationsRead({
        organizationId,
        notificationKeys: unreadKeys,
      });
      setFeed((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((i) => ({ ...i, isRead: true })),
              unreadCount: 0,
              urgentCount: 0,
            }
          : prev
      );
    } finally {
      setMarkingAll(false);
    }
  };

  const unreadCount = feed?.unreadCount ?? 0;
  const urgentCount = feed?.urgentCount ?? 0;

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="مركز الإشعارات التربوية"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadFeed();
        }}
        className="relative inline-flex items-center justify-center w-9 h-9 text-slate-600 hover:text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span
            className={`absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold text-white flex items-center justify-center ${
              urgentCount > 0 ? 'bg-red-600' : 'bg-[#0F5C5C]'
            }`}
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 mt-2 w-[330px] sm:w-[380px] max-w-[92vw] bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden">
            {/* Header */}
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
              <div>
                <h3 className="text-sm font-bold text-slate-900">مركز الإشعارات التربوية</h3>
                <p className="text-[11px] text-slate-500">
                  {unreadCount > 0
                    ? `${unreadCount} تنبيهات بانتظار اطلاعك`
                    : 'لا توجد تنبيهات جديدة غير مقروءة'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    disabled={markingAll}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0F5C5C] hover:bg-teal-50 rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>تحديد الكل كمقروء</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="تحديث الإشعارات"
                  onClick={() => void loadFeed()}
                  disabled={loading}
                  className="p-1.5 text-slate-500 hover:text-slate-800 rounded-md hover:bg-slate-100 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Items */}
            <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
              {!feed || feed.items.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <Bell className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-xs font-medium text-slate-700">كل شيء مكتمل الآن</p>
                  <p className="text-[11px] text-slate-500">
                    ستظهر هنا تلقائيًا المهام العاجلة وطلبات الاعتماد والواجبات الجديدة فور صدورها.
                  </p>
                </div>
              ) : (
                feed.items.map((item) => {
                  const meta = NOTIFICATION_PRIORITY_META[item.priority];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => void handleItemClick(item)}
                      className={`w-full text-right px-4 py-3 hover:bg-slate-50 transition-colors flex items-start gap-3 cursor-pointer ${
                        item.isRead ? 'opacity-75' : 'bg-teal-50/25'
                      }`}
                    >
                      <span
                        className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                          item.isRead ? 'bg-slate-300' : meta.dotClass
                        }`}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 leading-snug">
                            {item.titleAr}
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            {formatRelativeAr(item.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">
                          {item.bodyAr}
                        </p>
                        <div className="flex items-center justify-between pt-0.5">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium border rounded ${meta.badgeClass}`}
                          >
                            {item.metaLabelAr ?? meta.labelAr}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#0F5C5C]">
                            <span>الانتقال</span>
                            <ChevronLeft className="w-3 h-3" />
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
