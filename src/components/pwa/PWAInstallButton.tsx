import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall.ts';

export function PWAInstallButton() {
  const { canInstall, isIOS, isInstalled, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canInstall && !isIOS)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canInstall) {
            void install();
          } else {
            setShowIOSGuide(true);
          }
        }}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 border border-teal-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">تثبيت التطبيق</span>
        <span className="sm:hidden">تثبيت</span>
      </button>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="خطوات تثبيت التطبيق على أجهزة iOS"
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  تثبيت منصة المهارات العربية على جهازك
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  للوصول السريع بملء الشاشة من الشاشة الرئيسية في متصفح Safari:
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق نافذة التثبيت"
                onClick={() => setShowIOSGuide(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="text-xs text-slate-700 space-y-2.5 leading-relaxed">
              <li className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-md bg-teal-50 text-[#0F5C5C] font-bold inline-flex items-center justify-center shrink-0">
                  ١
                </span>
                <span className="inline-flex items-center gap-1 flex-wrap">
                  اضغط على زر المشاركة <Share className="w-3.5 h-3.5 text-[#0F5C5C] inline" /> في
                  شريط متصفح Safari.
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-md bg-teal-50 text-[#0F5C5C] font-bold inline-flex items-center justify-center shrink-0">
                  ٢
                </span>
                <span>
                  مرّر للأسفل واختر <strong>«إضافة إلى الشاشة الرئيسية»</strong> (Add to Home
                  Screen).
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-md bg-teal-50 text-[#0F5C5C] font-bold inline-flex items-center justify-center shrink-0">
                  ٣
                </span>
                <span>
                  اضغط <strong>«إضافة»</strong> ليظهر التطبيق مباشرةً على جهازك.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
            >
              حسنًا، فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
}
