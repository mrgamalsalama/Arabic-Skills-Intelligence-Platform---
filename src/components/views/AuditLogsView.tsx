import { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiClient } from '../../lib/apiClient.ts';
import type { AuditLogDto } from '../../shared/types.ts';

const ACTION_LABELS_AR: Record<string, string> = {
  'organization.created': 'إنشاء مؤسسة تعليمية',
  'organization.updated': 'تحديث إعدادات المؤسسة',
  'member.added_or_updated': 'إضافة أو تعديل عضو',
  'member.role_updated': 'تغيير دور عضو',
  'classroom.created': 'إنشاء فصل دراسي',
  'enrollment.created': 'تسكين طالب في فصل',
  'onboarding.completed': 'إكمال دليل الاستخدام',
  'onboarding.skipped': 'تخطي دليل الاستخدام',
  'onboarding.restarted': 'إعادة تشغيل دليل الاستخدام',
  'tenant.access_denied': 'رفض وصول عبر المؤسسات (حماية)',
  'rbac.permission_denied': 'رفض إجراء غير مصرح به',
};

export function AuditLogsView() {
  const { activeOrgId, activeOrgName } = useAuth();
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeOrgId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiClient
      .listAuditLogs(activeOrgId)
      .then((res) => {
        if (!cancelled) setLogs(res.logs);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذّر تحميل سجل الأحداث.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrgId]);

  if (!activeOrgId) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-600">
        يرجى اختيار مؤسسة أولًا لعرض سجل الأحداث الخاص بها.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="pb-6 border-b border-slate-200">
        <p className="text-xs font-medium text-[#0F5C5C] mb-1">{activeOrgName}</p>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          سجل الأحداث والأمان (Audit Logs)
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          توثيق تلقائي للعمليات الإدارية وتغييرات الصلاحيات داخل نطاق المؤسسة النشطة فقط.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#0F5C5C]" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            أحدث ٣٠ عملية مسجلة
          </h2>
        </div>

        {error ? (
          <div className="p-6 text-sm text-amber-900 bg-amber-50">{error}</div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-slate-500">جاري تحميل سجل الأحداث...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            لا توجد أحداث مسجلة لهذه المؤسسة حتى الآن.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-[#F7F9FA] text-slate-600 text-xs border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 font-medium">الحدث</th>
                  <th className="px-6 py-3 font-medium">المنفّذ</th>
                  <th className="px-6 py-3 font-medium">الدور</th>
                  <th className="px-6 py-3 font-medium">التوقيت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3.5 font-medium text-slate-900">
                      {ACTION_LABELS_AR[log.action] ?? log.action}
                    </td>
                    <td className="px-6 py-3.5 text-slate-700">{log.actorName ?? 'النظام'}</td>
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-500">
                      {log.actorRole}
                    </td>
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-500 tabular-nums">
                      {new Date(log.createdAt).toLocaleString('ar-SA')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
