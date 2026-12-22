import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../domain/preferences';
import { t } from '../i18n';

export default function PWAInstallButton({ lang = 'es' }: { lang?: Language }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap shrink-0 transition-colors"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{t(lang, 'installApp')}</span>
        <span className="sm:hidden">{t(lang, 'installShort')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t(lang, 'installShort')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label={t(lang, 'installApp')}>
            <div className="w-full max-w-sm rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'installApp')}</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar"
                  className="p-1.5 rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[var(--color-ink-muted)] leading-relaxed">
                1. Tocá el botón <strong>Compartir</strong> en la barra de Safari.<br />
                2. Elegí <strong>Agregar a inicio</strong> para usarla offline como app.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[40px] rounded-lg bg-[var(--color-accent)] text-white text-sm font-medium"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
