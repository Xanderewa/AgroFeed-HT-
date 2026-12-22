import solver from 'javascript-lp-solver';
import type { FormulationConfig, Ingredient, ParetoPoint } from '../../domain/types';
import { assembleFormulationResult, buildLpModel, buildSolverContext } from './lp-builder';

/**
 * Compute an 8-point Pareto efficiency curve (Cost/kg vs Nutritional Quality Index %)
 * by sweeping nutrient density multipliers cleanly via LP.
 */
export function computeParetoFrontier(
  config: FormulationConfig,
  catalog: Ingredient[],
  multipliers = [0.95, 0.98, 1.0, 1.02, 1.04, 1.06, 1.09, 1.12]
): ParetoPoint[] {
  const { ctx } = buildSolverContext(config, catalog);
  if (!ctx) return [];

  const points: ParetoPoint[] = [];

  for (const factor of multipliers) {
    const scaledTargets: typeof ctx.targets = {};
    for (const [nid, b] of Object.entries(ctx.targets)) {
      scaledTargets[nid] = {
        min: b.min != null ? +(b.min * factor).toFixed(4) : null,
        max: b.max,
      };
    }

    const subCtx = { ...ctx, targets: scaledTargets };
    const model = buildLpModel(subCtx, {
      relaxFactor: 1.0,
      opType: 'min',
      objectiveMode: 'cost',
    });

    const sol = solver.Solve(model);
    if (!sol || !sol.feasible) {
      points.push({
        factor,
        qualityIndexPct: +(factor * 100).toFixed(1),
        costPerKgBasisPYG: 0,
        costPerTonBasisPYG: 0,
        valuePerCostRatio: 0,
        feasible: false,
      });
      continue;
    }

    // Score quality against the baseline unscaled targets
    const res = assembleFormulationResult({
      ctx,
      solution: sol,
      mode: 'min_cost',
      chosenLevel: 1.0,
      feasibilityLevel: 'factible',
      iterations: 1,
      confidencePct: 50,
      budgetCapAppliedPYG: null,
    });

    points.push({
      factor,
      qualityIndexPct: res.optimizationMeta?.qualityIndexPct ?? +(factor * 100).toFixed(1),
      costPerKgBasisPYG: res.costPerKgBasisPYG,
      costPerTonBasisPYG: res.costPerTonBasisPYG,
      valuePerCostRatio: res.optimizationMeta?.valuePerCostRatio ?? 0,
      feasible: true,
    });
  }

  // Highlight the optimal cost-benefit "knee" point (highest valuePerCostRatio among feasible >= 1.0x)
  const eligible = points.filter((p) => p.feasible && p.factor >= 1.0);
  if (eligible.length > 0) {
    let best = eligible[0];
    for (const p of eligible) {
      if (p.valuePerCostRatio > best.valuePerCostRatio) best = p;
    }
    best.isKnee = true;
  }

  return points;
}
