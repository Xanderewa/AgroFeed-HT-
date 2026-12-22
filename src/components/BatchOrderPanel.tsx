import { useMemo, useState } from 'react';
import { Check, Download, FileText, RotateCcw, Share2 } from 'lucide-react';
import { formatMoney } from '../data';
import { buildBatchOrder } from '../core/batch-order';
import { evaluateStockCoverage } from '../core/lot-adjust';
import { buildBatchOrderCSV, downloadTextFile, exportBatchOrderPDF, shareBatchOrder } from '../io/exporters';
import type { Currency, FormulationResult } from '../domain/types';

interface BatchOrderPanelProps {
  result: FormulationResult;
  title: string;
  currency: Currency;
  exchangeRate: number;
  stockTons?: Record<string, number>;
  onNotify?: (msg: string) => void;
}

const PRESET_BATCHES = [500, 1000, 1500, 2000, 2500];
const TOLERANCES = [0.5, 1.0, 2.0];

export default function BatchOrderPanel({
  result,
  title,
  currency,
  exchangeRate,
  stockTons = {},
  onNotify,
}: BatchOrderPanelProps) {
  const [batchSizeKg, setBatchSizeKg] = useState(1000);
  const [tolerancePct, setTolerancePct] = useState(1.0);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [lotNumber, setLotNumber] = useState('');
  const [operator, setOperator] = useState('');
  const [notes, setNotes] = useState('');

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
        Formulá una ración factible para generar la orden de mezcla.
      </p>
    );
  }

  return (
    <div className="space-y-5 pt-2">
      {/* Batch controls */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--color-hairline)]">
        <div className="space-y-2">
          <span className="text-xs text-[var(--color-ink-muted)] block">Tamaño de batida (kg en Materia Natural)</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_BATCHES.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setBatchSizeKg(sz)}
                className={`min-h-[34px] px-2.5 text-xs font-mono tabular-nums rounded-lg border transition-colors ${
                  batchSizeKg === sz
                    ? 'bg-[var(--color-ink)] text-white border-[var(--color-ink)]'
                    : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-hairline)] hover:bg-[var(--color-surface-muted)]'
                }`}
              >
                {sz} kg
              </button>
            ))}
            <input
              type="number"
              min={50}
              step={50}
              aria-label="Tamaño personalizado de batida en kg"
              value={batchSizeKg}
              onChange={(e) => setBatchSizeKg(Math.max(50, Number(e.target.value) || 50))}
              className="w-20 h-[34px] px-2 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-right font-mono text-xs tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <span className="text-xs text-[var(--color-ink-muted)] block mb-1">Tolerancia balanza</span>
            <div className="flex gap-1">
              {TOLERANCES.map((tol) => (
                <button
                  key={tol}
                  type="button"
                  onClick={() => setTolerancePct(tol)}
                  className={`min-h-[34px] px-2.5 text-xs font-mono rounded-lg border ${
                    tolerancePct === tol
                      ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)]'
                      : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] border-[var(--color-hairline)]'
                  }`}
                >
                  ±{tol}%
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              downloadTextFile(
                `AgroFeed_Batida_${batchSizeKg}kg.csv`,
                buildBatchOrderCSV(order, currency, exchangeRate, exportMeta),
                'text/csv;charset=utf-8'
              );
              onNotify?.('CSV de batida descargado');
            }}
            className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => {
              exportBatchOrderPDF(order, title, currency, exchangeRate, exportMeta);
              onNotify?.('PDF de batida generado');
            }}
            className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={async () => {
              const mode = await shareBatchOrder(order, title, currency, exchangeRate, exportMeta);
              onNotify?.(mode === 'shared' ? 'Orden compartida' : 'Resumen copiado para WhatsApp');
            }}
            className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-lg bg-[var(--color-accent)] text-xs font-medium text-white hover:bg-[var(--color-accent-hover)]"
          >
            <Share2 className="w-3.5 h-3.5" />
            Compartir
          </button>
        </div>
      </div>

      {/* Lot metadata for traceable plant printout */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <input
          type="text"
          value={lotNumber}
          onChange={(e) => setLotNumber(e.target.value)}
          placeholder="N° de lote (opcional)"
          aria-label="Número de lote"
          className="h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)]"
        />
        <input
          type="text"
          value={operator}
          onChange={(e) => setOperator(e.target.value)}
          placeholder="Planta / operario"
          aria-label="Planta u operario"
          className="h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)]"
        />
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Observaciones (humedad, silo...)"
          aria-label="Observaciones de planta"
          className="h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)]"
        />
      </div>

      {stockCoverage.hasStockData && stockCoverage.limitingIngredient && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs ${
            (stockCoverage.maxBatches ?? 0) < 3
              ? 'bg-[#b43c32]/10 border-[#b43c32]/30 text-[#7d251e]'
              : 'bg-[var(--color-surface-muted)] border-[var(--color-hairline)] text-[var(--color-ink)]'
          }`}
        >
          <strong>Stock disponible:</strong> alcanza para{' '}
          <span className="font-mono tabular-nums font-semibold">{stockCoverage.maxBatches}</span> batidas (
          <span className="font-mono tabular-nums">{stockCoverage.maxTotalTons} t</span>) · limitante:{' '}
          <strong>{stockCoverage.limitingIngredient.name}</strong> ({stockCoverage.limitingIngredient.stockTons} t).
        </div>
      )}

      {/* Summary readout */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-5">
          <span>
            <span className="text-[var(--color-ink-muted)]">Costo batida: </span>
            <strong className="font-mono tabular-nums text-[var(--color-ink)]">
              {formatMoney(order.totalCostPYG, currency, exchangeRate, 0)}
            </strong>
          </span>
          <span>
            <span className="text-[var(--color-ink-muted)]">Progreso carga: </span>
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
            <RotateCcw className="w-3.5 h-3.5" /> Reiniciar checklist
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
                      ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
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
                  <div className="text-[11px] text-[var(--color-ink-muted)] mt-0.5">
                    {step.stageLabel} · Ventana {step.minKg.toFixed(1)}–{step.maxKg.toFixed(1)} kg
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="text-sm font-mono tabular-nums font-semibold text-[var(--color-ink)]">
                  {step.targetKg.toFixed(2)} kg
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[var(--color-ink-muted)]">
                  acum. {step.cumulativeKg.toFixed(1)} kg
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
