import { useState } from 'react';
import { Check, Copy, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

interface AdminSecuritySettingsModalProps {
  onClose: () => void;
}

export function AdminSecuritySettingsModal({ onClose }: AdminSecuritySettingsModalProps) {
  const { adminSecurity, changeAdminPin, lockAdminSession } = useAuth();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locking, setLocking] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const portalUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/admin-portal` : '/admin-portal';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ type: 'error', text: 'تعذّر النسخ التلقائي؛ يمكنك نسخ الرابط يدويًا.' });
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (newPin.length < 6 || newPin.length > 12) {
      setFeedback({ type: 'error', text: 'يجب أن يتكوّن الرمز الجديد من ٦ إلى ١٢ رقمًا.' });
      return;
    }
    if (newPin !== confirmNewPin) {
      setFeedback({ type: 'error', text: 'رمز الأمان الجديد وتأكيده غير متطابقين.' });
      return;
    }
    if (newPin === currentPin) {
      setFeedback({ type: 'error', text: 'يجب أن يختلف الرمز الجديد عن الرمز الحالي.' });
      return;
    }

    setSaving(true);
    try {
      await changeAdminPin(currentPin, newPin);
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      setFeedback({
        type: 'success',
        text: 'تم تحديث رمز الأمان الإداري بنجاح وإلغاء أي جلسات سابقة.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث رمز الأمان.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleLockNow = async () => {
    setLocking(true);
    try {
      await lockAdminSession();
      onClose();
    } finally {
      setLocking(false);
    }
  };

  const expiryText = adminSecurity?.expiresAt
    ? new Date(adminSecurity.expiresAt).toLocaleTimeString('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-security-modal-title"
        className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#0F5C5C]" />
            <h2
              id="admin-security-modal-title"
              className="font-display text-base font-bold text-slate-900"
            >
              أمان بوابة مدير المنصة العام
            </h2>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {/* Dedicated Portal URL */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-700">رابط البوابة الخاصة بك</div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={portalUrl}
                className="flex-1 px-3 py-2 text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ الرابط</span>
                  </>
                )}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>البريد الحصري:</span>
              <span className="font-mono text-slate-700" dir="ltr">
                {adminSecurity?.ownerEmail}
              </span>
              <span aria-hidden="true">·</span>
              <span>تنتهي الجلسة الحالية:</span>
              <span className="font-mono tabular-nums text-slate-700">{expiryText}</span>
            </div>
          </div>

          <hr className="border-slate-200" />

          {/* Change PIN section */}
          {adminSecurity?.managedByEnv ? (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
              رمز الأمان مُدار حاليًا عبر متغير الخادم{' '}
              <span className="font-mono text-slate-800">PLATFORM_ADMIN_PIN</span>. لتغييره، حدّث
              القيمة من إعدادات الأسرار (Secrets) في بيئة الاستضافة.
            </div>
          ) : (
            <form onSubmit={handleChangePin} className="space-y-3.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <KeyRound className="w-4 h-4 text-[#0F5C5C]" />
                <span>تغيير رمز الأمان الشخصي (PIN)</span>
              </div>

              {feedback && (
                <div
                  role="alert"
                  className={`p-3 rounded-lg border text-xs ${
                    feedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <div>
                <label
                  htmlFor="current-admin-pin"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  الرمز الحالي
                </label>
                <input
                  id="current-admin-pin"
                  type="password"
                  inputMode="numeric"
                  dir="ltr"
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  placeholder="••••••"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 font-mono text-sm tracking-[0.3em] tabular-nums focus:outline-none focus:border-[#0F5C5C]"
                  required
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="new-admin-pin"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    الرمز الجديد (٦–١٢ رقمًا)
                  </label>
                  <input
                    id="new-admin-pin"
                    type="password"
                    inputMode="numeric"
                    dir="ltr"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="••••••"
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 font-mono text-sm tracking-[0.3em] tabular-nums focus:outline-none focus:border-[#0F5C5C]"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="confirm-new-admin-pin"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    تأكيد الرمز الجديد
                  </label>
                  <input
                    id="confirm-new-admin-pin"
                    type="password"
                    inputMode="numeric"
                    dir="ltr"
                    value={confirmNewPin}
                    onChange={(e) =>
                      setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 12))
                    }
                    placeholder="••••••"
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 font-mono text-sm tracking-[0.3em] tabular-nums focus:outline-none focus:border-[#0F5C5C]"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {saving ? 'جاري التحديث...' : 'حفظ رمز الأمان الجديد'}
              </button>
            </form>
          )}

          <hr className="border-slate-200" />

          {/* Instant Lock Action */}
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-900">قفل جلسة الإدارة فورًا</div>
              <div className="text-xs text-slate-500">
                يُلغي الجلسة الحالية ويعيدك لشاشة رمز الأمان دون تسجيل خروج من Google.
              </div>
            </div>
            <button
              type="button"
              disabled={locking}
              onClick={() => void handleLockNow()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{locking ? 'جاري القفل...' : 'قفل الآن'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
