import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.ts';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:right-auto sm:left-4 sm:max-w-md z-50 bg-slate-900 text-white border border-slate-700 rounded-xl px-4 py-3 shadow-lg flex items-center gap-3 text-xs"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <div className="space-y-0.5">
        <div className="font-semibold">أنت غير متصل بالإنترنت حاليًا</div>
        <div className="text-slate-300">
          تبقى الصفحات المحمّلة متاحة للعرض، وسيُستأنف الحفظ السحابي فور عودة الاتصال.
        </div>
      </div>
    </div>
  );
}
