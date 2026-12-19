import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

interface AdminPortalScreenProps {
  isAdminRoute: boolean;
  onNavigateHome: () => void;
}

function formatArabicTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
}

export function AdminPortalScreen({
  isAdminRoute,
  onNavigateHome,
}: AdminPortalScreenProps) {
  const {
    firebaseUser,
    profile,
    adminSecurity,
    signingIn,
    error: authError,
    loginWithGoogle,
    unlockAdminWithPin,
    setupInitialAdminPin,
    logout,
  } = useAuth();

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const isSuperAdminAccount = profile?.platformRole === 'platform_super_admin';
  const needsPinSetup = Boolean(
    isSuperAdminAccount && adminSecurity && !adminSecurity.pinConfigured
  );
  const isLockedOut = Boolean(adminSecurity?.locked);

  const lockEndLabel = useMemo(
    () => formatArabicTime(adminSecurity?.lockedUntil),
    [adminSecurity?.lockedUntil]
  );

  const handlePinVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pin.replace(/\D/g, '');
    if (cleaned.length < 6 || cleaned.length > 12) {
      setLocalError('يرجى إدخال رمز أمان مكوّن من ٦ إلى ١٢ رقمًا.');
      return;
    }

    setSubmitting(true);
    setLocalError(null);
    try {
      await unlockAdminWithPin(cleaned);
      setPin('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذّر التحقق من رمز الأمان.');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePinSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pin.replace(/\D/g, '');
    const cleanedConfirm = confirmPin.replace(/\D/g, '');
    if (cleaned.length < 6 || cleaned.length > 12) {
      setLocalError('يجب أن يتكوّن رمز الأمان من ٦ إلى ١٢ رقمًا.');
      return;
    }
    if (cleaned !== cleanedConfirm) {
      setLocalError('رمز الأمان وتأكيده غير متطابقين.');
      return;
    }

    setSubmitting(true);
    setLocalError(null);
    try {
      await setupInitialAdminPin(cleaned);
      setPin('');
      setConfirmPin('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذّر حفظ رمز الأمان.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9FA] text-slate-900 grid lg:grid-cols-12">
      {/* Right Column (RTL): Dedicated Admin Portal Interaction */}
      <div className="lg:col-span-6 flex flex-col justify-between p-8 sm:p-12 lg:p-16 bg-white border-l border-slate-200">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#0E2A2D] text-white flex items-center justify-center font-display font-bold text-lg shrink-0">
              م
            </div>
            <div>
              <div className="font-display font-bold text-base text-slate-900 leading-tight">
                بوابة مدير المنصة العام
              </div>
              <div className="text-xs text-slate-500">
                منصة المهارات العربية · وصول إداري حصري
              </div>
            </div>
          </div>

          {isAdminRoute && !isSuperAdminAccount && (
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>بوابة المدارس</span>
            </button>
          )}
        </div>

        <div className="max-w-md w-full mx-auto my-12">
          {/* State 1: Not Signed In Yet */}
          {!firebaseUser || !profile ? (
            <div>
              <p className="text-xs font-medium text-[#0F5C5C] mb-3">
                الخطوة ١ من ٢ · التحقق من هوية مدير المنصة عبر Google
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 leading-snug mb-3">
                تسجيل الدخول الخاص بمدير المنصة العام
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mb-7">
                هذه البوابة مقصورة حصريًا على مالك المنصة العام. بعد التحقق من حساب Google المصرح
                به، سيُطلب إدخال رمز الأمان الشخصي لفتح جلسة التحكم الكاملة.
              </p>

              {authError && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm"
                >
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={() => void loginWithGoogle()}
                disabled={signingIn}
                className="w-full flex items-center justify-center gap-3 px-6 py-3.5 rounded-lg bg-[#0E2A2D] hover:bg-[#091E20] disabled:opacity-60 text-white font-medium text-sm transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">
                  {signingIn
                    ? 'جاري التحقق من هوية المدير العام...'
                    : 'تسجيل الدخول بحساب Google المصرّح به'}
                </span>
              </button>

              <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span>مستخدم مدرسة أو معلم أو طالب؟</span>
                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="font-medium text-[#0F5C5C] hover:underline cursor-pointer"
                >
                  العودة لتسجيل الدخول العادي
                </button>
              </div>
            </div>
          ) : !isSuperAdminAccount ? (
            /* State 2: Signed in with a non-owner account on /admin-portal */
            <div>
              <div className="w-11 h-11 rounded-lg bg-red-50 border border-red-200 text-red-700 flex items-center justify-center mb-5">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <h1 className="font-display text-2xl font-bold text-slate-900 mb-3">
                هذا الحساب غير مخوّل لدخول بوابة الإدارة العليا
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mb-6">
                أنت مسجل حاليًا بالبريد{' '}
                <span className="font-mono text-slate-900" dir="ltr">
                  {profile.email}
                </span>
                . تقتصر بوابة مدير المنصة العام على البريد المالك المعتمد فقط.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="flex-1 px-4 py-2.5 rounded-lg bg-[#0F5C5C] hover:bg-[#0B4747] text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  الانتقال إلى بوابة المدرسة
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </div>
          ) : needsPinSetup ? (
            /* State 3: Owner authenticated, initial PIN setup fallback */
            <div>
              <p className="text-xs font-medium text-[#0F5C5C] mb-2">
                الخطوة ٢ من ٢ · تهيئة رمز الأمان الشخصي للمرة الأولى
              </p>
              <h1 className="font-display text-2xl font-bold text-slate-900 mb-2">
                تعيين رمز الأمان الخاص بمدير المنصة
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mb-6">
                أهلًا {profile.fullName}. اختر رمز أمان رقميًا من ٦ إلى ١٢ رقمًا؛ سيُحفظ مشفّرًا على
                الخادم لحماية جلساتك الإدارية.
              </p>

              {localError && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm"
                >
                  {localError}
                </div>
              )}

              <form onSubmit={handlePinSetup} className="space-y-4">
                <div>
                  <label
                    htmlFor="admin-setup-pin"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    رمز الأمان الجديد (٦ إلى ١٢ رقمًا)
                  </label>
                  <input
                    id="admin-setup-pin"
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="new-password"
                    dir="ltr"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="••••••"
                    className="w-full px-4 py-3 rounded-lg border border-slate-300 text-center font-mono text-lg tracking-[0.35em] tabular-nums focus:outline-none focus:border-[#0F5C5C]"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-setup-pin-confirm"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    تأكيد رمز الأمان
                  </label>
                  <input
                    id="admin-setup-pin-confirm"
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="new-password"
                    dir="ltr"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="••••••"
                    className="w-full px-4 py-3 rounded-lg border border-slate-300 text-center font-mono text-lg tracking-[0.35em] tabular-nums focus:outline-none focus:border-[#0F5C5C]"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{submitting ? 'جاري التشفير والحفظ...' : 'حفظ الرمز وفتح لوحة التحكم'}</span>
                </button>
              </form>
            </div>
          ) : (
            /* State 4: Owner authenticated — Verify Security PIN */
            <div>
              <p className="text-xs font-medium text-[#0F5C5C] mb-2">
                الخطوة ٢ من ٢ · التحقق الثانوي برمز الأمان الشخصي
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 leading-snug mb-2">
                أدخل رمز الأمان الإداري
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mb-6">
                تم التحقق من حسابك{' '}
                <span className="font-mono text-slate-900" dir="ltr">
                  {profile.email}
                </span>
                . أدخل رمز الأمان الشخصي لفتح صلاحيات مدير المنصة العام.
              </p>

              {isLockedOut && (
                <div
                  role="alert"
                  className="mb-5 p-4 rounded-lg bg-red-50 border border-red-200 text-red-900 text-sm space-y-1"
                >
                  <div className="font-semibold">تم قفل التحقق مؤقتًا للحماية</div>
                  <p className="text-xs leading-relaxed">
                    تجاوزت الحد المسموح من المحاولات غير الصحيحة. يمكنك المحاولة مجددًا
                    {lockEndLabel ? ` بعد الساعة ${lockEndLabel}` : ' بعد ١٥ دقيقة'}.
                  </p>
                </div>
              )}

              {localError && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm"
                >
                  {localError}
                </div>
              )}

              <form onSubmit={handlePinVerify} className="space-y-4">
                <div>
                  <label
                    htmlFor="admin-verify-pin"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    رمز الأمان الشخصي (PIN)
                  </label>
                  <div className="relative">
                    <input
                      id="admin-verify-pin"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      dir="ltr"
                      disabled={submitting || isLockedOut}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                      placeholder="••••••"
                      className="w-full px-12 py-3.5 rounded-lg border border-slate-300 text-center font-mono text-xl tracking-[0.4em] tabular-nums focus:outline-none focus:border-[#0F5C5C] disabled:bg-slate-100"
                      required
                    />
                    <button
                      type="button"
                      aria-label={showPin ? 'إخفاء رمز الأمان' : 'إظهار رمز الأمان'}
                      onClick={() => setShowPin((v) => !v)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || isLockedOut || pin.length < 6}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3.5 rounded-lg bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{submitting ? 'جاري التحقق...' : 'فتح لوحة مدير المنصة العام'}</span>
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
                <span>جلسة إدارية مشفّرة صالحة ٤ ساعات</span>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 pt-4 border-t border-slate-100">
          <span>بوابة الإدارة العليا · توثيق مزدوج</span>
          <span dir="ltr" className="font-mono">
            /admin-portal
          </span>
        </div>
      </div>

      {/* Left Column (RTL): Executive Security Architecture Overview */}
      <div className="lg:col-span-6 relative overflow-hidden bg-[#0E2A2D] text-slate-100 flex flex-col justify-between p-8 sm:p-12 lg:p-16">
        <svg
          className="absolute inset-0 w-full h-full opacity-[0.07] pointer-events-none"
          aria-hidden="true"
          viewBox="0 0 600 600"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <pattern id="admin-lattice" width="80" height="80" patternUnits="userSpaceOnUse">
              <path
                d="M40 0 L80 40 L40 80 L0 40 Z M40 16 L64 40 L40 64 L16 40 Z"
                fill="none"
                stroke="#E2F1EE"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width="600" height="600" fill="url(#admin-lattice)" />
        </svg>

        <div className="relative z-10">
          <p className="text-xs font-medium text-teal-300 mb-2">
            حوكمة وأمان منصة المهارات العربية
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white leading-snug max-w-lg">
            تحكم شامل بالمؤسسات والمدارس مع حماية مزدوجة من جهة الخادم
          </h2>
        </div>

        <div className="relative z-10 my-10 space-y-5">
          {[
            {
              index: '01',
              title: 'قفل حصري على بريد المالك فقط',
              desc: 'يرفض الخادم منح صلاحيات مدير المنصة العام لأي بريد آخر تلقائيًا، مع تحقق مستمر في كل طلب.',
            },
            {
              index: '02',
              title: 'تشفير رمز الأمان وحماية من التخمين',
              desc: 'يُحفظ رمز الأمان مشفّرًا على الخادم فقط، ويُقفل التحقق تلقائيًا لمدة ١٥ دقيقة بعد ٥ محاولات غير صحيحة.',
            },
            {
              index: '03',
              title: 'جلسة مؤقتة في الذاكرة وقفل فوري',
              desc: 'تُحفظ جلسة التحقق في الذاكرة النشطة فقط دون تخزين دائم في المتصفح، ويمكنك قفلها لحظيًا في أي وقت.',
            },
          ].map((item) => (
            <div
              key={item.index}
              className="p-5 rounded-xl bg-white/[0.05] border border-white/10"
            >
              <div className="flex items-center gap-3 mb-1.5">
                <span className="font-mono text-xs text-teal-300 tabular-nums">{item.index}</span>
                <h3 className="font-display text-base font-semibold text-white">{item.title}</h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>

        <div className="relative z-10 pt-5 border-t border-white/15 flex items-center justify-between text-xs text-slate-300">
          <span>كل محاولات الدخول والتعديلات مسجّلة في سجل التدقيق</span>
          <span className="font-mono text-teal-300 tabular-nums">2-Factor Gate</span>
        </div>
      </div>
    </div>
  );
}
