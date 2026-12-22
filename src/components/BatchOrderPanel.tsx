import { useMemo, useState } from 'react';
import { Check, Download, FileText, RotateCcw, Share2 } from 'lucide-react';
import {
  formatMoneyIntl,
  formatWeightFromKg,
  tonUnitLabel,
  type AppPreferences,
} from '../domain/preferences';
import { t } from '../i18n';
import { buildBatchOrder } from '../core/batch-order';
import { evaluateStockCoverage } from '../core/lot-adjust';
import {
  exportBatchOrderCSVAsync,
  exportBatchOrderPDFAsync,
  shareBatchOrder,
} from '../io/exporters';
import type { ExportOutcome } from '../io/native-export';
import type { FormulationResult } from '../domain/types';

interface BatchOrderPanelProps {
  result: FormulationResult;
  title: string;
  prefs: AppPreferences;
  stockTons?: Record<string, number>;
  onExportOutcome?: (outcome: ExportOutcome) => void;
  onNotify?: (msg: string) => void;
}

const PRESET_BATCHES = [500, 1000, 1500, 2000, 2500];
const TOLERANCES = [0.5, 1.0, 2.0];

export default function BatchOrderPanel({
  result,
  title,
  prefs,
  stockTons = {},
  onExportOutcome,
  onNotify,
}: BatchOrderPanelProps) {
  const [batchSizeKg, setBatchSizeKg] = useState(1000);
  const [tolerancePct, setTolerancePct] = useState(1.0);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [lotNumber, setLotNumber] = useState('');
  const [operator, setOperator] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState<'csv' | 'pdf' | 'share' | null>(null);

  const lang = prefs.language;
  const currency = prefs.currency;
  const exchangeRate = prefs.fxRatesPYG.USD;

  const order = useMemo(
    () => buildBatchOrder(result.rows, batchSizeKg, tolerancePct),
    [result.rows, batchSizeKg, tolerancePct]
  );

  const stockCoverage = useMemo(
    () => evaluateStockCoverage(result.rows, stockTons, batchSizeKg),
    [result.rows, stockTons, batchSizeKg]
  );

  const exportMeta = useMemo(
    () => ({
      lotNumber: lotNumber.trim() || undefined,
      operator: operator.trim() || undefined,
      notes: notes.trim() || undefined,
    }),
    [lotNumber, operator, notes]
  );

  const doneCount = order.steps.filter((s) => checkedIds[s.id]).length;

  const toggleStep = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (!result.feasible) {
    return (
      <p className="text-sm text-[var(--color-ink-muted)] py-6">
        {t(lang, 'feasibleRequiredBatch')}
      </p>
    );
  }

  return (
    <div className="space-y-5 pt-2">
      {/* Batch controls */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--color-hairline)]">
        <div className="space-y-2">
          <span className="text-xs text-[var(--color-ink-muted)] block">
            {t(lang, 'batchSizeLabel')}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_BATCHES.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setBatchSizeKg(sz)}
                className={`min-h-[34px] px-2.5 text-xs font-mono tabular-nums rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  batchSizeKg === sz
                    ? 'bg-[var(--color-ink)] text-[var(--color-canvas)] border-[var(--color-ink)]'
                    : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-hairline)] hover:bg-[var(--color-surface-muted)]'
                }`}
              >
                {formatWeightFromKg(sz, prefs.unitSystem, 0)}
              </button>
            ))}
            <input
              type="number"
              min={50}
              step={50}
              aria-label={t(lang, 'batchSizeLabel')}
              value={batchSizeKg}
              onChange={(e) => setBatchSizeKg(Math.max(50, Number(e.target.value) || 50))}
              className="w-24 h-[34px] px-2 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink)] text-right font-mono text-xs tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <span className="text-xs text-[var(--color-ink-muted)] block mb-1">
              {t(lang, 'scaleTolerance')}
            </span>
            <div className="flex gap-1">
              {TOLERANCES.map((tol) => (
                <button
                  key={tol}
                  type="button"
                  onClick={() => setTolerancePct(tol)}
                  className={`min-h-[34px] px-2.5 text-xs font-mono rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                    tolerancePct === tol
                      ? 'bg-[var(--color-accent)] text-white dark:text-[#04140e] border-[var(--color-accent)] font-semibold'
                      : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] border-[var(--color-hairline)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  ±{tol}%
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy('csv');
              try {
                const outcome = await exportBatchOrderCSVAsync(order, currency, exchangeRate, exportMeta, prefs);
                onExportOutcome?.(outcome);
                onNotify?.(t(lang, 'exportCsvOk'));
              } finally {
                setBusy(null);
              }
            }}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy('pdf');
              try {
                const outcome = await exportBatchOrderPDFAsync(order, title, currency, exchangeRate, exportMeta, prefs);
                onExportOutcome?.(outcome);
                onNotify?.(t(lang, 'exportPdfOk'));
              } finally {
                setBusy(null);
              }
            }}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy('share');
              try {
                const mode = await shareBatchOrder(order, title, currency, exchangeRate, exportMeta, prefs);
                onNotify?.(mode === 'shared' ? t(lang, 'btnShareNative') : t(lang, 'btnCopied'));
              } finally {
                setBusy(null);
              }
            }}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[var(--color-accent)] text-xs font-semibold text-white dark:text-[#04140e] hover:bg-[var(--color-accent-hover)] whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Share2 className="w-3.5 h-3.5" />
            {t(lang, 'shareBtn')}
          </button>
        </div>
      </div>

      {/* Lot metadata for traceable plant printout */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <input
          type="text"
          value={lotNumber}
          onChange={(e) => setLotNumber(e.target.value)}
          placeholder={t(lang, 'lotPlaceholder')}
          aria-label={t(lang, 'lotPlaceholder')}
          className="h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/70"
        />
        <input
          type="text"
          value={operator}
          onChange={(e) => setOperator(e.target.value)}
          placeholder={t(lang, 'operatorPlaceholder')}
          aria-label={t(lang, 'operatorPlaceholder')}
          className="h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/70"
        />
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t(lang, 'notesPlaceholder')}
          aria-label={t(lang, 'notesPlaceholder')}
          className="h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)] placeholder:text-[var(--color-ink-muted)]/70"
        />
      </div>

      {stockCoverage.hasStockData && stockCoverage.limitingIngredient && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs ${
            (stockCoverage.maxBatches ?? 0) < 3
              ? 'bg-[var(--color-danger)]/10 border-[var(--color-danger)]/35 text-[var(--color-danger)]'
              : 'bg-[var(--color-surface-muted)] border-[var(--color-hairline)] text-[var(--color-ink)]'
          }`}
        >
          <strong>{t(lang, 'stockAvailable')}:</strong>{' '}
          <span className="font-mono tabular-nums font-semibold">{stockCoverage.maxBatches}</span>{' '}
          {t(lang, 'batchesLabel')} (
          <span className="font-mono tabular-nums">
            {prefs.unitSystem === 'imperial'
              ? ((stockCoverage.maxTotalTons ?? 0) * 1.10231).toFixed(1)
              : stockCoverage.maxTotalTons ?? 0}{' '}
            {tonUnitLabel(prefs.unitSystem)}
          </span>
          ) · {t(lang, 'limitingLabel')}: <strong>{stockCoverage.limitingIngredient.name}</strong> (
          {stockCoverage.limitingIngredient.stockTons} t).
        </div>
      )}

      {/* Summary readout */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-5">
          <span>
            <span className="text-[var(--color-ink-muted)]">{t(lang, 'batchCost')}: </span>
            <strong className="font-mono tabular-nums text-[var(--color-ink)]">
              {formatMoneyIntl(order.totalCostPYG, currency, prefs.fxRatesPYG, prefs.currency === 'PYG' ? 0 : 2, lang)}
            </strong>
          </span>
          <span>
            <span className="text-[var(--color-ink-muted)]">{t(lang, 'loadProgress')}: </span>
            <strong className="font-mono tabular-nums text-[var(--color-accent)]">
              {doneCount}/{order.steps.length}
            </strong>
          </span>
        </div>
        {doneCount > 0 && (
          <button
            type="button"
            onClick={() => setCheckedIds({})}
            className="inline-flex items-center gap-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
          >
            <RotateCcw className="w-3.5 h-3.5" /> {t(lang, 'resetChecklist')}
          </button>
        )}
      </div>

      {/* Operator checklist */}
      <div className="divide-y divide-[var(--color-hairline)] border-t border-b border-[var(--color-hairline)]">
        {order.steps.map((step) => {
          const checked = Boolean(checkedIds[step.id]);
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => toggleStep(step.id)}
              className={`w-full py-3 px-2 flex items-center justify-between gap-3 text-left transition-colors ${
                checked ? 'bg-[var(--color-surface-muted)]/70 opacity-75' : 'hover:bg-[var(--color-surface-muted)]/40'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`mt-0.5 w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                    checked
                      ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white dark:text-[#04140e]'
                      : 'border-[var(--color-hairline)] bg-[var(--color-surface)] text-transparent'
                  }`}
                  aria-hidden="true"
                >
                  <Check className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <div className={`text-sm font-medium ${checked ? 'line-through text-[var(--color-ink-muted)]' : 'text-[var(--color-ink)]'} truncate`}>
                    {step.order}. {step.name}
                  </div>
                  <div className="text-[11px] text-[var(--color-ink-muted)] mt-0.5 font-mono tabular-nums">
                    <span className="font-sans">{step.stageLabel}</span> · {t(lang, 'windowLabel')}{' '}
                    {formatWeightFromKg(step.minKg, prefs.unitSystem, 1)}–{formatWeightFromKg(step.maxKg, prefs.unitSystem, 1)}
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="text-sm font-mono tabular-nums font-semibold text-[var(--color-ink)]">
                  {formatWeightFromKg(step.targetKg, prefs.unitSystem, 2)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[var(--color-ink-muted)]">
                  {t(lang, 'cumLabel')} {formatWeightFromKg(step.cumulativeKg, prefs.unitSystem, 1)}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Mixing notes */}
      <ul className="space-y-1 text-xs text-[var(--color-ink-muted)] pl-4 list-disc">
        {order.mixingNotes.map((n, idx) => (
          <li key={idx}>{n}</li>
        ))}
      </ul>
    </div>
  );
}
