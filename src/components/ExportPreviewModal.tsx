import { useState } from 'react';
import { Check, Copy, Share2, X } from 'lucide-react';
import type { Language } from '../domain/preferences';
import { t } from '../i18n';
import type { ExportOutcome } from '../io/native-export';
import { shareTextOrFile } from '../io/native-export';

interface ExportPreviewModalProps {
  outcome: ExportOutcome | null;
  lang: Language;
  onClose: () => void;
}

export default function ExportPreviewModal({ outcome, lang, onClose }: ExportPreviewModalProps) {
  const [copied, setCopied] = useState(false);

  if (!outcome) return null;

  const canCopy = Boolean(outcome.textContent);

  const handleCopy = async () => {
    if (!outcome.textContent) return;
    try {
      await navigator.clipboard.writeText(outcome.textContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    if (!outcome.textContent) return;
    await shareTextOrFile({ title: outcome.filename, text: outcome.textContent });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'exportPreviewTitle')}
    >
      <div className="w-full sm:max-w-xl max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--color-hairline)]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--color-ink)] truncate">
              {outcome.filename}
            </h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">
              {outcome.mode === 'shared'
                ? lang === 'en' ? 'Shared via native system sheet' : 'Compartido desde el menú nativo'
                : outcome.mode === 'downloaded'
                ? lang === 'en' ? 'Download triggered successfully' : 'Descarga iniciada correctamente'
                : t(lang, 'exportPreviewFallback')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'btnClose')}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {outcome.textContent && (
          <div className="flex-1 overflow-auto p-4 bg-[var(--color-canvas)]">
            <pre className="text-[11px] font-mono text-[var(--color-ink)] whitespace-pre-wrap break-all leading-relaxed">
              {outcome.textContent.slice(0, 12000)}
            </pre>
          </div>
        )}

        {!outcome.textContent && outcome.message && (
          <div className="p-5 text-sm text-[var(--color-ink-muted)]">{outcome.message}</div>
        )}

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--color-hairline)] pb-safe">
          {canCopy && (
            <>
              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface-muted)] text-xs font-medium text-[var(--color-ink)] hover:opacity-90"
              >
                <Share2 className="w-3.5 h-3.5" />
                {t(lang, 'btnShareNative')}
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg bg-[var(--color-accent)] text-xs font-medium text-white hover:bg-[var(--color-accent-hover)]"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? t(lang, 'btnCopied') : t(lang, 'btnCopy')}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-lg border border-[var(--color-hairline)] text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
          >
            {t(lang, 'btnClose')}
          </button>
        </div>
      </div>
    </div>
  );
}
