import type { FormulaRow, SavedScenario } from '../domain/types';

export interface InclusionDelta {
  id: string;
  name: string;
  baselinePct: number;
  optimizedPct: number;
  deltaPct: number;
  status: 'nuevo' | 'eliminado' | 'sube' | 'baja' | 'igual';
}

export interface SavingsComparison {
  baselineName: string;
  optimizedName: string;
  baselineCostPerKgPYG: number;
  optimizedCostPerKgPYG: number;
  deltaPerKgPYG: number; // positive = savings
  deltaPerTonPYG: number;
  savingsPct: number;
  monthlyTons: number;
  monthlySavingsPYG: number;
  annualSavingsPYG: number;
  deltas: InclusionDelta[];
}

export function compareSavingsAgainstScenario(
  baseline: SavedScenario,
  optimized: SavedScenario,
  monthlyTons: number
): SavingsComparison {
  const safeTons = Math.max(0, Number.isFinite(monthlyTons) ? monthlyTons : 0);
  const baseKg = baseline.result.costPerKgBasisPYG;
  const optKg = optimized.result.costPerKgBasisPYG;
  const deltaKg = baseKg - optKg;
  const deltaTon = deltaKg * 1000;
  const savingsPct = baseKg > 0 ? (deltaKg / baseKg) * 100 : 0;

  const mapBase = new Map<string, FormulaRow>();
  for (const r of baseline.result.rows) mapBase.set(r.id, r);
  const mapOpt = new Map<string, FormulaRow>();
  for (const r of optimized.result.rows) mapOpt.set(r.id, r);

  const ids = new Set([...mapBase.keys(), ...mapOpt.keys()]);
  const deltas: InclusionDelta[] = [];
  for (const id of ids) {
    const b = mapBase.get(id);
    const o = mapOpt.get(id);
    const bPct = b?.pct ?? 0;
    const oPct = o?.pct ?? 0;
    const diff = oPct - bPct;
    let status: InclusionDelta['status'] = 'igual';
    if (bPct === 0 && oPct > 0) status = 'nuevo';
    else if (bPct > 0 && oPct === 0) status = 'eliminado';
    else if (diff > 0.05) status = 'sube';
    else if (diff < -0.05) status = 'baja';
    deltas.push({
      id,
      name: o?.name ?? b?.name ?? id,
      baselinePct: +bPct.toFixed(2),
      optimizedPct: +oPct.toFixed(2),
      deltaPct: +diff.toFixed(2),
      status,
    });
  }
  deltas.sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));

  return {
    baselineName: baseline.nombre,
    optimizedName: optimized.nombre,
    baselineCostPerKgPYG: baseKg,
    optimizedCostPerKgPYG: optKg,
    deltaPerKgPYG: deltaKg,
    deltaPerTonPYG: deltaTon,
    savingsPct,
    monthlyTons: safeTons,
    monthlySavingsPYG: deltaTon * safeTons,
    annualSavingsPYG: deltaTon * safeTons * 12,
    deltas,
  };
}

export function compareSavingsAgainstManualCost(
  baselineName: string,
  baselineCostPerKgPYG: number,
  optimized: SavedScenario,
  monthlyTons: number
): SavingsComparison {
  const safeTons = Math.max(0, Number.isFinite(monthlyTons) ? monthlyTons : 0);
  const safeBaseKg = Math.max(0, Number.isFinite(baselineCostPerKgPYG) ? baselineCostPerKgPYG : 0);
  const optKg = optimized.result.costPerKgBasisPYG;
  const deltaKg = safeBaseKg - optKg;
  const deltaTon = deltaKg * 1000;
  const savingsPct = safeBaseKg > 0 ? (deltaKg / safeBaseKg) * 100 : 0;

  return {
    baselineName: baselineName || 'Ración comercial actual',
    optimizedName: optimized.nombre,
    baselineCostPerKgPYG: safeBaseKg,
    optimizedCostPerKgPYG: optKg,
    deltaPerKgPYG: deltaKg,
    deltaPerTonPYG: deltaTon,
    savingsPct,
    monthlyTons: safeTons,
    monthlySavingsPYG: deltaTon * safeTons,
    annualSavingsPYG: deltaTon * safeTons * 12,
    deltas: [],
  };
}
