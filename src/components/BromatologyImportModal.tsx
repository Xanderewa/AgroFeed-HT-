import { useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  buildBromatologyTemplateCSV,
  parseBromatologyTable,
  type ParsedBromatologyRow,
} from '../core/bromatology-import';
import { formatMoneyIntl, type AppPreferences } from '../domain/preferences';
import type { Ingredient } from '../domain/types';
import { t } from '../i18n';
import { saveTextExport } from '../io/native-export';

interface BromatologyImportModalProps {
  catalog: Ingredient[];
  prefs: AppPreferences;
  onApplyBatch: (rows: ParsedBromatologyRow[]) => void;
  onClose: () => void;
}

export default function BromatologyImportModal({
  catalog,
  prefs,
  onApplyBatch,
  onClose,
}: BromatologyImportModalProps) {
  const lang = prefs.language;
  const [rawText, setRawText] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const summary = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseBromatologyTable(rawText, catalog);
  }, [rawText, catalog]);

  const handleUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setRawText(reader.result);
    };
    reader.readAsText(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'labImportTitle')}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--color-hairline)] flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-[var(--color-accent)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[var(--color-ink)]">
                {t(lang, 'labImportTitle')}
              </h2>
              <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">
                {t(lang, 'labImportDesc')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'btnClose')}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRawText(buildBromatologyTemplateCSV(lang))}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--color-accent)]" />
              {t(lang, 'labLoadExample')}
            </button>
            <button
              type="button"
              onClick={() =>
                void saveTextExport(
                  `AgroFeed_Lab_Template_${lang}.csv`,
                  buildBromatologyTemplateCSV(lang),
                  'text/csv;charset=utf-8'
                )
              }
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {t(lang, 'labDownloadTemplate')}
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {t(lang, 'labUploadFile')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
              className="hidden"
              onChange={(e) => {
                handleUpload(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
          </div>

          <label className="block">
            <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1.5">
              {t(lang, 'labPasteLabel')}
            </span>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="nombre,ms,pb,ee,fdn,em_aves,ca,p_total,p_disp,lys,met,precio_pyg,stock_t"
              className="w-full p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)] font-mono text-xs text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25"
            />
          </label>

          {summary && summary.errors.length > 0 && (
            <div className="p-3 rounded-xl bg-[var(--color-danger-soft)] border border-[var(--color-danger)]/35 text-xs text-[var(--color-danger)] space-y-1">
              {summary.errors.map((err, i) => (
                <div key={i}>{err}</div>
              ))}
            </div>
          )}

          {summary && summary.rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--color-ink-muted)]">
                <span className="font-medium text-[var(--color-ink)]">
                  {t(lang, 'labPreviewTitle')} ({summary.rows.length})
                </span>
                <span className="font-mono">
                  {summary.detectedColumns.slice(0, 8).join(', ')}
                  {summary.detectedColumns.length > 8 ? ` +${summary.detectedColumns.length - 8}` : ''}
                </span>
              </div>
              <div className="overflow-x-auto border border-[var(--color-hairline)] rounded-xl">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[var(--color-canvas)] text-left text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                      <th className="py-2 px-3 font-medium">{t(lang, 'colIngredient')}</th>
                      <th className="py-2 px-2 font-medium">{t(lang, 'kpiStatus')}</th>
                      <th className="py-2 px-2 font-medium text-right">MS%</th>
                      <th className="py-2 px-2 font-medium text-right">PB%</th>
                      <th className="py-2 px-2 font-medium text-right">Ca/P%</th>
                      <th className="py-2 px-3 font-medium text-right">{t(lang, 'colPrice')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-hairline)]">
                    {summary.rows.map((r) => (
                      <tr key={`${r.lineNumber}-${r.ingredient.id}`}>
                        <td className="py-2 px-3">
                          <div className="font-medium text-[var(--color-ink)]">{r.ingredient.name}</div>
                          {r.warnings.length > 0 && (
                            <div className="text-[11px] text-[var(--color-warn)]">{r.warnings.join(' · ')}</div>
                          )}
                        </td>
                        <td className="py-2 px-2 font-mono">
                          <span
                            className={
                              r.status === 'create'
                                ? 'text-[var(--color-accent)]'
                                : 'text-[var(--color-brass)]'
                            }
                          >
                            {r.status === 'create' ? t(lang, 'labStatusNew') : t(lang, 'labStatusUpdate')}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {r.ingredient.composition.ms ?? '—'}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {r.ingredient.composition.pb ?? '—'}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {r.ingredient.minerals.ca_total ?? '—'}/{r.ingredient.minerals.p_total ?? '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {r.pricePYG != null
                            ? formatMoneyIntl(r.pricePYG, prefs.currency, prefs.fxRatesPYG, undefined, lang)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--color-hairline)] bg-[var(--color-canvas)] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
          >
            {t(lang, 'btnClose')}
          </button>
          <button
            type="button"
            disabled={!summary || summary.rows.length === 0}
            onClick={() => {
              if (!summary || summary.rows.length === 0) return;
              onApplyBatch(summary.rows);
              onClose();
            }}
            className="min-h-[38px] px-4 rounded-lg bg-[var(--color-accent)] text-white dark:text-[#04140e] text-xs font-semibold hover:bg-[var(--color-accent-hover)] disabled:opacity-45 whitespace-nowrap"
          >
            {t(lang, 'labApplyBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
