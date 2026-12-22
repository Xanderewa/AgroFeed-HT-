import { useMemo, useState } from 'react';
import { TrendingDown } from 'lucide-react';
import { CATEGORY_COLORS, formatMoney } from '../data';
import { computeShadowPrices, runPriceSensitivity } from '../core/sensitivity';
import type { Currency, FormulationConfig, FormulationResult, Ingredient } from '../domain/types';

interface SensitivityPanelProps {
  config: FormulationConfig;
  result: FormulationResult;
  catalog: Ingredient[];
  currency: Currency;
  exchangeRate: number;
}

export default function SensitivityPanel({
  config,
  result,
  catalog,
  currency,
  exchangeRate,
}: SensitivityPanelProps) {
  const activeChoices = useMemo(
    () =>
      config.activeIngredientIds
        .map((id) => catalog.find((x) => x.id === id))
        .filter((x): x is Ingredient => Boolean(x)),
    [config.activeIngredientIds, catalog]
  );

  const defaultSelected = result.rows.find((r) => !r.isFixed)?.id ?? activeChoices[0]?.id ?? '';
  const [selectedId, setSelectedId] = useState<string>(defaultSelected);

  const effectiveId = activeChoices.some((x) => x.id === selectedId) ? selectedId : defaultSelected;

  const shadowItems = useMemo(
    () => computeShadowPrices(config, result, catalog),
    [config, result, catalog]
  );

  const sweep = useMemo(
    () => (effectiveId ? runPriceSensitivity(effectiveId, config, catalog) : null),
    [effectiveId, config, catalog]
  );

  // SVG chart bounds for cost/ton curve
  const chart = useMemo(() => {
    if (!sweep) return null;
    const valid = sweep.points.filter((p) => p.feasible && p.costPerTonBasisPYG > 0);
    if (valid.length === 0) return null;
    const minCost = Math.min(...valid.map((p) => p.costPerTonBasisPYG));
    const maxCost = Math.max(...valid.map((p) => p.costPerTonBasisPYG));
    const span = Math.max(maxCost - minCost, 10000);
    const maxInc = Math.max(...sweep.points.map((p) => p.inclusionPct), 10);

    const w = 520;
    const h = 190;
    const padL = 10;
    const padR = 10;
    const padT = 16;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const coords = sweep.points.map((p, idx) => {
      const x = padL + (idx / Math.max(sweep.points.length - 1, 1)) * plotW;
      const yCost = p.feasible
        ? padT + plotH - ((p.costPerTonBasisPYG - minCost) / span) * plotH
        : padT + plotH;
      const barH = (p.inclusionPct / maxInc) * plotH * 0.85;
      return { ...p, x, yCost, barH };
    });

    const linePath = coords
      .filter((c) => c.feasible)
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yCost.toFixed(1)}`)
      .join(' ');

    return { w, h, padT, plotH, coords, linePath, minCost, maxCost, maxInc };
  }, [sweep]);

  if (!result.feasible) {
    return (
      <p className="text-sm text-[var(--color-ink-muted)] py-6">
        Formulá una ración factible para calcular precios sombra y curvas de sensibilidad.
      </p>
    );
  }

  return (
    <div className="space-y-8 pt-2">
      {/* Price Sensitivity Sweep */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-ink)]">
              Sensibilidad de precio (−40% a +60%)
            </h3>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">
              Muestra cómo cambia la inclusión (%) y el costo por tonelada ante variaciones del mercado.
            </p>
          </div>
          <select
            aria-label="Seleccionar ingrediente para sensibilidad"
            value={effectiveId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] max-w-full"
          >
            {activeChoices.map((ing) => (
              <option key={ing.id} value={ing.id}>
                {ing.name}
              </option>
            ))}
          </select>
        </div>

        {sweep && chart && (
          <div className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div>
                <span className="text-[var(--color-ink-muted)]">Precio actual: </span>
                <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                  {formatMoney(sweep.basePricePYG, currency, exchangeRate)}/kg
                </span>
              </div>
              <div>
                <span className="text-[var(--color-ink-muted)]">Inclusión actual: </span>
                <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                  {sweep.baseInclusionPct.toFixed(2)}%
                </span>
              </div>
              {sweep.entryPricePYG != null && (
                <div>
                  <span className="text-[var(--color-ink-muted)]">Entra a la dieta aprox.: </span>
                  <span className="font-mono tabular-nums font-semibold text-[var(--color-accent)]">
                    ≤ {formatMoney(sweep.entryPricePYG, currency, exchangeRate)}/kg
                  </span>
                </div>
              )}
              {sweep.exitPricePYG != null && (
                <div>
                  <span className="text-[var(--color-ink-muted)]">Sale de la dieta aprox.: </span>
                  <span className="font-mono tabular-nums font-semibold text-[#b43c32]">
                    ≥ {formatMoney(sweep.exitPricePYG, currency, exchangeRate)}/kg
                  </span>
                </div>
              )}
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chart.w} ${chart.h}`}
                className="w-full min-w-[320px] h-auto"
                role="img"
                aria-label={`Curva de sensibilidad para ${sweep.ingredientName}`}
              >
                {/* Inclusion bars */}
                {chart.coords.map((c) => {
                  const isBase = Math.abs(c.factor - 1.0) < 0.01;
                  return (
                    <g key={c.factor}>
                      <rect
                        x={c.x - 14}
                        y={chart.padT + chart.plotH - c.barH}
                        width={28}
                        height={Math.max(c.barH, 1)}
                        rx={3}
                        fill={isBase ? '#1d4d3c' : '#d8dfd9'}
                        opacity={isBase ? 0.9 : 0.8}
                      />
                      <text
                        x={c.x}
                        y={chart.h - 10}
                        textAnchor="middle"
                        fontSize="10"
                        fill={isBase ? '#11211b' : '#65736d'}
                        fontWeight={isBase ? '600' : '400'}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {Math.round((c.factor - 1) * 100) > 0
                          ? `+${Math.round((c.factor - 1) * 100)}%`
                          : `${Math.round((c.factor - 1) * 100)}%`}
                      </text>
                    </g>
                  );
                })}

                {/* Diet cost/ton line */}
                <path d={chart.linePath} fill="none" stroke="#9b7b56" strokeWidth="2.2" />
                {chart.coords
                  .filter((c) => c.feasible)
                  .map((c) => (
                    <circle
                      key={`pt-${c.factor}`}
                      cx={c.x}
                      cy={c.yCost}
                      r={Math.abs(c.factor - 1.0) < 0.01 ? 4.5 : 3}
                      fill={Math.abs(c.factor - 1.0) < 0.01 ? '#11211b' : '#9b7b56'}
                    />
                  ))}
              </svg>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--color-ink-muted)] pt-1 border-t border-[var(--color-hairline)]">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#1d4d3c]" /> Inclusión (%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-[#9b7b56]" /> Costo / tonelada
                </span>
              </div>
              <span className="font-mono tabular-nums">
                Rango: {formatMoney(chart.minCost, currency, exchangeRate, 0)} — {formatMoney(chart.maxCost, currency, exchangeRate, 0)}/t
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Shadow Prices Table */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <TrendingDown className="w-4 h-4 text-[var(--color-ink-muted)]" />
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-ink)]">
              Precios sombra (ingredientes fuera de fórmula)
            </h3>
            <p className="text-xs text-[var(--color-ink-muted)]">
              Costo marginal de oportunidad: cuánto debería bajar cada insumo para empezar a convenir en el mínimo costo.
            </p>
          </div>
        </div>

        {shadowItems.length === 0 ? (
          <p className="text-xs text-[var(--color-ink-muted)] py-3">
            Todos los ingredientes activos ya participan en la solución óptima o están bloqueados por sus topes.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                  <th className="py-2 pr-3 font-medium">Ingrediente</th>
                  <th className="py-2 px-2 font-medium text-right">Actual</th>
                  <th className="py-2 px-2 font-medium text-right">Entra en</th>
                  <th className="py-2 px-2 font-medium text-right">Sombra</th>
                  <th className="py-2 pl-2 font-medium text-right">Baja req.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-hairline)]">
                {shadowItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--color-surface-muted)]/60">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: CATEGORY_COLORS[item.category] ?? '#999' }}
                        />
                        <span className="truncate max-w-[190px] text-[var(--color-ink)]">{item.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)]">
                      {formatMoney(item.currentPricePYG, currency, exchangeRate)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums font-medium text-[var(--color-accent)]">
                      {formatMoney(item.breakEvenPricePYG, currency, exchangeRate)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--color-ink)]">
                      +{formatMoney(item.shadowPricePYG, currency, exchangeRate)}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)]">
                      −{item.dropNeededPct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
