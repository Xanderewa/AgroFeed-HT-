import type { FormulationConfig, FormulationResult, Ingredient } from '../../domain/types';
import { buildSolverContext } from './lp-builder';
import { solveGoalEco, solveMaxQuality, solveMaxRoi, solveMinCost, solveRobust } from './engines';

export function dispatchFormulation(
  config: FormulationConfig,
  catalog: Ingredient[]
): FormulationResult {
  const { ctx, error } = buildSolverContext(config, catalog);
  if (!ctx) return error!;

  const mode = config.solverStrategy?.mode ?? 'min_cost';
  switch (mode) {
    case 'max_quality':
      return solveMaxQuality(ctx);
    case 'max_roi':
      return solveMaxRoi(ctx);
    case 'goal_eco':
      return solveGoalEco(ctx);
    case 'robust':
      return solveRobust(ctx);
    case 'min_cost':
    default:
      return solveMinCost(ctx);
  }
}
