import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, CheckCircle2, X } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import { ROLE_METADATA, type UserRole } from '../../shared/rbac.ts';
import type { OnboardingProgressDto } from '../../shared/types.ts';
import { ONBOARDING_TOURS, type OnboardingStep } from './onboardingConfig.ts';

interface InteractiveOnboardingGuideProps {
  organizationId: number | null;
  role: UserRole;
  manualOpenSignal: number;
  onProgressChange?: (progress: OnboardingProgressDto) => void;
}

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function InteractiveOnboardingGuide({
  organizationId,
  role,
  manualOpenSignal,
  onProgressChange,
}: InteractiveOnboardingGuideProps) {
  const steps: OnboardingStep[] = ONBOARDING_TOURS[role] ?? ONBOARDING_TOURS.student;

  const [progress, setProgress] = useState<OnboardingProgressDto | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [showResumeBanner, setShowResumeBanner] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [highlightRect, setHighlightRect] = useState<HighlightRect | null>(null);

  // Load persisted onboarding status from PostgreSQL whenever role or organization changes
  useEffect(() => {
    let cancelled = false;
    setIsOpen(false);
    setShowResumeBanner(false);

    apiClient
      .getOnboarding(organizationId, role)
      .then(({ progress: loaded }) => {
        if (cancelled) return;
        setProgress(loaded);
        onProgressChange?.(loaded);

        const clampedStep = Math.min(loaded.onboardingLastStep, Math.max(0, steps.length - 1));
        setStepIndex(clampedStep);

        if (loaded.canResume) {
          // User previously closed browser mid-tour -> offer resume prompt without forcing interruption
          setShowResumeBanner(true);
          setIsOpen(false);
        } else if (loaded.shouldAutoShow) {
          // First-time entry for this user/role/version -> auto-open!
          setIsOpen(true);
        }
      })
      .catch((err) => {
        console.error('Failed to load onboarding progress:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [organizationId, role, steps.length]);

  // Manual trigger from Help menu ("إعادة عرض دليل الاستخدام")
  useEffect(() => {
    if (manualOpenSignal === 0) return;
    setStepIndex(0);
    setShowResumeBanner(false);
    setIsOpen(true);

    void apiClient
      .updateOnboarding({
        organizationId,
        role,
        reset: true,
      })
      .then(({ progress: updated }) => {
        setProgress(updated);
        onProgressChange?.(updated);
      })
      .catch((err) => console.error('Failed to reset onboarding:', err));
  }, [manualOpenSignal]);

  const currentStep = steps[stepIndex] ?? steps[0];

  const computeHighlight = useCallback(() => {
    if (!isOpen || !currentStep) {
      setHighlightRect(null);
      return;
    }

    const findVisibleEl = (tourId?: string): HTMLElement | null => {
      if (!tourId) return null;
      const el = document.querySelector<HTMLElement>(`[data-tour-id="${tourId}"]`);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      return el;
    };

    const targetEl =
      findVisibleEl(currentStep.targetTourId) ?? findVisibleEl(currentStep.fallbackTargetTourId);

    if (!targetEl) {
      setHighlightRect(null);
      return;
    }

    const rect = targetEl.getBoundingClientRect();
    // Scroll gently if element is outside viewport
    if (rect.top < 72 || rect.bottom > window.innerHeight - 60) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    const updatedRect = targetEl.getBoundingClientRect();
    setHighlightRect({
      top: Math.max(8, updatedRect.top - 6),
      left: Math.max(8, updatedRect.left - 6),
      width: Math.min(window.innerWidth - 16, updatedRect.width + 12),
      height: Math.min(window.innerHeight - 16, updatedRect.height + 12),
    });
  }, [isOpen, currentStep]);

  useLayoutEffect(() => {
    computeHighlight();
    if (!isOpen) return;

    const timer = setTimeout(computeHighlight, 320);
    window.addEventListener('resize', computeHighlight);
    window.addEventListener('scroll', computeHighlight, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', computeHighlight);
      window.removeEventListener('scroll', computeHighlight, true);
    };
  }, [computeHighlight, isOpen, stepIndex]);

  const persistProgress = async (patch: {
    lastStep?: number;
    completed?: boolean;
    skipped?: boolean;
  }) => {
    setSaving(true);
    try {
      const { progress: updated } = await apiClient.updateOnboarding({
        organizationId,
        role,
        ...patch,
      });
      setProgress(updated);
      onProgressChange?.(updated);
    } catch (err) {
      console.error('Failed to persist onboarding progress:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleNext = async () => {
    const isLast = stepIndex >= steps.length - 1;
    if (isLast) {
      await persistProgress({ lastStep: steps.length - 1, completed: true, skipped: false });
      setIsOpen(false);
      setShowResumeBanner(false);
      return;
    }
    const nextIdx = stepIndex + 1;
    setStepIndex(nextIdx);
    void persistProgress({ lastStep: nextIdx });
  };

  const handlePrev = () => {
    if (stepIndex <= 0) return;
    const prevIdx = stepIndex - 1;
    setStepIndex(prevIdx);
    void persistProgress({ lastStep: prevIdx });
  };

  const handleSkip = async () => {
    await persistProgress({ lastStep: stepIndex, skipped: true, completed: false });
    setIsOpen(false);
    setShowResumeBanner(false);
  };

  const handleCloseTemporary = () => {
    // Save current step without marking skipped/completed so user gets resume prompt on return!
    void persistProgress({ lastStep: Math.max(1, stepIndex), completed: false, skipped: false });
    setIsOpen(false);
    setShowResumeBanner(true);
  };

  const handleResume = () => {
    setShowResumeBanner(false);
    setIsOpen(true);
  };

  const roleLabel = ROLE_METADATA[role].labelAr;
  const progressPercent = Math.round(((stepIndex + 1) / steps.length) * 100);

  return (
    <>
      {/* Resume Banner when user exited mid-tour */}
      {showResumeBanner && !isOpen && progress && !progress.onboardingCompleted && (
        <div
          role="region"
          aria-label="استكمال دليل الاستخدام"
          className="fixed bottom-4 left-4 right-4 sm:right-auto sm:w-[420px] z-40 bg-white border border-slate-300 rounded-xl shadow-lg p-4 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-teal-50 text-[#0F5C5C] flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <div className="font-display text-sm font-semibold text-slate-900">
                استكمال دليل الاستخدام ({roleLabel})
              </div>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                توقفت سابقًا عند الخطوة {Math.min(stepIndex + 1, steps.length)} من {steps.length}.
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResume}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-md transition-colors cursor-pointer"
                >
                  استكمال الجولة
                </button>
                <button
                  type="button"
                  onClick={() => void handleSkip()}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  تخطي الدليل
                </button>
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="إغلاق إشعار الاستكمال"
            onClick={() => setShowResumeBanner(false)}
            className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Active Interactive Tour Overlay */}
      {isOpen && currentStep && (
        <div
          className="fixed inset-0 z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboarding-step-title"
        >
          {/* Dimmed backdrop */}
          <div className="fixed inset-0 bg-slate-950/55 transition-opacity" />

          {/* Live Spotlight Frame over real DOM element */}
          {highlightRect && (
            <div
              aria-hidden="true"
              className="fixed rounded-xl ring-2 ring-teal-400 bg-transparent pointer-events-none transition-all duration-200"
              style={{
                top: `${highlightRect.top}px`,
                left: `${highlightRect.left}px`,
                width: `${highlightRect.width}px`,
                height: `${highlightRect.height}px`,
                boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.45)',
              }}
            />
          )}

          {/* Guided Step Card (Responsive, always readable & accessible) */}
          <div className="fixed inset-x-4 bottom-5 sm:inset-x-auto sm:left-6 sm:bottom-6 sm:w-[460px] max-w-[calc(100vw-2rem)] z-50 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
            {/* Progress Track */}
            <div className="h-1.5 bg-slate-100 w-full">
              <div
                className="h-full bg-[#0F5C5C] transition-all duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <div className="p-6">
              {/* Header row */}
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2 text-xs text-[#0F5C5C] font-medium">
                  <Compass className="w-4 h-4 shrink-0" />
                  <span>
                    دليل {roleLabel} · {currentStep.stageLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    الخطوة {stepIndex + 1} من {steps.length}
                  </span>
                  <button
                    type="button"
                    onClick={handleCloseTemporary}
                    title="حفظ التقدم والإغلاق مؤقتًا"
                    aria-label="إغلاق مؤقت وحفظ التقدم"
                    className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Step Content */}
              <h2
                id="onboarding-step-title"
                className="font-display text-lg font-bold text-slate-900 leading-snug mb-2.5"
              >
                {currentStep.title}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed mb-4">
                {currentStep.description}
              </p>

              {/* Practical Example Box */}
              <div className="p-3.5 rounded-lg bg-[#F7F9FA] border border-slate-200 text-xs text-slate-700 leading-relaxed mb-5">
                <span className="font-semibold text-[#0F5C5C] ml-1">مثال عملي:</span>
                {currentStep.practicalExample}
              </div>

              {/* Step Indicators + Controls */}
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => void handleSkip()}
                  disabled={saving}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 whitespace-nowrap cursor-pointer"
                >
                  تخطي الدليل
                </button>

                <div className="flex items-center gap-2">
                  {stepIndex > 0 && (
                    <button
                      type="button"
                      onClick={handlePrev}
                      disabled={saving}
                      className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                      <span>السابق</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleNext()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {stepIndex >= steps.length - 1 ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>إنهاء والبدء</span>
                      </>
                    ) : (
                      <>
                        <span>التالي</span>
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
