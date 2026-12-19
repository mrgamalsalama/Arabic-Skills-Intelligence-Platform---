import { useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  Printer,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  apiClient,
  type MasteryCertificateClientDto,
  type UnitCertificateProgressClientDto,
} from '../../lib/apiClient.ts';

interface MasteryCertificatesPanelProps {
  organizationId?: number | null;
  certificates: MasteryCertificateClientDto[];
  unitCertificates: UnitCertificateProgressClientDto[];
  onRefreshOverview: () => void;
}

async function downloadCertificatePng(cert: MasteryCertificateClientDto) {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const width = 1600;
  const height = 1130;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Warm parchment-white background
  ctx.fillStyle = '#FDFBF7';
  ctx.fillRect(0, 0, width, height);

  // Outer Deep Teal Frame
  ctx.strokeStyle = '#0F5C5C';
  ctx.lineWidth = 14;
  ctx.strokeRect(42, 42, width - 84, height - 84);

  // Inner Gold Accent Frame
  ctx.strokeStyle = '#C89B3C';
  ctx.lineWidth = 4;
  ctx.strokeRect(66, 66, width - 132, height - 132);

  // Corner Geometric Squares
  const corners = [
    [66, 66],
    [width - 96, 66],
    [66, height - 96],
    [width - 96, height - 96],
  ];
  ctx.fillStyle = '#0F5C5C';
  for (const [x, y] of corners) {
    ctx.fillRect(x, y, 30, 30);
  }

  ctx.textAlign = 'center';
  ctx.direction = 'rtl';

  // Top Header
  ctx.fillStyle = '#0F5C5C';
  ctx.font = 'bold 34px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('منصة المهارات العربية · شهادة إتقان موثّقة', width / 2, 165);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 24px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(cert.organizationName, width / 2, 218);

  // Divider Line
  ctx.strokeStyle = '#C89B3C';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 220, 255);
  ctx.lineTo(width / 2 + 220, 255);
  ctx.stroke();

  // Main Certificate Title
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 62px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('شهادة إتقان مهاري', width / 2, 355);

  ctx.fillStyle = '#475569';
  ctx.font = '500 28px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('تشهد المنصة بأن الطالب / الطالبة', width / 2, 430);

  // Recipient Name
  ctx.fillStyle = '#0F5C5C';
  ctx.font = 'bold 58px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(cert.recipientName, width / 2, 520);

  // Achievement Statement
  ctx.fillStyle = '#334155';
  ctx.font = '500 30px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(
    `قد أتمّ بنجاح وإتقان متحقق جميع متطلبات ${cert.unitTitle}`,
    width / 2,
    605
  );

  ctx.fillStyle = '#15803D';
  ctx.font = 'bold 34px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(
    `بدرجة إتقان ${cert.masteryScore}% · اجتياز ${cert.verifiedSkillsCount} من ${cert.totalSkillsCount} مهارات مصغّرة`,
    width / 2,
    675
  );

  // Verification Box
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(width / 2 - 340, 755, 680, 125);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(width / 2 - 340, 755, 680, 125);

  ctx.fillStyle = '#475569';
  ctx.font = '600 22px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('رمز التحقق الرسمي القابل للفحص عبر المنصة', width / 2, 800);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 34px monospace';
  ctx.fillText(cert.certificateCode, width / 2, 852);

  // Footer Metadata
  const issuedDateStr = new Date(cert.issuedAt).toLocaleDateString('ar-SA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  ctx.fillStyle = '#64748B';
  ctx.font = '500 22px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`تاريخ الإصدار: ${issuedDateStr}`, width / 2, 970);

  ctx.fillStyle = '#0F5C5C';
  ctx.font = '600 22px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('معتمدة آليًا بناءً على اختبار تحقق مستقل بلا تلميحات', width / 2, 1020);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mastery-certificate-${cert.certificateCode}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 'image/png');
}

