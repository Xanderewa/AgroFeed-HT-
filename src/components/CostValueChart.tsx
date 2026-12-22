import { useMemo, useState } from 'react';
import { CATEGORY_COLORS } from '../data';
import { formatMoneyIntl, type AppPreferences } from '../domain/preferences';
import type { CostValuePoint } from '../core/lab3d';

interface CostValueChartProps {
  points: CostValuePoint[];
  prefs: AppPreferences;
}

export default function CostValueChart({ points, prefs }: CostValueChartProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const en = prefs.language === 'en';
  const isDark = prefs.theme === 'dark';

  const bounds = useMemo(() => {
    if (points.length === 0) return null;
    const minX = Math.min(...points.map((p) => p.costPerMcalPYG));
    const maxX = Math.max(...points.map((p) => p.costPerMcalPYG));
    const minY = Math.min(...points.map((p) => p.costPerKgPBPYG));
    const maxY = Math.max(...points.map((p) => p.costPerKgPBPYG));
    return {
      minX: Math.max(0, minX * 0.9),
      maxX: Math.max(maxX * 1.08, minX + 500),
      minY: Math.max(0, minY * 0.9),
      maxY: Math.max(maxY * 1.08, minY + 5000),
    };
  }, [points]);

  if (!bounds || points.length === 0) {
    return (
      <p className="text-xs text-[var(--color-ink-muted)] py-6">
        {en
          ? 'Not enough ingredients with simultaneous energy and protein values to plot.'
          : 'No hay suficientes ingredientes con datos simultáneos de energía y proteína para graficar.'}
      </p>
    );
  }

  const w = 520;
  const h = 290;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 38;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const toX = (val: number) => padL + ((val - bounds.minX) / (bounds.maxX - bounds.minX)) * plotW;
  const toY = (val: number) => padT + plotH - ((val - bounds.minY) / (bounds.maxY - bounds.minY)) * plotH;

  const selected = points.find((p) => p.id === selectedId) ?? points[0];
  const axisColor = isDark ? '#334550' : '#cfd4ca';
  const labelColor = isDark ? '#98aab3' : '#52615b';
  const selectedStroke = isDark ? '#f2f5f7' : '#11211b';
  const activeStroke = isDark ? '#0b1115' : '#ffffff';

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-3 overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="w-full min-w-[340px] h-auto"
          role="img"
          aria-label={en ? 'Cost per Mcal vs Cost per kg CP scatter' : 'Mapa costo por Mcal versus costo por kg de proteína'}
        >
          <line x1={padL} y1={padT + plotH} x2={w - padR} y2={padT + plotH} stroke={axisColor} />
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke={axisColor} />

          <text x={padL + plotW / 2} y={h - 8} textAnchor="middle" fontSize="10" fill={labelColor}>
            {en
              ? `Cost per Mcal ME (${prefs.currency}/Mcal) — cheaper on left`
              : `Costo por Mcal EM (${prefs.currency}/Mcal) — más barato a la izquierda`}
          </text>
          <text
            x={14}
            y={padT + plotH / 2}
            textAnchor="middle"
            fontSize="10"
            fill={labelColor}
            transform={`rotate(-90 14 ${padT + plotH / 2})`}
          >
            {en ? `${prefs.currency}/kg CP` : `${prefs.currency}/kg PB`}
          </text>

          <rect
            x={padL}
            y={padT + plotH * 0.55}
            width={plotW * 0.42}
            height={plotH * 0.45}
            fill="#10b981"
            opacity={isDark ? 0.1 : 0.07}
          />

          {points.map((p) => {
            const cx = toX(p.costPerMcalPYG);
            const cy = toY(p.costPerKgPBPYG);
            const isSel = p.id === selected?.id;
            return (
              <g
                key={p.id}
                onClick={() => setSelectedId(p.id)}
                className="cursor-pointer"
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? 7.5 : p.isActive ? 5.5 : 3.8}
                  fill={CATEGORY_COLORS[p.category] ?? '#7b8782'}
                  stroke={isSel ? selectedStroke : p.isActive ? activeStroke : 'none'}
                  strokeWidth={isSel ? 2.2 : 1.2}
                  opacity={isSel || p.isActive ? 0.96 : 0.45}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2.5 rounded-lg bg-[var(--color-surface-muted)] border border-[var(--color-hairline)]">
          <div className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: CATEGORY_COLORS[selected.category] ?? '#888' }}
            />
            <span className="font-semibold text-[var(--color-ink)]">{selected.name}</span>
            {selected.isActive && (
              <span className="text-[var(--color-accent)]">· {en ? 'active' : 'activo'}</span>
            )}
          </div>
          <div className="font-mono tabular-nums text-[var(--color-ink-muted)]">
            {formatMoneyIntl(selected.pricePYG, prefs.currency, prefs.fxRatesPYG, undefined, prefs.language)}/kg ·{' '}
            {formatMoneyIntl(selected.costPerMcalPYG, prefs.currency, prefs.fxRatesPYG, undefined, prefs.language)}/Mcal ·{' '}
            {formatMoneyIntl(selected.costPerKgPBPYG, prefs.currency, prefs.fxRatesPYG, undefined, prefs.language)}/kg {en ? 'CP' : 'PB'}
          </div>
        </div>
      )}
    </div>
  );
}
