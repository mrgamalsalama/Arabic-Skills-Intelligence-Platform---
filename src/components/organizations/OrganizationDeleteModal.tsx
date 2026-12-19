import { useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import { matchesOrganizationDeleteConfirmation } from '../../shared/organizationManagement.ts';
import type { OrganizationSummaryDto } from '../../shared/types.ts';

interface OrganizationDeleteModalProps {
  organization: OrganizationSummaryDto;
  onClose: () => void;
  onDeleted: (deleted: { deletedId: number; name: string; schoolCode: string }) => void;
}

export function OrganizationDeleteModal({
  organization,
  onClose,
  onDeleted,
}: OrganizationDeleteModalProps) {
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isConfirmed = matchesOrganizationDeleteConfirmation(confirmText, {
    schoolCode: organization.schoolCode,
    name: organization.name,
  });

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfirmed) return;

    setDeleting(true);
    setError(null);
    try {
      const res = await apiClient.deleteOrganization(organization.id, confirmText.trim());
      onDeleted(res.deleted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حذف المؤسسة.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="w-5 h-5" />
            <h2 className="font-display text-base font-bold text-slate-900">
              تأكيد حذف المؤسسة نهائيًا
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleDelete} className="p-6 space-y-4">
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-950 space-y-2 leading-relaxed">
            <p className="font-semibold">
              أنت على وشك حذف مؤسسة "{organization.name}" ({organization.schoolCode}) نهائيًا.
            </p>
            <p>
              سيؤدي هذا الإجراء إلى حذف جميع بيانات هذه المدرسة بشكل لا يمكن التراجع عنه، بما يشمل:{' '}
              <strong className="tabular-nums">{organization.membersCount ?? 0}</strong> عضوًا و{' '}
              <strong className="tabular-nums">{organization.classroomsCount ?? 0}</strong> فصلًا
              وجميع الجلسات والواجبات والخطط العلاجية واشتراك المؤسسة (مع الاحتفاظ بسجل التوثيق في
              سجل الأحداث).
            </p>
            <p className="text-red-800">
              إذا كنت تريد منع الوصول مؤقتًا فقط دون فقدان البيانات، استخدم خيار{' '}
              <strong>إيقاف مؤقت</strong> بدل الحذف.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="delete-confirm-input" className="block text-xs font-medium text-slate-700">
              لتأكيد الحذف النهائي، اكتب رمز المدرسة{' '}
              <span className="font-mono font-bold text-slate-900" dir="ltr">
                {organization.schoolCode}
              </span>{' '}
              أو اسمها الكامل:
            </label>
            <input
              id="delete-confirm-input"
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={organization.schoolCode}
              autoComplete="off"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              تراجع وإلغاء
            </button>
            <button
              type="submit"
              disabled={!isConfirmed || deleting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-40 rounded-lg cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deleting ? 'جاري الحذف النهائي...' : 'حذف المؤسسة نهائيًا'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
