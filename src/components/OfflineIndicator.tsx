import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { Language } from '../domain/preferences';
import { t } from '../i18n';

export default function OfflineIndicator({ lang = 'es' }: { lang?: Language }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[64px] md:bottom-4 left-4 z-40 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#b07a14] text-white text-xs font-medium shadow-md"
    >
      <WifiOff className="w-3.5 h-3.5" />
      {t(lang, 'offlineBanner')}
    </div>
  );
}
