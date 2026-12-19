import { BookOpen, ShieldCheck, Layers, Compass } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

interface SignInScreenProps {
  onOpenAdminPortal?: () => void;
}

export function SignInScreen({ onOpenAdminPortal }: SignInScreenProps) {
  const { loginWithGoogle, signingIn, error } = useAuth();

  return (
    <div className="min-h-screen bg-[#F7F9FA] text-slate-900 grid lg:grid-cols-12">
      {/* Primary Sign-in Column (Right in RTL) */}
      <div className="lg:col-span-6 flex flex-col justify-between p-8 sm:p-12 lg:p-16 bg-white border-l border-slate-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#0F5C5C] text-white flex items-center justify-center font-display font-bold text-lg">
              م
            </div>
            <div>
              <div className="font-display font-bold text-lg text-slate-900 leading-tight">
                منصة المهارات العربية
              </div>
              <div className="text-xs text-slate-500">
                Arabic Skills Intelligence Platform
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-md w-full mx-auto my-12">
          <p className="text-sm font-medium text-[#0F5C5C] mb-3">
            التعلّم التكيفي وقياس الإتقان الحقيقي · الصفوف ١–١٢
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 leading-snug mb-4">
            ننتقل من إنهاء المقرر إلى إتقان المهارات اللغوية الدقيقة
          </h1>
          <p className="text-slate-600 text-base leading-relaxed mb-8">
            منصة عربية متعددة المؤسسات تجمع بين خريطة المهارات الدقيقة، والتدريب المتدرج، وتشخيص الأخطاء،
            والتحقق المستقل من الإتقان مع صلاحيات معزولة لكل مدرسة ودور تعليمي.
          </p>

          {error && (
            <div
              role="alert"
              className="mb-6 p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm"
            >
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-3 px-6 py-3.5 rounded-lg bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 text-white font-medium text-base transition-colors cursor-pointer"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.73 4.34-5.27 4.34-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.19 14.69 3.3 12.17 3.3 7.1 3.3 3 7.4 3 12.56s4.1 9.26 9.17 9.26c5.3 0 8.81-3.72 8.81-8.96 0-.6-.06-1.06-.14-1.76z"
              />
            </svg>
            <span className="whitespace-nowrap">
              {signingIn ? 'جاري التحقق من الحساب...' : 'تسجيل الدخول باستخدام حساب Google'}
            </span>
          </button>

          <div className="mt-8 pt-6 border-t border-slate-200 space-y-3 text-sm text-slate-600">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-[#0F5C5C] mt-1 shrink-0" />
              <span>عزل كامل لبيانات كل مؤسسة تعليمية مع تحقق من الصلاحيات على الخادم.</span>
            </div>
            <div className="flex items-start gap-3">
              <Compass className="w-4 h-4 text-[#0F5C5C] mt-1 shrink-0" />
              <span>دليل استخدام تفاعلي مخصص يرافق كل مستخدم في دخوله الأول حسب دوره.</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-xs text-slate-500 pt-4 border-t border-slate-100">
          <span>نظام التعليم التكيفي للغة العربية</span>
          {onOpenAdminPortal ? (
            <button
              type="button"
              onClick={onOpenAdminPortal}
              className="text-slate-500 hover:text-[#0F5C5C] transition-colors cursor-pointer whitespace-nowrap"
            >
              بوابة مدير المنصة العام
            </button>
          ) : (
            <span>بنية متعددة المؤسسات · RTL</span>
          )}
        </div>
      </div>

      {/* Scholarly Architectural Visual Column (Left in RTL) */}
      <div className="lg:col-span-6 relative overflow-hidden bg-[#0E2A2D] text-slate-100 flex flex-col justify-between p-8 sm:p-12 lg:p-16">
        {/* Subtle geometric Mashrabiya SVG lattice */}
        <svg
          className="absolute inset-0 w-full h-full opacity-[0.09] pointer-events-none"
          aria-hidden="true"
          viewBox="0 0 600 600"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <pattern id="arabesque-grid" width="80" height="80" patternUnits="userSpaceOnUse">
              <path
                d="M40 0 L80 40 L40 80 L0 40 Z M40 14 L66 40 L40 66 L14 40 Z"
                fill="none"
                stroke="#E2F1EE"
                strokeWidth="1"
              />
              <circle cx="40" cy="40" r="6" fill="none" stroke="#E2F1EE" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="600" height="600" fill="url(#arabesque-grid)" />
        </svg>

        <div className="relative z-10">
          <p className="text-xs font-medium text-teal-300 tracking-wide mb-2">
            البنية المعرفية لمنصة المهارات العربية
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white leading-snug max-w-lg">
            ثمانية مجالات لغوية مترابطة، وثلاثة مسارات تعليمية متكاملة
          </h2>
        </div>

        <div className="relative z-10 my-10 grid grid-cols-2 gap-4">
          {[
            { code: 'RD', title: 'القراءة والفهم', desc: 'استيعاب وتحليل واستنتاج الأفكار' },
            { code: 'VC', title: 'المفردات والدلالة', desc: 'السياق الدلالي وبناء الثروة اللغوية' },
            { code: 'GR', title: 'النحو المتدرج', desc: 'تأسيسي · متوسط · متقدم' },
            { code: 'MO', title: 'الصرف', desc: 'الأبنية والاشتقاق والميزان الصرفي' },
            { code: 'SP', title: 'الإملاء والرسم', desc: 'الهمزات والترقيم والرسم الكتابي' },
            { code: 'WR', title: 'الكتابة والتعبير', desc: 'الترابط النصي ومعايير التقويم' },
            { code: 'RH', title: 'البلاغة والأساليب', desc: 'البيان والمعاني والبديع' },
            { code: 'LC', title: 'الاستماع والتواصل', desc: 'الفهم المسموع والحوار المنظم' },
          ].map((domain) => (
            <div
              key={domain.code}
              className="p-4 rounded-lg bg-white/[0.06] border border-white/10"
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-display font-semibold text-sm text-white">
                  {domain.title}
                </span>
                <span className="font-mono text-xs text-teal-300 tabular-nums">
                  {domain.code}
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{domain.desc}</p>
            </div>
          ))}
        </div>

        <div className="relative z-10 grid sm:grid-cols-2 gap-4 pt-6 border-t border-white/15 text-xs text-slate-300">
          <div className="flex items-start gap-2.5">
            <BookOpen className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
            <span>قياس الإتقان يعتمد على الثبات، تنوع الأسئلة، واختبار التحقق المستقل.</span>
          </div>
          <div className="flex items-start gap-2.5">
            <Layers className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
            <span>٦ أدوار متكاملة: مدير المنصة، مدير المدرسة، المشرف، المعلم، الطالب، ولي الأمر.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