export function MasteryCertificatesPanel({
  organizationId,
  certificates,
  unitCertificates,
  onRefreshOverview,
}: MasteryCertificatesPanelProps) {
  const [previewCert, setPreviewCert] = useState<MasteryCertificateClientDto | null>(null);
  const [claimingUnitId, setClaimingUnitId] = useState<number | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  // Public/Parent/School Verification Lookup State
  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    checkedCode: string;
    found: boolean;
    certificate?: Omit<MasteryCertificateClientDto, 'id' | 'unitId'>;
  } | null>(null);

  const handleClaim = async (unitId: number) => {
    setClaimingUnitId(unitId);
    setClaimError(null);
    try {
      const { certificate } = await apiClient.claimUnitCertificate(unitId, organizationId);
      setPreviewCert(certificate);
      onRefreshOverview();
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'تعذّر إصدار الشهادة.');
    } finally {
      setClaimingUnitId(null);
    }
  };

  const handleVerifyLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyCode.trim()) return;
    setVerifying(true);
    try {
      const res = await apiClient.verifyCertificateByCode(verifyCode);
      setVerifyResult({
        checkedCode: verifyCode.trim().toUpperCase(),
        found: res.found,
        certificate: res.certificate,
      });
    } catch {
      setVerifyResult({
        checkedCode: verifyCode.trim().toUpperCase(),
        found: false,
      });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <p className="text-xs font-medium text-[#0F5C5C]">
            شهادات إتقان موثّقة برمز تحقق فريد · قابلة للطباعة والحفظ والتحقق الفوري
          </p>
          <h2 className="font-display text-xl font-bold text-slate-900">
            شهادات إتقان الوحدات اللغوية الموثّقة
          </h2>
          <p className="text-sm text-slate-600">
            عند إتقان وحدة كاملة واجتياز اختبار إتقانها المستقل (مثل وحدة الفاعل بعد ف-8)، تُصدر
            المنصة شهادة رسمية أنيقة برمز تحقق فريد يثبت الأثر التعليمي للمدرسة وولي الأمر.
          </p>
        </div>

        <div className="text-right shrink-0">
          <div className="text-xs text-slate-500">الشهادات المكتسبة</div>
          <div className="font-display text-2xl font-bold text-[#15803D] tabular-nums">
            {certificates.length}
          </div>
        </div>
      </section>

      {claimError && (
        <div role="alert" className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          {claimError}
        </div>
      )}

      {/* Unit Eligibility & Issued Certificates Grid */}
      <section className="grid md:grid-cols-2 gap-4">
        {unitCertificates.map((item) => {
          const pct =
            item.totalCount > 0 ? Math.round((item.verifiedCount / item.totalCount) * 100) : 0;

          return (
            <div
              key={item.unitId}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-[#0F5C5C]">
                    {item.unitCode}
                  </span>
                  {item.certificate ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                      <CheckCircle2 className="w-4 h-4" />
                      صادرة وموثّقة
                    </span>
                  ) : item.isEligible ? (
                    <span className="text-xs font-semibold text-[#0F5C5C]">
                      مؤهّل لإصدار الشهادة الآن
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 tabular-nums">
                      إنجاز {pct}% ({item.verifiedCount}/{item.totalCount})
                    </span>
                  )}
                </div>

                <h3 className="font-display text-lg font-bold text-slate-900">{item.unitTitle}</h3>

                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      item.certificate || item.isEligible ? 'bg-[#15803D]' : 'bg-[#0F5C5C]'
                    }`}
                    style={{ width: `${item.certificate ? 100 : pct}%` }}
                  />
                </div>

                {item.certificate ? (
                  <p className="text-xs text-slate-600 tabular-nums pt-1">
                    رمز التحقق:{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {item.certificate.certificateCode}
                    </span>{' '}
                    · درجة الإتقان: {item.certificate.masteryScore}%
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">
                    اجتز اختبار إتقان الوحدة النهائي (مثل ف-8) أو أتقن جميع مهاراتها المصغّرة لإصدار
                    الشهادة تلقائيًا.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                {item.certificate ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewCert(item.certificate)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
                    >
                      <Award className="w-3.5 h-3.5" />
                      <span>عرض وطباعة (PDF)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void downloadCertificatePng(item.certificate!)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>تحميل PNG</span>
                    </button>
                  </>
                ) : item.isEligible ? (
                  <button
                    type="button"
                    disabled={claimingUnitId === item.unitId}
                    onClick={() => void handleClaim(item.unitId)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <Award className="w-4 h-4" />
                    <span>
                      {claimingUnitId === item.unitId
                        ? 'جاري إصدار الشهادة...'
                        : 'إصدار الشهادة الموثّقة الآن'}
                    </span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">
                    أكمل مهارات الوحدة في تبويب «الوحدات والتدريب» لفتح الشهادة.
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Live Certificate Verification Tool (For Schools & Parents) */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#0F5C5C]" />
          <h3 className="font-display text-base font-bold text-slate-900">
            التحقق الفوري من صحة شهادة برمز التحقق
          </h3>
        </div>
        <p className="text-xs text-slate-600">
          أدخل رمز التحقق المطبوع على أي شهادة (بصيغة <span className="font-mono">ASIP-XXXX-XXXX</span>)
          للتأكد من صحتها وموثوقيتها مباشرة من سجل المنصة.
        </p>

        <form onSubmit={(e) => void handleVerifyLookup(e)} className="flex flex-wrap gap-3 max-w-xl">
          <input
            type="text"
            dir="ltr"
            value={verifyCode}
            onChange={(e) => setVerifyCode(e.target.value)}
            placeholder="ASIP-XXXX-XXXX"
            className="flex-1 min-w-[200px] px-4 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F5C5C]"
          />
          <button
            type="submit"
            disabled={verifying || !verifyCode.trim()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] disabled:opacity-60 rounded-lg cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>{verifying ? 'جاري الفحص...' : 'تحقق الآن'}</span>
          </button>
        </form>

        {verifyResult && (
          <div
            className={`p-4 rounded-xl border text-sm ${
              verifyResult.found && verifyResult.certificate?.isValid
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-rose-50 border-rose-200 text-rose-950'
            }`}
          >
            {verifyResult.found && verifyResult.certificate ? (
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                  <span>شهادة رسمية معتمدة وسارية المفعول</span>
                </div>
                <p>
                  الطالب: <strong>{verifyResult.certificate.recipientName}</strong> · المدرسة:{' '}
                  <strong>{verifyResult.certificate.organizationName}</strong>
                </p>
                <p className="text-xs tabular-nums">
                  الوحدة: {verifyResult.certificate.unitTitle} · درجة الإتقان:{' '}
                  {verifyResult.certificate.masteryScore}% · تاريخ الإصدار:{' '}
                  {new Date(verifyResult.certificate.issuedAt).toLocaleDateString('ar-SA')}
                </p>
              </div>
            ) : (
              <div className="flex items-center gap-2 font-semibold">
                <XCircle className="w-4 h-4 text-rose-700" />
                <span>لم يتم العثور على شهادة مطابقة للرمز {verifyResult.checkedCode}.</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Formal Printable Certificate Preview Modal */}
      {previewCert && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-3xl w-full p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between gap-3 no-print">
              <h3 className="font-display text-base font-bold text-slate-900">
                معاينة الشهادة الرسمية الموثّقة
              </h3>
              <button
                type="button"
                onClick={() => setPreviewCert(null)}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Formal Printable Sheet */}
            <div className="certificate-print-target bg-[#FDFBF7] border-4 border-[#0F5C5C] p-3 rounded-xl">
              <div className="border-2 border-[#C89B3C] p-6 sm:p-10 text-center space-y-5">
                <div className="space-y-1">
                  <p className="text-xs font-bold tracking-wide text-[#0F5C5C]">
                    منصة المهارات العربية · شهادة إتقان مهاري موثّقة
                  </p>
                  <p className="text-xs text-slate-500">{previewCert.organizationName}</p>
                </div>

                <div className="w-28 h-0.5 bg-[#C89B3C] mx-auto" />

                <h4 className="font-display text-3xl sm:text-4xl font-bold text-slate-900">
                  شهادة إتقان
                </h4>

                <p className="text-sm text-slate-600">تشهد المنصة بأن الطالب / الطالبة</p>

                <p className="font-display text-2xl sm:text-3xl font-bold text-[#0F5C5C]">
                  {previewCert.recipientName}
                </p>

                <p className="text-sm sm:text-base text-slate-700 leading-relaxed max-w-xl mx-auto">
                  قد أتمّ بنجاح وإتقان متحقق جميع متطلبات{' '}
                  <strong className="text-slate-900">{previewCert.unitTitle}</strong> بدرجة إتقان{' '}
                  <strong className="text-[#15803D] tabular-nums">
                    {previewCert.masteryScore}%
                  </strong>{' '}
                  واجتاز{' '}
                  <strong className="tabular-nums">
                    {previewCert.verifiedSkillsCount} من {previewCert.totalSkillsCount}
                  </strong>{' '}
                  مهارات مصغّرة باختبار تحقق مستقل بلا تلميحات.
                </p>

                <div className="inline-block px-6 py-3 rounded-xl bg-slate-100 border border-slate-200 space-y-1">
                  <div className="text-[11px] text-slate-500">رمز التحقق الفريد</div>
                  <div className="font-mono text-base font-bold text-slate-900 tracking-wider">
                    {previewCert.certificateCode}
                  </div>
                </div>

                <div className="pt-2 text-xs text-slate-500 tabular-nums">
                  تاريخ الإصدار:{' '}
                  {new Date(previewCert.issuedAt).toLocaleDateString('ar-SA', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 no-print">
              <button
                type="button"
                onClick={() => void downloadCertificatePng(previewCert)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>تحميل كصورة (PNG)</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5C5C] hover:bg-[#0B4747] rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>طباعة / حفظ PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
