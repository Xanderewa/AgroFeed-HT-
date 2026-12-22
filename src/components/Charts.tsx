import { useState } from 'react';
import { CATEGORY_COLORS } from '../data';
import { formatMoneyIntl, type Language } from '../domain/preferences';
import type { Currency, FormulaRow, NutrientCheck } from '../domain/types';

export function CostBreakdownChart({
  rows,
  currency,
  fxRatesPYG,
  lang = 'es',
}: {
  rows: FormulaRow[];
  currency: Currency;
  fxRatesPYG?: Partial<Record<Currency, number>>;
  lang?: Language;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const top = [...rows]
    .filter((r) => (r.costPerKgBasisPYG ?? 0) > 0)
    .sort((a, b) => (b.costPerKgBasisPYG ?? 0) - (a.costPerKgBasisPYG ?? 0))
    .slice(0, 7);

  if (top.length === 0) {
    return (
      <p className="text-sm text-[var(--color-ink-muted)] py-6">
        {lang === 'en' ? 'No costs to chart.' : 'Sin costos para graficar.'}
      </p>
    );
  }

  const maxShare = Math.max(...top.map((r) => r.costSharePct), 1);

  return (
    <div className="space-y-3" data-testid="cost-breakdown-chart">
      {top.map((r) => {
        const isHot = hovered === r.id;
        return (
          <div
            key={r.id}
            onMouseEnter={() => setHovered(r.id)}
            onMouseLeave={() => setHovered(null)}
            className="space-y-1 transition-opacity"
          >
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-medium text-[var(--color-ink)]">
                {r.name}
                {r.isFixed ? (lang === 'en' ? ' (fixed)' : ' (fijo)') : ''}
              </span>
              <span className="font-mono text-xs tabular-nums text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">
                {formatMoneyIntl(r.costPerKgBasisPYG, currency, fxRatesPYG, undefined, lang)} · {r.costSharePct.toFixed(1)}%
              </span>
            </div>
            <div className="h-2 w-full bg-[var(--color-surface-muted)] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${Math.max((r.costSharePct / maxShare) * 100, 2)}%`,
                  backgroundColor: CATEGORY_COLORS[r.category] ?? 'var(--color-accent)',
                  opacity: hovered && !isHot ? 0.55 : 1,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function NutrientBalanceChart({
  nutrients,
  lang = 'es',
}: {
  nutrients: NutrientCheck[];
  lang?: Language;
}) {
  const withTarget = nutrients.filter((n) => n.targetMin != null && n.targetMin > 0 && n.actual != null);
  if (withTarget.length === 0) {
    return (
      <p className="text-sm text-[var(--color-ink-muted)] py-6">
        {lang === 'en' ? 'No active nutritional targets.' : 'Sin objetivos nutricionales activos.'}
      </p>
    );
  }

  return (
    <div className="space-y-3" data-testid="nutrient-balance-chart">
      {withTarget.map((n) => {
        const ratio = n.actual! / n.targetMin!;
        const pctWidth = Math.min(Math.max(ratio * 72, 4), 100);
        const barColor =
          n.status === 'ok'
            ? 'var(--color-accent)'
            : n.status === 'warn'
            ? 'var(--color-warn)'
            : 'var(--color-danger)';
        return (
          <div key={n.id} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--color-ink)] truncate">
                {n.label}
              </span>
              <span className="font-mono tabular-nums text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">
                {n.actual} / {n.targetMin} {n.unit}
              </span>
            </div>
            <div className="relative h-2 w-full bg-[var(--color-surface-muted)] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{ width: `${pctWidth}%`, backgroundColor: barColor }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--color-ink)]/50"
                style={{ left: '72%' }}
                aria-hidden="true"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
