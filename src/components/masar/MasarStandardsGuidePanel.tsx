import React, { useMemo, useState } from 'react';
import { BookOpenCheck, Printer, X } from 'lucide-react';
import {
  MASAR_COGNITIVE_BALANCE,
  MASAR_DOMAIN_META,
  MASAR_ITEM_QUALITY_STANDARDS,
  MASAR_NORMS_DISCLAIMER_AR,
  MASAR_PROCTORING_STANDARDS,
  MASAR_PSYCHOMETRIC_STANDARDS,
  MASAR_QUADRANT_MATRIX,
  MASAR_QUINTILE_RUBRIC,
  MASAR_STAGE_BLUEPRINTS,
  MASAR_TEST_MODE_META,
  getMasarEffectiveDomainWeights,
  type MasarDomainCode,
  type MasarStageKey,
  type MasarTestMode,
} from '../../shared/masar.ts';

interface MasarStandardsGuidePanelProps {
  organizationName?: string | null;
}

const STAGE_ORDER: MasarStageKey[] = ['1-3', '4-6', '7-9', '10-12'];
const DOMAIN_ORDER: MasarDomainCode[] = ['reading', 'vocabulary', 'structures', 'writing_comm'];

const STAGE_REPRESENTATIVE_GRADE: Record<MasarStageKey, number> = {
  '1-3': 2,
  '4-6': 4,
  '7-9': 8,
  '10-12': 11,
};

const DOMAIN_BAR_COLORS: Record<MasarDomainCode, string> = {
  reading: 'bg-[#0F5C5C]',
  vocabulary: 'bg-[#0369A1]',
  structures: 'bg-[#B45309]',
  writing_comm: 'bg-[#475569]',
};

const COGNITIVE_BAR_COLORS = ['bg-[#0F5C5C]', 'bg-[#0369A1]', 'bg-[#B45309]'];

