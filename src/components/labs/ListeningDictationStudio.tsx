import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Headphones,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  apiClient,
  type AudioLabItemClientDto,
  type AudioLabSubmitResultClientDto,
} from '../../lib/apiClient.ts';
import type { SessionType } from '../../shared/mastery.ts';

interface ListeningDictationStudioProps {
  organizationId?: number | null;
  onLaunchSkillPractice: (skillId: number, sessionType: SessionType) => void;
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const byteChars = atob(base64);
  const byteArray = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i += 1) {
    byteArray[i] = byteChars.charCodeAt(i);
  }
  const blob = new Blob([byteArray], { type: mimeType });
  return URL.createObjectURL(blob);
}

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ListeningDictationStudio({
  organizationId,
  onLaunchSkillPractice,
}: ListeningDictationStudioProps) {
  const [modeFilter, setModeFilter] = useState<'dictation' | 'listening'>('dictation');
  const [items, setItems] = useState<AudioLabItemClientDto[]>([]);
  const [canManageAudio, setCanManageAudio] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [audioSourceLabel, setAudioSourceLabel] = useState<string>('');
  const [audioError, setAudioError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [playCount, setPlayCount] = useState<number>(0);

  // Student response state
  const [dictationText, setDictationText] = useState('');
  const [listeningAnswers, setListeningAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<AudioLabSubmitResultClientDto | null>(null);

  // Staff audio management & new exercise composer
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [staffNotice, setStaffNotice] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newMode, setNewMode] = useState<'dictation' | 'listening'>('dictation');
  const [newDifficulty, setNewDifficulty] = useState<1 | 2 | 3>(1);
  const [newSkillCode, setNewSkillCode] = useState('SP-WQ-01');
  const [newVocalizedText, setNewVocalizedText] = useState('');
  const [newFocusRule, setNewFocusRule] = useState('');
  const [creatingItem, setCreatingItem] = useState(false);

  const loadItems = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await apiClient.listAudioLabItems({ organizationId, mode: 'all' });
      setItems(res.items);
      setCanManageAudio(res.canManageAudio);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'تعذّر تحميل تمارين الاستماع والإملاء.');
    } finally {
      setLoadingList(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const filteredItems = items.filter((item) => item.mode === modeFilter);
  const selectedItem =
    filteredItems.find((item) => item.id === selectedItemId) ?? filteredItems[0] ?? null;

  useEffect(() => {
    if (selectedItem && selectedItem.id !== selectedItemId) {
      setSelectedItemId(selectedItem.id);
    }
  }, [selectedItem, selectedItemId]);

  // Reset audio & form state whenever selected item changes
  const revokeCurrentAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setAudioReady(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setAudioError(null);
  }, []);

  useEffect(() => {
    revokeCurrentAudio();
    setPlayCount(0);
    setDictationText('');
    setListeningAnswers({});
    setResult(null);
    setStaffNotice(null);
  }, [selectedItem?.id, revokeCurrentAudio]);

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
    };
  }, []);

  const loadAudioForSelected = useCallback(
    async (refreshTts = false): Promise<boolean> => {
      if (!selectedItem) return false;
      setAudioLoading(true);
      setAudioError(null);
      try {
        const res = await apiClient.getAudioLabItemAudio(selectedItem.id, {
          organizationId,
          refreshTts,
        });
        revokeCurrentAudio();
        const url = base64ToBlobUrl(res.base64Data, res.mimeType);
        blobUrlRef.current = url;
        if (audioRef.current) {
          audioRef.current.src = url;
          audioRef.current.playbackRate = playbackRate;
          audioRef.current.load();
        }
        setAudioReady(true);
        setAudioSourceLabel(
          res.source === 'teacher_recording'
            ? `تسجيل المعلم (${res.fileName})`
            : res.source === 'tts_cached'
            ? 'نطق عربي فصيح (محفوظ مؤقتًا)'
            : 'نطق عربي فصيح (مُجهّز الآن)'
        );
        return true;
      } catch (err) {
        setAudioError(
          err instanceof Error ? err.message : 'تعذّر تجهيز التسجيل الصوتي لهذا التمرين.'
        );
        return false;
      } finally {
        setAudioLoading(false);
      }
    },
    [selectedItem, organizationId, playbackRate, revokeCurrentAudio]
  );

  const handleTogglePlay = async () => {
    if (!selectedItem) return;
    const audioEl = audioRef.current;
    if (!audioEl) return;

    if (isPlaying) {
      audioEl.pause();
      setIsPlaying(false);
      return;
    }

    // Enforce replay budget for students before submission (staff can always replay freely)
    if (!canManageAudio && !result && currentTime === 0 && playCount >= selectedItem.maxReplays) {
      setAudioError(
        `بلغتَ الحد الأقصى لعدد مرات الاستماع (${selectedItem.maxReplays}) لهذا التمرين. يمكنك تسليم إجابتك الآن ثم إعادة الاستماع بحرية.`
      );
      return;
    }

    if (!audioReady) {
      const ok = await loadAudioForSelected(false);
      if (!ok) return;
    }

    try {
      audioEl.playbackRate = playbackRate;
      if (audioEl.currentTime === 0 || audioEl.ended) {
        setPlayCount((c) => c + 1);
      }
      await audioEl.play();
      setIsPlaying(true);
    } catch {
      setAudioError('تعذّر تشغيل الصوت في المتصفح. حاول الضغط مرة أخرى.');
    }
  };

  const handleSpeedChange = (speed: number) => {
    setPlaybackRate(speed);
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  };

  const handleSubmit = async () => {
    if (!selectedItem || submitting) return;
    setSubmitting(true);
    setAudioError(null);
    try {
      const res = await apiClient.submitAudioLabAttempt(selectedItem.id, {
        organizationId,
        submittedText: selectedItem.mode === 'dictation' ? dictationText : undefined,
        submittedAnswers: selectedItem.mode === 'listening' ? listeningAnswers : undefined,
        listenCount: Math.max(1, playCount),
      });
      setResult(res);
      void loadItems();
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'تعذّر تصحيح المحاولة.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTeacherFileUpload = async (file: File | null) => {
    if (!file || !selectedItem) return;
    if (file.size > 5 * 1024 * 1024) {
      setAudioError('يتجاوز حجم الملف الحد الأقصى المسموح به (5 ميجابايت).');
      return;
    }

    setUploadingAudio(true);
    setAudioError(null);
    setStaffNotice(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const out = typeof reader.result === 'string' ? reader.result : '';
          resolve(out.replace(/^data:[^;]+;base64,/i, ''));
        };
        reader.onerror = () => reject(new Error('تعذّرت قراءة الملف الصوتي.'));
        reader.readAsDataURL(file);
      });

      await apiClient.uploadAudioLabCustomRecording(selectedItem.id, {
        organizationId,
        mimeType: file.type || 'audio/mpeg',
        base64Data,
        fileName: file.name,
      });

      setStaffNotice('تم رفع تسجيل المعلم الصوتي بنجاح وأصبح الصوت المعتمد للتمرين.');
      revokeCurrentAudio();
      await loadItems();
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'تعذّر رفع التسجيل الصوتي.');
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleClearTeacherAudio = async () => {
    if (!selectedItem) return;
    setUploadingAudio(true);
    setAudioError(null);
    setStaffNotice(null);
    try {
      await apiClient.clearAudioLabCustomRecording(selectedItem.id, organizationId);
      setStaffNotice('تم حذف التسجيل الخاص؛ سيعود التمرين تلقائيًا إلى النطق العربي الفصيح.');
      revokeCurrentAudio();
      await loadItems();
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'تعذّر حذف التسجيل الصوتي.');
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleCreateExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newVocalizedText.trim() || !newFocusRule.trim()) {
      setAudioError('يرجى استكمال عنوان التمرين والنص المضبوط بالشكل والقاعدة المستهدفة.');
      return;
    }
    setCreatingItem(true);
    setAudioError(null);
    try {
      const created = await apiClient.createAudioLabItem({
        organizationId,
        mode: newMode,
        title: newTitle.trim(),
        difficultyLevel: newDifficulty,
        gradeBand: '4-9',
        targetSkillCode: newSkillCode.trim().toUpperCase(),
        vocalizedText: newVocalizedText.trim(),
        maxReplays: 3,
        focusRuleAr: newFocusRule.trim(),
      });
      setShowCreateForm(false);
      setNewTitle('');
      setNewVocalizedText('');
      setNewFocusRule('');
      setModeFilter(newMode);
      await loadItems();
      setSelectedItemId(created.item.id);
      setStaffNotice('تمت إضافة التمرين الصوتي الجديد بنجاح.');
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'تعذّر إنشاء التمرين الصوتي.');
    } finally {
      setCreatingItem(false);
    }
  };

  const dictationCount = items.filter((i) => i.mode === 'dictation').length;
  const listeningCount = items.filter((i) => i.mode === 'listening').length;

  return (
    <div className="space-y-5">
      {/* Hidden native audio element controlled by custom accessible UI */}
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onEnded={() => setIsPlaying(false)}
        onError={() => {
          setIsPlaying(false);
          setAudioError('تعذّر تشغيل الملف الصوتي.');
        }}
      />

      {/* Mode Switcher + Staff New Exercise Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
          <button
            type="button"
            onClick={() => setModeFilter('dictation')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              modeFilter === 'dictation'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>الإملاء الصوتي ({dictationCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setModeFilter('listening')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              modeFilter === 'listening'
                ? 'bg-[#0F5C5C] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>الاستيعاب السماعي ({listeningCount})</span>
          </button>
        </div>

        {canManageAudio && (
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F5C5C] bg-white border border-teal-200 hover:bg-teal-50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreateForm ? 'إغلاق نموذج الإضافة' : 'إضافة تمرين صوتي جديد'}</span>
          </button>
        )}
      </div>

      {/* Staff Create New Exercise Drawer */}
      {canManageAudio && showCreateForm && (
        <form
          onSubmit={(e) => void handleCreateExercise(e)}
          className="bg-white border border-teal-200 rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="font-display text-sm font-bold text-slate-900">
              إنشاء تمرين إملاء أو استماع جديد للمدرسة
            </h4>
            <span className="text-xs text-slate-500">يدعم النطق الفصيح التلقائي أو رفع صوت المعلم</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">النوع</label>
              <select
                value={newMode}
                onChange={(e) => setNewMode(e.target.value as 'dictation' | 'listening')}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="dictation">إملاء صوتي</option>
                <option value="listening">استيعاب سماعي</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">المستوى</label>
              <select
                value={newDifficulty}
                onChange={(e) => setNewDifficulty(Number(e.target.value) as 1 | 2 | 3)}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value={1}>تأسيسي (١)</option>
                <option value={2}>متوسط (٢)</option>
                <option value={3}>متقدم (٣)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">رمز المهارة المرتبطة</label>
              <input
                type="text"
                value={newSkillCode}
                onChange={(e) => setNewSkillCode(e.target.value)}
                placeholder="SP-WQ-01 أو LC-U1-01"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">عنوان التمرين</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثال: همزة القطع في الأفعال الرباعية"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">القاعدة اللغوية المستهدفة</label>
              <input
                type="text"
                value={newFocusRule}
                onChange={(e) => setNewFocusRule(e.target.value)}
                placeholder="وصف مختصر لما يقيسه التمرين..."
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              النص العربي المضبوط بالشكل (يُقرأ صوتيًا ويُصحَّح على أساسه)
            </label>
            <textarea
              rows={3}
              value={newVocalizedText}
              onChange={(e) => setNewVocalizedText(e.target.value)}
              placeholder="أَكْرَمَ الْمُعَلِّمُ الطُّلَّابَ الْمُجْتَهِدِينَ..."
              className="w-full px-3 py-2 text-sm leading-loose bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={creatingItem}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer disabled:opacity-50"
            >
              {creatingItem ? 'جاري الحفظ...' : 'حفظ التمرين الصوتي'}
            </button>
          </div>
        </form>
      )}

      {listError && (
        <div role="alert" className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          {listError}
        </div>
      )}

      {loadingList ? (
        <div className="h-64 bg-white border border-slate-200 rounded-2xl animate-pulse" />
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
          لا توجد تمارين متاحة في هذا النمط حاليًا.
        </div>
      ) : (
        /* Two-Zone Educational Sandbox Layout (~65% Interactive Audio Stage + ~35% Coaching & Exercise Deck) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT / MAIN ZONE (8 cols ≈ 66%): Audio Player + Dictation/Listening Stage */}
          <div className="lg:col-span-8 space-y-4">
            {selectedItem && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                {/* Header Metadata */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono text-[#0F5C5C] font-semibold">
                        {selectedItem.itemCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        المستوى{' '}
                        {selectedItem.difficultyLevel === 1
                          ? 'التأسيسي'
                          : selectedItem.difficultyLevel === 2
                          ? 'المتوسط'
                          : 'المتقدم'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>المهارة: {selectedItem.targetSkillTitle}</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      {selectedItem.title}
                    </h3>
                  </div>

                  {selectedItem.bestAccuracy !== null && (
                    <div className="text-xs font-mono tabular-nums text-[#15803D] font-semibold">
                      أعلى دقة: {selectedItem.bestAccuracy}%
                    </div>
                  )}
                </div>

                {/* Interactive Audio Player */}
                <div className="rounded-xl bg-[#F7F9FA] border border-slate-200 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={audioLoading}
                        onClick={() => void handleTogglePlay()}
                        className="w-11 h-11 rounded-xl bg-[#0F5C5C] hover:bg-[#0B4747] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                        aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل الصوت'}
                      >
                        {audioLoading ? (
                          <RefreshCw className="w-5 h-5 animate-spin" />
                        ) : isPlaying ? (
                          <Pause className="w-5 h-5" />
                        ) : (
                          <Play className="w-5 h-5" />
                        )}
                      </button>

                      <div className="space-y-0.5">
                        <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                          <Volume2 className="w-4 h-4 text-[#0F5C5C]" />
                          <span>
                            {audioLoading
                              ? 'جاري تجهيز النطق العربي الفصيح...'
                              : isPlaying
                              ? 'جاري القراءة الصوتية...'
                              : audioReady
                              ? 'اضغط للاستماع'
                              : 'استمع إلى النص العربي الفصيح'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {audioSourceLabel ||
                            (selectedItem.audioSource === 'teacher_recording'
                              ? 'مصدر الصوت: تسجيل المعلم'
                              : 'مصدر الصوت: نطق عربي فصيح آلي')}
                          {' · '}
                          مرات الاستماع: {playCount}
                          {!canManageAudio && !result ? ` / ${selectedItem.maxReplays}` : ''}
                        </div>
                      </div>
                    </div>

                    {/* Playback Speed Controls */}
                    <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-1">
                      {[
                        { rate: 0.75, label: '0.75x بطيء' },
                        { rate: 1, label: '1x قياسي' },
                        { rate: 1.15, label: '1.15x' },
                      ].map((opt) => (
                        <button
                          key={opt.rate}
                          type="button"
                          onClick={() => handleSpeedChange(opt.rate)}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                            playbackRate === opt.rate
                              ? 'bg-[#0F5C5C] text-white'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Audio Scrubber */}
                  <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500">
                    <span>{formatAudioTime(currentTime)}</span>
                    <input
                      type="range"
                      min={0}
                      max={duration || 100}
                      step={0.1}
                      value={currentTime}
                      disabled={!audioReady}
                      onChange={(e) => {
                        const t = Number(e.target.value);
                        setCurrentTime(t);
                        if (audioRef.current) audioRef.current.currentTime = t;
                      }}
                      aria-label="شريط تقدم التسجيل الصوتي"
                      className="flex-1 accent-[#0F5C5C] cursor-pointer disabled:opacity-40"
                    />
                    <span>{formatAudioTime(duration)}</span>
                  </div>
                </div>

                {/* Staff Hybrid Audio Management Bar */}
                {canManageAudio && (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        إدارة الصوت للمعلم والمشرف
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F5C5C] bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer transition-colors">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingAudio ? 'جاري الرفع...' : 'رفع تسجيل بصوت المعلم'}</span>
                          <input
                            type="file"
                            accept="audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,audio/webm,audio/ogg"
                            disabled={uploadingAudio}
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              void handleTeacherFileUpload(file);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>

                        {selectedItem.audioSource === 'teacher_recording' ? (
                          <button
                            type="button"
                            disabled={uploadingAudio}
                            onClick={() => void handleClearTeacherAudio()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>إزالة صوت المعلم</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={audioLoading}
                            onClick={() => void loadAudioForSelected(true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>تحديث النطق الآلي</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {selectedItem.vocalizedTextPreview && (
                      <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-2.5 leading-loose">
                        <span className="font-semibold text-slate-800">النص المرجعي (مرئي للمعلم فقط): </span>
                        {selectedItem.vocalizedTextPreview}
                      </div>
                    )}
                  </div>
                )}

                {staffNotice && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                    <span>{staffNotice}</span>
                  </div>
                )}

                {audioError && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                    <span>{audioError}</span>
                  </div>
                )}

                {/* DICTATION INPUT OR LISTENING QUESTIONS */}
                {selectedItem.mode === 'dictation' ? (
                  <div className="space-y-3">
                    <label
                      htmlFor="arabic-dictation-input"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      اكتب الجملة العربية التي استمعتَ إليها بدقة إملائية (لا يلزم كتابة الحركات، مع العناية بالهمزات والتاءات والألف اللينة):
                    </label>
                    <textarea
                      id="arabic-dictation-input"
                      rows={4}
                      dir="rtl"
                      spellCheck={false}
                      autoComplete="off"
                      autoCorrect="off"
                      value={dictationText}
                      onChange={(e) => setDictationText(e.target.value)}
                      placeholder="استمع أولًا بالضغط على زر التشغيل، ثم اكتب الجملة هنا..."
                      className="w-full px-4 py-3 text-lg leading-loose text-slate-900 bg-white border border-slate-300 rounded-xl focus:border-[#0F5C5C] outline-none"
                    />

                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setDictationText('');
                          setResult(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>مسح وإعادة المحاولة</span>
                      </button>

                      <button
                        type="button"
                        disabled={submitting || !dictationText.trim()}
                        onClick={() => void handleSubmit()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{submitting ? 'جاري التصحيح الإملائي...' : 'تصحيح الإملاء الآن'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <p className="text-xs font-semibold text-slate-700">
                      استمع للنص المسموع جيدًا ثم أجب عن أسئلة الفهم السماعي (سيظهر النص المقروء بعد التسليم للمراجعة):
                    </p>
                    {selectedItem.comprehensionQuestions.map((q, idx) => (
                      <div
                        key={q.id}
                        className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                      >
                        <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                          {idx + 1}. {q.prompt}
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {q.options.map((opt) => {
                            const selected = listeningAnswers[q.id] === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() =>
                                  setListeningAnswers((prev) => ({ ...prev, [q.id]: opt.key }))
                                }
                                className={`text-right px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm transition-colors flex items-center gap-2.5 cursor-pointer ${
                                  selected
                                    ? 'bg-teal-50 border-[#0F5C5C] text-slate-900 font-semibold'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span
                                  className={`w-6 h-6 rounded flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                                    selected
                                      ? 'bg-[#0F5C5C] text-white'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {opt.key}
                                </span>
                                <span>{opt.text}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={
                          submitting ||
                          selectedItem.comprehensionQuestions.some((q) => !listeningAnswers[q.id])
                        }
                        onClick={() => void handleSubmit()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{submitting ? 'جاري التقييم...' : 'اعتماد إجابات الاستماع'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* LIVE VISUAL EVALUATION RESULT */}
                {result && result.mode === 'dictation' && (
                  <div className="border-t border-slate-200 pt-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-slate-500">نتيجة المصحّح الإملائي العربي</p>
                        <p className="text-sm font-semibold text-slate-900 mt-0.5">
                          {result.encouragingFeedbackAr}
                        </p>
                      </div>
                      <div
                        className={`font-mono text-xl font-bold tabular-nums ${
                          result.accuracyPercent >= 80
                            ? 'text-[#15803D]'
                            : result.accuracyPercent >= 50
                            ? 'text-[#B45309]'
                            : 'text-[#BE123C]'
                        }`}
                      >
                        {result.accuracyPercent}% ({result.matchedWordsCount}/{result.totalExpectedWords})
                      </div>
                    </div>

                    {/* Word-by-Word Visual Diff */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        مقارنة الكلمات (الأخضر صواب · الكهرماني خطأ إملائي · الأحمر كلمة ناقصة/زائدة):
                      </div>
                      <div className="flex flex-wrap gap-2 leading-loose text-base">
                        {result.tokens.map((tok) => {
                          if (tok.status === 'matched') {
                            return (
                              <span
                                key={tok.index}
                                className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#15803D] border border-emerald-200 font-medium"
                              >
                                {tok.expectedWord}
                              </span>
                            );
                          }
                          if (tok.status === 'misspelled') {
                            return (
                              <span
                                key={tok.index}
                                className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-950 inline-flex items-center gap-1.5"
                                title={tok.errorLabelAr ?? undefined}
                              >
                                <span className="line-through text-rose-700">{tok.studentWord}</span>
                                <span className="text-slate-400">←</span>
                                <span className="font-bold text-[#0F5C5C]">{tok.expectedWord}</span>
                              </span>
                            );
                          }
                          if (tok.status === 'missing') {
                            return (
                              <span
                                key={tok.index}
                                className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-900"
                              >
                                [ناقص: {tok.expectedWord}]
                              </span>
                            );
                          }
                          return (
                            <span
                              key={tok.index}
                              className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 line-through"
                            >
                              {tok.studentWord}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* Full Vocalized Reference Text */}
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 text-sm leading-loose text-slate-800">
                      <span className="text-xs font-bold text-[#0F5C5C] block mb-1">
                        النص الصحيح مضبوطًا بالشكل:
                      </span>
                      {result.vocalizedText}
                    </div>
                  </div>
                )}

                {result && result.mode === 'listening' && (
                  <div className="border-t border-slate-200 pt-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h4 className="font-display text-sm font-bold text-slate-900">
                        نتيجة الاستيعاب السماعي
                      </h4>
                      <span className="font-mono text-lg font-bold tabular-nums text-[#0F5C5C]">
                        {result.accuracyPercent}% ({result.correctCount}/{result.totalQuestions})
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {result.questionResults.map((qr, i) => (
                        <div
                          key={qr.id}
                          className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                            qr.isCorrect
                              ? 'bg-emerald-50/70 border-emerald-200'
                              : 'bg-amber-50/80 border-amber-200'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            {qr.isCorrect ? (
                              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-[#B45309] shrink-0" />
                            )}
                            <span>
                              {i + 1}. {qr.prompt}
                            </span>
                          </div>
                          <p className="text-slate-700 leading-relaxed pr-5">{qr.explanation}</p>
                        </div>
                      ))}
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm leading-loose text-slate-800">
                      <span className="text-xs font-bold text-[#0F5C5C] block mb-1">
                        النص المسموع كاملًا للمراجعة:
                      </span>
                      {result.vocalizedText}
                    </div>

                    {result.recommendedSkillId && (
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchSkillPractice(result.recommendedSkillId!, 'practice')
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>تدرّب على مهارة: {result.recommendedSkillTitle}</span>
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>

          {/* RIGHT / SIDE DECK (4 cols ≈ 34%): Orthographic Diagnosis + Exercise Selector */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Pedagogical Rule & Classified Orthographic Errors */}
            {result && result.mode === 'dictation' && result.errorSummary.length > 0 ? (
              <section className="bg-white border border-amber-200 rounded-2xl p-4 space-y-3">
                <h4 className="font-display text-sm font-bold text-slate-900">
                  تصنيف الأخطاء الإملائية والعلاج المباشر
                </h4>
                <div className="space-y-3">
                  {result.errorSummary.map((errItem) => (
                    <div
                      key={errItem.category}
                      className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/80 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-amber-950">{errItem.labelAr}</span>
                        <span className="font-mono tabular-nums text-[#B45309] font-semibold">
                          {errItem.count} خطأ
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{errItem.tipAr}</p>
                      {errItem.recommendedSkillId && (
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchSkillPractice(errItem.recommendedSkillId!, 'remediation')
                          }
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#B45309] hover:bg-amber-800 rounded-lg cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>تدرّب على: {errItem.recommendedSkillTitle}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ) : selectedItem ? (
              <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
                <h4 className="font-display text-xs font-bold text-[#0F5C5C]">
                  القاعدة اللغوية المستهدفة في هذا التمرين
                </h4>
                <p className="text-xs text-slate-700 leading-relaxed">{selectedItem.focusRuleAr}</p>
              </section>
            ) : null}

            {/* Exercise Selector List */}
            <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-xs font-bold text-slate-900">
                  {modeFilter === 'dictation' ? 'تمارين الإملاء الصوتي' : 'نصوص الاستيعاب السماعي'}
                </h4>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {filteredItems.length} تمرين
                </span>
              </div>

              <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
                {filteredItems.map((item) => {
                  const isActive = selectedItem?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedItemId(item.id)}
                      className={`w-full text-right p-3 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                        isActive
                          ? 'bg-teal-50/70 border-[#0F5C5C]'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="font-mono text-[#0F5C5C] font-semibold">
                          {item.itemCode}
                        </span>
                        <span className="tabular-nums">
                          {item.bestAccuracy !== null
                            ? `أفضل نتيجة ${item.bestAccuracy}%`
                            : `مستوى ${item.difficultyLevel}`}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-900 line-clamp-2">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {item.audioSource === 'teacher_recording'
                          ? 'بصوت المعلم'
                          : 'نطق فصيح آلي'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
