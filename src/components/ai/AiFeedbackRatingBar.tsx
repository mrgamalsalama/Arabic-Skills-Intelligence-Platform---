import { useState } from 'react';
import { Check, Flag, Star } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.ts';
import type { AiFeedbackItemDto } from '../../shared/types.ts';

interface AiFeedbackRatingBarProps {
  feedback: AiFeedbackItemDto;
  organizationId: number | null;
  onUpdated?: (updated: AiFeedbackItemDto) => void;
}

export function AiFeedbackRatingBar({
  feedback,
  organizationId,
  onUpdated,
}: AiFeedbackRatingBarProps) {
  const [rating, setRating] = useState<number>(feedback.qualityRating ?? 0);
  const [showReport, setShowReport] = useState(false);
  const [issueText, setIssueText] = useState(feedback.reportedIssue ?? '');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (feedback.id <= 0) return null;

  const submitRating = async (nextRating: number, nextIssue?: string | null) => {
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      const res = await apiClient.rateAiFeedback(feedback.id, {
        organizationId,
        qualityRating: nextRating,
        reportedIssue: nextIssue !== undefined ? nextIssue : issueText || null,
      });
      setRating(res.feedback.qualityRating ?? nextRating);
      setSavedNotice(true);
      onUpdated?.(res.feedback);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ التقييم.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pt-3 mt-3 border-t border-slate-200/80 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">قيّم وضوح وفائدة الإرشاد:</span>
          <div className="flex items-center gap-0.5" role="group" aria-label="تقييم الجودة">
            {[1, 2, 3, 4, 5].map((star) => {
              const active = star <= rating;
              return (
                <button
                  key={star}
                  type="button"
                  disabled={saving}
                  onClick={() => void submitRating(star)}
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    active ? 'text-[#B45309]' : 'text-slate-300 hover:text-amber-500'
                  }`}
                  aria-label={`تقييم ${star} من 5`}
                >
                  <Star className={`w-3.5 h-3.5 ${active ? 'fill-current' : ''}`} />
                </button>
              );
            })}
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-[#15803D] font-medium">
              <Check className="w-3.5 h-3.5" />
              <span>تم الحفظ</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowReport((v) => !v)}
          className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 cursor-pointer"
        >
          <Flag className="w-3.5 h-3.5" />
          <span>{showReport ? 'إغلاق الملاحظة' : 'الإبلاغ عن ملاحظة لغوية'}</span>
        </button>
      </div>

      {showReport && (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={issueText}
            onChange={(e) => setIssueText(e.target.value)}
            maxLength={400}
            placeholder="اذكر بإيجاز أي ملاحظة لغوية أو تربوية للمراجعة..."
            className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
          <button
            type="button"
            disabled={saving || !issueText.trim()}
            onClick={() => void submitRating(rating > 0 ? rating : 2, issueText.trim())}
            className="px-3 py-1.5 text-xs font-medium text-white bg-slate-800 hover:bg-slate-900 disabled:opacity-50 rounded-lg cursor-pointer"
          >
            إرسال الملاحظة
          </button>
        </div>
      )}

      {error && <p className="text-xs text-[#B45309]">{error}</p>}
    </div>
  );
}