export const MasarStandardsGuidePanel: React.FC<MasarStandardsGuidePanelProps> = ({
  organizationName,
}) => {
  const [selectedStage, setSelectedStage] = useState<MasarStageKey>('4-6');
  const [selectedMode, setSelectedMode] = useState<MasarTestMode>('comprehensive');
  const [showPrintModal, setShowPrintModal] = useState(false);

  const activeBlueprint = MASAR_STAGE_BLUEPRINTS[selectedStage];
  const modeMeta = MASAR_TEST_MODE_META[selectedMode];

  const effectiveDomainBreakdown = useMemo(() => {
    const repGrade = STAGE_REPRESENTATIVE_GRADE[selectedStage];
    const weights = getMasarEffectiveDomainWeights(repGrade, selectedMode);
    const totalQuestions = modeMeta.recommendedQuestionCount;
    return DOMAIN_ORDER.map((dc) => {
      const pct = Math.round((weights[dc] ?? 0) * 100);
      const qCount = Math.round((weights[dc] ?? 0) * totalQuestions);
      return {
        domainCode: dc,
        labelAr: MASAR_DOMAIN_META[dc].labelAr,
        pct,
        qCount,
        active: modeMeta.domains.includes(dc),
      };
    });
  }, [modeMeta.domains, modeMeta.recommendedQuestionCount, selectedMode, selectedStage]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-3xl">
          <div className="text-xs font-semibold text-[#0F5C5C] flex items-center gap-1.5">
            <BookOpenCheck className="w-4 h-4 shrink-0" />
            <span>AERA / APA / NCME · NWEA MAP Growth · PIRLS &amp; PISA · إطارات اللغة العربية</span>
          </div>
          <h3 className="text-xl font-bold text-slate-900">
            الدليل المرجعي لمعايير التقييم والاعتمادية لاختبارات «مسار»
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            وثيقة معيارية تحكم بناء الأسئلة، والأوزان النسبية لكل مرحلة عمرية، ودقة القياس السيكومتري، وتفسير نتائج التحصيل والنمو والقرارات التربوية للمدرسة والمعلم وولي الأمر.
          </p>
          <p className="text-xs text-slate-500 leading-relaxed pt-1">
            {MASAR_NORMS_DISCLAIMER_AR}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowPrintModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Printer className="w-4 h-4" />
          <span>طباعة دليل المعايير الرسمي (A4)</span>
        </button>
      </section>

      {/* Section 1: Psychometric & International Measurement Standards */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-slate-500">أولًا · جودة وموثوقية القياس</div>
          <h4 className="text-base font-bold text-slate-900">
            المعايير السيكومترية والقياسية العالمية المطبّقة في المحرك
          </h4>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-bold">المعيار القياسي</th>
                <th className="py-3 px-4 font-bold">المرجعية العالمية</th>
                <th className="py-3 px-4 font-bold">الحد المعتمد في «مسار»</th>
                <th className="py-3 px-4 font-bold">الدلالة التربوية والإجرائية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MASAR_PSYCHOMETRIC_STANDARDS.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                    {item.standardAr}
                  </td>
                  <td className="py-3 px-4 text-slate-600 font-medium whitespace-nowrap">
                    {item.internationalRef}
                  </td>
                  <td className="py-3 px-4 font-bold text-[#0F5C5C] tabular-nums whitespace-nowrap">
                    {item.benchmarkAr}
                  </td>
                  <td className="py-3 px-4 text-slate-600 leading-relaxed">
                    {item.pedagogicalMeaningAr}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Interactive Stage-Specific Developmental Blueprint Explorer */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-slate-500">
              ثانيًا · الملاءمة العمرية وتوزيع المجالات الأربعة (مفعّل آليًا داخل المحرك التكيفي)
            </div>
            <h4 className="text-base font-bold text-slate-900">
              مصفوفة الأوزان النسبية ومواصفات النصوص حسب المرحلة العمرية
            </h4>
          </div>

          {/* Interactive Stage Switcher */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
            {STAGE_ORDER.map((sk) => {
              const bp = MASAR_STAGE_BLUEPRINTS[sk];
              const isSelected = selectedStage === sk;
              return (
                <button
                  key={sk}
                  type="button"
                  onClick={() => setSelectedStage(sk)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-white text-[#0F5C5C] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  الصفوف {sk}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Mode Selector + Live Proportional Distribution */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  {activeBlueprint.labelAr} · {activeBlueprint.gradesRangeAr}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {activeBlueprint.referenceFrameworkAr}
                </div>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['comprehensive', 'reading', 'grammar_spelling'] as MasarTestMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSelectedMode(m)}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap ${
                      selectedMode === m
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {MASAR_TEST_MODE_META[m].shortAr}
                  </button>
                ))}
              </div>
            </div>

            {/* Stacked Proportional Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  توزيع الأسئلة المطبّق لنمط «{modeMeta.shortAr}»
                </span>
                <span className="font-bold text-slate-800 tabular-nums">
                  {modeMeta.recommendedQuestionCount} سؤالًا نموذجيًا
                </span>
              </div>
              <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-slate-100">
                {effectiveDomainBreakdown
                  .filter((d) => d.pct > 0)
                  .map((d) => (
                    <div
                      key={d.domainCode}
                      className={`${DOMAIN_BAR_COLORS[d.domainCode]} h-full transition-all duration-200`}
                      style={{ width: `${d.pct}%` }}
                      title={`${d.labelAr}: ${d.pct}%`}
                    />
                  ))}
              </div>
            </div>

            {/* Domain Breakdown Rows */}
            <div className="grid sm:grid-cols-2 gap-3">
              {effectiveDomainBreakdown.map((d) => (
                <div
                  key={d.domainCode}
                  className={`p-3.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
                    d.active
                      ? 'bg-[#F7F9FA] border-slate-200'
                      : 'bg-slate-50/50 border-slate-100 opacity-50'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-slate-900">{d.labelAr}</div>
                    <div className="text-slate-500 tabular-nums">
                      {d.active ? `نحو ${d.qCount} أسئلة في الجلسة` : 'خارج هذا النمط التخصصي'}
                    </div>
                  </div>
                  <div className="text-lg font-extrabold text-[#0F5C5C] tabular-nums">
                    {d.pct}%
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Age-Stage Linguistic & Readability Spec */}
          <div className="lg:col-span-5 bg-[#F7F9FA] border border-slate-200 rounded-xl p-5 space-y-3.5 text-xs">
            <div className="font-bold text-slate-900 text-sm border-b border-slate-200 pb-2.5">
              ضوابط النص والمحتوى لهذه المرحلة
            </div>
            <div className="space-y-1">
              <div className="font-bold text-slate-700">التركيز اللغوي المعتمد</div>
              <p className="text-slate-600 leading-relaxed">{activeBlueprint.linguisticFocusAr}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="font-bold text-slate-700">طول النص المستهدف</div>
                <div className="text-slate-600 mt-0.5 tabular-nums">
                  {activeBlueprint.wordCountTargetAr}
                </div>
              </div>
              <div>
                <div className="font-bold text-slate-700">سياسة الضبط بالشكل</div>
                <div className="text-slate-600 mt-0.5">{activeBlueprint.tashkeelPolicyAr}</div>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-200 space-y-1">
              <div className="font-bold text-slate-700">السقف النمائي والفروع المشمولة</div>
              <p className="text-slate-600 leading-relaxed">{activeBlueprint.curriculumScopeAr}</p>
            </div>
          </div>
        </div>

        {/* Full 4-Stage Summary Comparison Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 font-bold">المرحلة الدراسية</th>
                <th className="py-2.5 px-3 font-bold">القراءة والفهم</th>
                <th className="py-2.5 px-3 font-bold">الثروة اللغوية</th>
                <th className="py-2.5 px-3 font-bold">التراكيب والأساليب</th>
                <th className="py-2.5 px-3 font-bold">الكتابة والإملاء</th>
                <th className="py-2.5 px-3 font-bold">طول النص المستهدف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {STAGE_ORDER.map((sk) => {
                const bp = MASAR_STAGE_BLUEPRINTS[sk];
                return (
                  <tr
                    key={sk}
                    onClick={() => setSelectedStage(sk)}
                    className={`cursor-pointer transition-colors ${
                      selectedStage === sk ? 'bg-[#0F5C5C]/5' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                      {bp.labelAr} ({sk})
                    </td>
                    <td className="py-2.5 px-3 font-bold text-[#0F5C5C]">
                      {Math.round(bp.weights.reading * 100)}%
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">
                      {Math.round(bp.weights.vocabulary * 100)}%
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">
                      {Math.round(bp.weights.structures * 100)}%
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">
                      {Math.round(bp.weights.writing_comm * 100)}%
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{bp.wordCountTargetAr}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 3: Quintile Performance Rubric & Achievement x Growth Quadrant Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-slate-500">
            ثالثًا · تفسير النتائج والقرارات التربوية
          </div>
          <h4 className="text-base font-bold text-slate-900">
            مستويات الأداء الخمسة المعتمدة (Quintiles) ومصفوفة التحصيل × النمو
          </h4>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#F7F9FA] text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-bold">المستوى (النطاق)</th>
                <th className="py-3 px-4 font-bold">الرتبة المئينية</th>
                <th className="py-3 px-4 font-bold">التوصيف اللغوي</th>
                <th className="py-3 px-4 font-bold">القرار التربوي للمعلم والمدرسة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MASAR_QUINTILE_RUBRIC.map((row) => (
                <tr key={row.bandKey} className="hover:bg-slate-50/70">
                  <td className={`py-3 px-4 font-bold whitespace-nowrap ${row.toneClass}`}>
                    {row.rank}. {row.labelAr}
                  </td>
                  <td className="py-3 px-4 font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    {row.percentileRangeAr}
                  </td>
                  <td className="py-3 px-4 text-slate-700 leading-relaxed">{row.descriptorAr}</td>
                  <td className="py-3 px-4 text-slate-600 leading-relaxed">{row.actionAr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 2x2 Quadrant Interpretation Grid */}
        <div className="space-y-2.5 pt-2">
          <div className="text-xs font-bold text-slate-800">
            معيار الحكم على النمو عبر الفصول (مصفوفة التحصيل × النمو الرباعية):
          </div>
          <div className="grid sm:grid-cols-2 gap-3.5 text-xs">
            {MASAR_QUADRANT_MATRIX.map((q) => (
              <div
                key={q.key}
                className="p-4 rounded-xl bg-[#F7F9FA] border border-slate-200 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-slate-900">{q.titleAr}</div>
                  <span className="text-[11px] font-semibold text-[#0F5C5C]">{q.subtitleAr}</span>
                </div>
                <p className="text-slate-600 leading-relaxed">{q.interpretationAr}</p>
                <div className="pt-1.5 border-t border-slate-200/80 text-slate-700">
                  <span className="font-bold text-slate-900">الإجراء المعتمد: </span>
                  {q.schoolActionAr}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4: Arabic Question Quality Standards + Cognitive Balance */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-slate-500">
            رابعًا · تحكيم بنك الأسئلة العربية
          </div>
          <h4 className="text-base font-bold text-slate-900">
            الضوابط الستة لجودة السؤال العربي وتوازن المستويات المعرفية
          </h4>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {MASAR_ITEM_QUALITY_STANDARDS.map((rule) => (
            <div
              key={rule.num}
              className="p-4 rounded-xl border border-slate-200 bg-[#F7F9FA] space-y-1.5"
            >
              <div className="text-xs font-extrabold text-[#0F5C5C] tabular-nums">
                {rule.num}. {rule.titleAr}
              </div>
              <p className="text-slate-600 leading-relaxed">{rule.detailAr}</p>
            </div>
          ))}
        </div>

        {/* Cognitive Balance Bar */}
        <div className="pt-2 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">
              توازن المستويات المعرفية (تدرّج بلوم / PIRLS / PISA)
            </span>
            <span className="text-slate-500 tabular-nums">30% · 45% · 25%</span>
          </div>
          <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100">
            {MASAR_COGNITIVE_BALANCE.map((cb, idx) => (
              <div
                key={cb.levelAr}
                className={`${COGNITIVE_BAR_COLORS[idx]} h-full`}
                style={{ width: `${cb.sharePct}%` }}
              />
            ))}
          </div>
          <div className="grid md:grid-cols-3 gap-3 text-xs">
            {MASAR_COGNITIVE_BALANCE.map((cb) => (
              <div key={cb.levelAr} className="p-3 rounded-lg border border-slate-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">{cb.levelAr}</span>
                  <span className="font-extrabold text-[#0F5C5C] tabular-nums">{cb.sharePct}%</span>
                </div>
                <p className="text-slate-600 leading-relaxed">{cb.examplesAr}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 5: Proctoring & Fairness Governance */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-slate-500">
            خامسًا · حوكمة التطبيق وعدالة البيئة الاختبارية
          </div>
          <h4 className="text-base font-bold text-slate-900">
            معايير النزاهة والرقابة الآمنة وحماية خصوصية الطالب
          </h4>
        </div>

        <div className="grid md:grid-cols-3 gap-4 text-xs">
          {MASAR_PROCTORING_STANDARDS.map((p) => (
            <div key={p.titleAr} className="p-4 rounded-xl border border-slate-200 space-y-1.5">
              <div className="font-bold text-slate-900">{p.titleAr}</div>
              <p className="text-slate-600 leading-relaxed">{p.detailAr}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Official A4 Printable Policy Modal */}
      {showPrintModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-4 md:p-6 flex justify-center items-start"
          dir="rtl"
        >
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl overflow-hidden border border-slate-200">
            {/* Top Modal Action Bar (hidden during print) */}
            <div className="no-print flex items-center justify-between gap-4 px-5 py-3.5 bg-[#F7F9FA] border-b border-slate-200">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  معاينة الطباعة الرسمية (A4) — دليل معايير التقييم والاعتمادية لاختبارات مسار
                </div>
                <div className="text-xs text-slate-500">
                  جاهز للتصدير بصيغة PDF أو الطباعة الورقية لملف الاعتماد المدرسي وتوجيه المعلمين وأولياء الأمور
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#0F5C5C] hover:bg-[#0B4747] text-white rounded-lg"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة / حفظ PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 rounded-lg"
                >
                  <X className="w-4 h-4" />
                  <span>إغلاق</span>
                </button>
              </div>
            </div>

            {/* A4 Printable Document Body */}
            <div className="print-sheet-target p-6 md:p-8 space-y-6 text-slate-900 bg-white">
              {/* Official Document Header */}
              <div className="border-b-2 border-[#0F5C5C] pb-4 flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-bold text-[#0F5C5C]">
                    وثيقة معايير التقييم والاعتمادية القياسية · اختبارات مسار للنمو التكيفي
                  </div>
                  <h2 className="text-xl font-extrabold text-slate-900">
                    الإطار المرجعي الدولي لتقييم مهارات اللغة العربية (الصفوف 1 – 12)
                  </h2>
                  <div className="text-xs text-slate-600">
                    المرجعيات المعتمدة: AERA/APA/NCME · NWEA MAP Growth · PIRLS · PISA · إطارات اللغة العربية
                  </div>
                </div>
                <div className="text-left text-xs text-slate-600 shrink-0 space-y-0.5">
                  {organizationName && (
                    <div className="font-bold text-slate-900">{organizationName}</div>
                  )}
                  <div>المقياس الرأسي: 140 – 260</div>
                  <div className="tabular-nums">
                    تاريخ الإصدار: {new Date().toLocaleDateString('ar-SA')}
                  </div>
                </div>
              </div>

              {/* 1. Psychometric Standards */}
              <div className="print-avoid-break space-y-2">
                <h3 className="text-sm font-extrabold text-[#0F5C5C]">
                  أولًا: المعايير السيكومترية والقياسية المعتمدة
                </h3>
                <table className="w-full text-right text-[11px] border border-slate-300 border-collapse">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="p-2 border border-slate-300">المعيار</th>
                      <th className="p-2 border border-slate-300">المرجعية العالمية</th>
                      <th className="p-2 border border-slate-300">الحد المعتمد</th>
                      <th className="p-2 border border-slate-300">الدلالة التربوية</th>
                    </tr>
                  </thead>
                  <tbody>
                    {MASAR_PSYCHOMETRIC_STANDARDS.map((item) => (
                      <tr key={item.id}>
                        <td className="p-2 border border-slate-300 font-bold">{item.standardAr}</td>
                        <td className="p-2 border border-slate-300">{item.internationalRef}</td>
                        <td className="p-2 border border-slate-300 font-bold tabular-nums">
                          {item.benchmarkAr}
                        </td>
                        <td className="p-2 border border-slate-300">{item.pedagogicalMeaningAr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* 2. Stage-Specific Domain Weights */}
              <div className="print-avoid-break space-y-2">
                <h3 className="text-sm font-extrabold text-[#0F5C5C]">
                  ثانيًا: الأوزان النسبية للمجالات الأربعة ومواصفات النصوص حسب المرحلة العمرية
                </h3>
                <table className="w-full text-right text-[11px] border border-slate-300 border-collapse tabular-nums">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="p-2 border border-slate-300">المرحلة</th>
                      <th className="p-2 border border-slate-300">القراءة</th>
                      <th className="p-2 border border-slate-300">المفردات</th>
                      <th className="p-2 border border-slate-300">التراكيب</th>
                      <th className="p-2 border border-slate-300">الكتابة والإملاء</th>
                      <th className="p-2 border border-slate-300">طول النص والتركيز اللغوي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {STAGE_ORDER.map((sk) => {
                      const bp = MASAR_STAGE_BLUEPRINTS[sk];
                      return (
                        <tr key={sk}>
                          <td className="p-2 border border-slate-300 font-bold">
                            {bp.labelAr} ({sk})
                          </td>
                          <td className="p-2 border border-slate-300 font-bold">
                            {Math.round(bp.weights.reading * 100)}%
                          </td>
                          <td className="p-2 border border-slate-300">
                            {Math.round(bp.weights.vocabulary * 100)}%
                          </td>
                          <td className="p-2 border border-slate-300">
                            {Math.round(bp.weights.structures * 100)}%
                          </td>
                          <td className="p-2 border border-slate-300">
                            {Math.round(bp.weights.writing_comm * 100)}%
                          </td>
                          <td className="p-2 border border-slate-300">
                            {bp.wordCountTargetAr} — {bp.linguisticFocusAr}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* 3. Five Quintile Levels */}
              <div className="print-avoid-break space-y-2">
                <h3 className="text-sm font-extrabold text-[#0F5C5C]">
                  ثالثًا: مستويات الأداء الخمسة المعتمدة (Quintiles) والقرارات التربوية
                </h3>
                <table className="w-full text-right text-[11px] border border-slate-300 border-collapse">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="p-2 border border-slate-300">المستوى</th>
                      <th className="p-2 border border-slate-300">الرتبة المئينية</th>
                      <th className="p-2 border border-slate-300">التوصيف اللغوي</th>
                      <th className="p-2 border border-slate-300">القرار التربوي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {MASAR_QUINTILE_RUBRIC.map((row) => (
                      <tr key={row.bandKey}>
                        <td className="p-2 border border-slate-300 font-bold">
                          {row.rank}. {row.labelAr}
                        </td>
                        <td className="p-2 border border-slate-300 font-bold tabular-nums">
                          {row.percentileRangeAr}
                        </td>
                        <td className="p-2 border border-slate-300">{row.descriptorAr}</td>
                        <td className="p-2 border border-slate-300">{row.actionAr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* 4. Item Quality & Proctoring */}
              <div className="print-avoid-break grid grid-cols-2 gap-4 text-[11px]">
                <div className="border border-slate-300 rounded-lg p-3 space-y-1.5">
                  <div className="font-extrabold text-[#0F5C5C]">
                    رابعًا: ضوابط تحكيم السؤال العربي
                  </div>
                  {MASAR_ITEM_QUALITY_STANDARDS.map((r) => (
                    <div key={r.num}>
                      <span className="font-bold">
                        {r.num}. {r.titleAr}:{' '}
                      </span>
                      <span className="text-slate-700">{r.detailAr}</span>
                    </div>
                  ))}
                </div>
                <div className="border border-slate-300 rounded-lg p-3 space-y-2">
                  <div className="font-extrabold text-[#0F5C5C]">
                    خامسًا: مصفوفة النمو ومعايير النزاهة
                  </div>
                  {MASAR_QUADRANT_MATRIX.map((q) => (
                    <div key={q.key}>
                      <span className="font-bold">{q.titleAr}: </span>
                      <span className="text-slate-700">{q.schoolActionAr}</span>
                    </div>
                  ))}
                  <div className="pt-2 border-t border-slate-200 space-y-1">
                    {MASAR_PROCTORING_STANDARDS.map((p) => (
                      <div key={p.titleAr}>
                        <span className="font-bold">{p.titleAr}: </span>
                        <span className="text-slate-700">{p.detailAr}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
