import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export default function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[64px] md:bottom-4 left-4 z-40 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#9c7328] text-white text-xs font-medium shadow-md"
    >
      <WifiOff className="w-3.5 h-3.5" />
      Sin conexión — Modo offline activo
    </div>
  );
}
