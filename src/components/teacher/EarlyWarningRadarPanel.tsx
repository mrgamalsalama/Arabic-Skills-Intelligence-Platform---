import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Radar,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  apiClient,
  type EarlyWarningAlertClientDto,
  type EarlyWarningRadarResponseDto,
} from '../../lib/apiClient.ts';
import { ALERT_SEVERITY_LABELS, ALERT_TYPE_LABELS } from '../../shared/earlyWarning.ts';
import { formatArabicStudentsCount } from '../../shared/teacherAnalytics.ts';

interface EarlyWarningRadarPanelProps {
  organizationId: number;
  classroomId: number | null;
  canManageRemediation: boolean;
  onCreateRemediation: (studentProfileId: number, recommendedSkillId: number | null) => void;
  onOpenStudent: (classroomId: number, studentProfileId: number) => void;
}

export function EarlyWarningRadarPanel({
  organizationId,
  classroomId,
  canManageRemediation,
  onCreateRemediation,
  onOpenStudent,
}: EarlyWarningRadarPanelProps) {
  const [statusFilter, setStatusFilter] = useState<'open' | 'acknowledged' | 'resolved'>('open');
  const [data, setData] = useState<EarlyWarningRadarResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAlertId, setBusyAlertId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAlerts = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await apiClient.listEarlyWarningAlerts({
          organizationId,
          classroomId,
          status: statusFilter,
        });
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذّر تشغيل رادار الإنذار المبكر.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [organizationId, classroomId, statusFilter]
  );

  useEffect(() => {
    void loadAlerts(false);
  }, [loadAlerts]);

  const handleUpdateStatus = async (
    alert: EarlyWarningAlertClientDto,
    nextStatus: 'open' | 'acknowledged' | 'resolved'
  ) => {
    setBusyAlertId(alert.id);
    setError(null);
    try {
      await apiClient.updateEarlyWarningAlert(alert.id, {
        organizationId,
        status: nextStatus,
        resolutionNoteAr:
          nextStatus === 'resolved'
            ? 'تمّت المتابعة والتدخل العلاجي من المعلم.'
            : nextStatus === 'acknowledged'
            ? 'قيد المتابعة المباشرة من المعلم.'
            : undefined,
      });
      await loadAlerts(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحديث حالة التنبيه.');
    } finally {
      setBusyAlertId(null);
    }
  };

  const summary = data?.summary;

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Calm Structured Header */}
      <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Radar className="w-4 h-4 text-[#0F5C5C]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              رادار الإنذار المبكر للتعثّر اللغوي
            </h2>
          </div>
          <p className="text-xs text-slate-600 tabular-nums">
            {data ? (
              data.scannedStudentsCount === 0 ? (
                <span>لا يوجد طلاب مسكَّنون للتقييم بعد.</span>
              ) : (
                <>
                  نطاق الفحص:{' '}
                  <strong>{formatArabicStudentsCount(data.scannedStudentsCount)}</strong> · حرج:{' '}
                  <strong className="text-[#BE123C]">{summary?.criticalOpenCount ?? 0}</strong> ·
                  أولوية عالية:{' '}
                  <strong className="text-[#B45309]">{summary?.highOpenCount ?? 0}</strong> · متابعة:{' '}
                  <strong className="text-[#0369A1]">{summary?.mediumOpenCount ?? 0}</strong>
                </>
              )
            ) : (
              'يرصد تكرار الأخطاء العربية، الانقطاع، التعثر التأسيسي، بطء الاستجابة، انخفاض الطلاقة القرائية (WCPM)، تعثر معايير الكتابة، وأخطاء الإملاء الصوتي تلقائيًا.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-[#F7F9FA] border border-slate-200 rounded-lg">
            {(
              [
                { key: 'open', label: `مفتوحة (${summary?.openCount ?? 0})` },
                { key: 'acknowledged', label: `قيد المتابعة (${summary?.acknowledgedCount ?? 0})` },
                { key: 'resolved', label: `معالَجة (${summary?.resolvedCount ?? 0})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer tabular-nums ${
                  statusFilter === tab.key
                    ? 'bg-[#0F5C5C] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadAlerts(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>تحديث الفحص</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-5 py-3 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs"
        >
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="p-5 space-y-2.5">
          {[1, 2].map((i) => (
            <div key={i} className="h-16 bg-[#F7F9FA] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : !data || data.alerts.length === 0 ? (
        <div className="px-5 py-6 flex items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2.5">
            {data && data.scannedStudentsCount === 0 ? (
              <Radar className="w-5 h-5 text-slate-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" />
            )}
            <span>
              {data && data.scannedStudentsCount === 0
                ? 'لا يوجد طلاب مسكَّنون للتقييم بعد.'
                : statusFilter === 'open'
                ? 'لا توجد تنبيهات تعثّر حرجة مفتوحة في هذا النطاق حاليًا — مؤشرات الطلاب مستقرة.'
                : statusFilter === 'acknowledged'
                ? 'لا توجد تنبيهات قيد المتابعة حاليًا.'
                : 'لا توجد تنبيهات مسجّلة ضمن سجل الحالات المعالَجة بعد.'}
            </span>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {data.alerts.map((alert) => {
            const sevMeta = ALERT_SEVERITY_LABELS[alert.severity];
            const typeLabel = ALERT_TYPE_LABELS[alert.alertType];
            const isBusy = busyAlertId === alert.id;

            return (
              <div
                key={alert.id}
                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`inline-flex items-center gap-1 font-bold ${sevMeta.toneClass}`}>
                      {alert.severity === 'critical' ? (
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      ) : alert.severity === 'high' ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{sevMeta.labelAr}</span>
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-bold text-slate-900">{alert.studentName}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-600">
                      {alert.classroomName} · الصف {alert.gradeLevel}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">{typeLabel}</span>
                  </div>

                  <div className="text-sm font-semibold text-slate-900">{alert.titleAr}</div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {alert.evidenceSummaryAr}
                  </p>
                  <p className="text-xs text-[#0F5C5C] font-medium">
                    الإجراء المقترح: {alert.recommendedActionAr}
                    {alert.recommendedSkillTitle ? ` (${alert.recommendedSkillTitle})` : ''}
                  </p>
                </div>

                {/* Clear 1-Click Teacher Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canManageRemediation && alert.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={() =>
                        onCreateRemediation(alert.studentProfileId, alert.recommendedSkillId)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg transition-colors cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      <span>إسناد خطة علاجية</span>
                    </button>
                  )}

                  {alert.classroomId && (
                    <button
                      type="button"
                      onClick={() => onOpenStudent(alert.classroomId!, alert.studentProfileId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>ملف الطالب</span>
                    </button>
                  )}

                  {alert.status === 'open' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUpdateStatus(alert, 'acknowledged')}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#B45309] bg-amber-50 hover:bg-amber-100 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      قيد المتابعة
                    </button>
                  )}

                  {alert.status !== 'resolved' ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUpdateStatus(alert, 'resolved')}
                      className="px-2.5 py-1.5 text-xs font-medium text-[#15803D] bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      تمت المعالجة
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleUpdateStatus(alert, 'open')}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      إعادة فتح
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
