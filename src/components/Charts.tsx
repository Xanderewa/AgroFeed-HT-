import { useState } from 'react';
import { CATEGORY_COLORS, formatMoney } from '../data';
import type { Currency, FormulaRow, NutrientCheck } from '../domain/types';

export function CostBreakdownChart({
  rows,
  currency,
  exchangeRate,
}: {
  rows: FormulaRow[];
  currency: Currency;
  exchangeRate: number;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const top = [...rows]
    .filter((r) => (r.costPerKgBasisPYG ?? 0) > 0)
    .sort((a, b) => (b.costPerKgBasisPYG ?? 0) - (a.costPerKgBasisPYG ?? 0))
    .slice(0, 7);

  if (top.length === 0) {
    return <p className="text-sm text-[var(--color-ink-muted)] py-6">Sin costos para graficar.</p>;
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
                {r.isFixed ? ' (fijo)' : ''}
              </span>
              <span className="font-mono text-xs tabular-nums text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">
                {formatMoney(r.costPerKgBasisPYG, currency, exchangeRate)} · {r.costSharePct.toFixed(1)}%
              </span>
            </div>
            <div className="h-2 w-full bg-[var(--color-surface-muted)] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${Math.max((r.costSharePct / maxShare) * 100, 2)}%`,
                  backgroundColor: CATEGORY_COLORS[r.category] ?? '#1d4d3c',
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

export function NutrientBalanceChart({ nutrients }: { nutrients: NutrientCheck[] }) {
  const withTarget = nutrients.filter((n) => n.targetMin != null && n.targetMin > 0 && n.actual != null);
  if (withTarget.length === 0) {
    return <p className="text-sm text-[var(--color-ink-muted)] py-6">Sin objetivos nutricionales activos.</p>;
  }

  return (
    <div className="space-y-3" data-testid="nutrient-balance-chart">
      {withTarget.map((n) => {
        const ratio = n.actual! / n.targetMin!;
        const pctWidth = Math.min(Math.max(ratio * 72, 4), 100);
        const barColor =
          n.status === 'ok'
            ? '#1d4d3c'
            : n.status === 'warn'
            ? '#b08840'
            : '#b43c32';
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
              {/* Target reference tick at 72% representing 100% of requirement */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--color-ink)]/40"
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
