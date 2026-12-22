import { useMemo, useState } from 'react';
import { computeParetoFrontier } from '../core/solver/pareto';
import { formatMoneyIntl, type AppPreferences } from '../domain/preferences';
import type { FormulationConfig, Ingredient, ParetoPoint } from '../domain/types';
import { t } from '../i18n';

interface ParetoFrontierChartProps {
  config: FormulationConfig;
  catalog: Ingredient[];
  prefs: AppPreferences;
  onAdoptBudgetPoint: (budgetCapPYGPerKg: number) => void;
}

export default function ParetoFrontierChart({
  config,
  catalog,
  prefs,
  onAdoptBudgetPoint,
}: ParetoFrontierChartProps) {
  const lang = prefs.language;
  const cur = prefs.currency;
  const points = useMemo(() => computeParetoFrontier(config, catalog), [config, catalog]);
  const feasiblePts = useMemo(() => points.filter((p) => p.feasible), [points]);
  const defaultSelected = useMemo(
    () => feasiblePts.find((p) => p.isKnee) ?? feasiblePts[0] ?? null,
    [feasiblePts]
  );
  const [selected, setSelected] = useState<ParetoPoint | null>(null);
  const activePt = selected && feasiblePts.some((p) => p.factor === selected.factor) ? selected : defaultSelected;

  if (feasiblePts.length < 2) {
    return (
      <div className="p-6 rounded-2xl border border-[var(--color-hairline)] bg-[var(--color-surface)] text-sm text-[var(--color-ink-muted)]">
        {t(lang, 'paretoInsufficient')}
      </div>
    );
  }

  const width = 620;
  const height = 270;
  const padL = 62;
  const padR = 24;
  const padT = 20;
  const padB = 40;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const minCost = Math.min(...feasiblePts.map((p) => p.costPerKgBasisPYG));
  const maxCost = Math.max(...feasiblePts.map((p) => p.costPerKgBasisPYG));
  const costSpan = Math.max(maxCost - minCost, 10);

  const minQ = Math.min(...feasiblePts.map((p) => p.qualityIndexPct));
  const maxQ = Math.max(...feasiblePts.map((p) => p.qualityIndexPct));
  const qSpan = Math.max(maxQ - minQ, 2);

  const sx = (cost: number) => padL + ((cost - minCost) / costSpan) * plotW;
  const sy = (q: number) => padT + plotH - ((q - minQ) / qSpan) * plotH;

  const polyline = feasiblePts.map((p) => `${sx(p.costPerKgBasisPYG).toFixed(1)},${sy(p.qualityIndexPct).toFixed(1)}`).join(' ');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-ink)]">{t(lang, 'paretoTitle')}</h3>
          <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{t(lang, 'paretoDesc')}</p>
        </div>
        {activePt && (() => {
          const cap = Math.ceil(activePt.costPerKgBasisPYG);
          const isAdopted =
            config.solverStrategy?.mode === 'max_quality' &&
            config.solverStrategy?.budgetCapPYGPerKg === cap;
          return (
            <button
              type="button"
              onClick={() => onAdoptBudgetPoint(cap)}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                isAdopted
                  ? 'bg-[var(--color-accent-soft)] border border-[var(--color-accent)] text-[var(--color-accent)]'
                  : 'bg-[var(--color-accent)] text-white dark:text-[#04140e] hover:bg-[var(--color-accent-hover)]'
              }`}
            >
              {isAdopted ? '✓ ' : ''}
              {t(lang, 'paretoAdoptBtn')}
            </button>
          );
        })()}
      </div>

      <div className="rounded-2xl border border-[var(--color-hairline)] bg-[var(--color-surface)] p-3 sm:p-4">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible" role="img" aria-label={t(lang, 'paretoTitle')}>
          {[0, 0.25, 0.5, 0.75, 1].map((tStep) => {
            const y = padT + plotH * (1 - tStep);
            const qVal = minQ + qSpan * tStep;
            return (
              <g key={tStep}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="var(--color-hairline)" strokeWidth="1" />
                <text x={padL - 8} y={y + 3} textAnchor="end" className="fill-[var(--color-ink-muted)] text-[10px] font-mono tabular-nums">
                  {qVal.toFixed(1)}%
                </text>
              </g>
            );
          })}

          {[0, 0.5, 1].map((xStep) => {
            const cVal = minCost + costSpan * xStep;
            const x = padL + plotW * xStep;
            return (
              <text key={xStep} x={x} y={height - 12} textAnchor="middle" className="fill-[var(--color-ink-muted)] text-[10px] font-mono tabular-nums">
                {formatMoneyIntl(cVal, cur, prefs.fxRatesPYG, undefined, lang)}
              </text>
            );
          })}

          <polyline
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            points={polyline}
          />

          {feasiblePts.map((pt) => {
            const cx = sx(pt.costPerKgBasisPYG);
            const cy = sy(pt.qualityIndexPct);
            const isSel = activePt?.factor === pt.factor;
            const labelY = cy < padT + 18 ? cy + 16 : cy - 11;
            return (
              <g key={pt.factor} className="cursor-pointer" onClick={() => setSelected(pt)}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 7 : pt.isKnee ? 6 : 4.5}
                  fill={pt.isKnee ? 'var(--color-brass)' : 'var(--color-accent)'}
                  stroke="var(--color-surface)"
                  strokeWidth="2"
                />
                {pt.isKnee && (
                  <text x={cx} y={labelY} textAnchor="middle" className="fill-[var(--color-brass)] text-[10px] font-mono font-semibold">
                    ROI*
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {activePt && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs">
          <div>
            <span className="text-[var(--color-ink-muted)] block">{t(lang, 'paretoDemandFactor')}</span>
            <span className="font-mono tabular-nums font-semibold text-[var(--color-ink)]">
              {Math.round(activePt.factor * 100)}% {activePt.isKnee ? '· Optimal ROI' : ''}
            </span>
          </div>
          <div>
            <span className="text-[var(--color-ink-muted)] block">{t(lang, 'paretoQualityScore')}</span>
            <span className="font-mono tabular-nums font-semibold text-[var(--color-accent)]">
              {activePt.qualityIndexPct.toFixed(1)}%
            </span>
          </div>
          <div>
            <span className="text-[var(--color-ink-muted)] block">{t(lang, 'kpiCostKg')}</span>
            <span className="font-mono tabular-nums font-semibold text-[var(--color-ink)]">
              {formatMoneyIntl(activePt.costPerKgBasisPYG, cur, prefs.fxRatesPYG, undefined, lang)}
            </span>
          </div>
          <div>
            <span className="text-[var(--color-ink-muted)] block">{t(lang, 'paretoValueRatio')}</span>
            <span className="font-mono tabular-nums font-semibold text-[var(--color-ink)]">
              {activePt.valuePerCostRatio.toFixed(2)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
