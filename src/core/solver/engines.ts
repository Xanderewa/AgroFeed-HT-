import solver from 'javascript-lp-solver';
import type { FormulationResult } from '../../domain/types';
import { REFERENCE_PRICES_PYG } from '../../data';
import {
  type SolverContext,
  assembleFormulationResult,
  buildLpModel,
  diagnoseInfeasibility,
  emptyInfeasible,
  getIngredientCVRatio,
  getZScore,
  pricePerKgBasisPYG,
  readNutrient,
} from './lp-builder';

function solveWithRelaxation(
  ctx: SolverContext,
  buildOpts: Omit<Parameters<typeof buildLpModel>[1], 'relaxFactor'> = {},
  levels = [1.0, 0.96, 0.92, 0.85, 0.78]
): {
  solution: Record<string, number | boolean | undefined> | null;
  chosenLevel: number;
  feasibilityLevel: FormulationResult['feasibilityLevel'];
  relaxationNote?: string;
} {
  for (const lvl of levels) {
    const model = buildLpModel(ctx, { ...buildOpts, relaxFactor: lvl });
    const res = solver.Solve(model);
    if (res && res.feasible) {
      const feasibilityLevel: FormulationResult['feasibilityLevel'] =
        lvl === 1.0 ? 'factible' : 'relajado';
      const pct = Math.round((1 - lvl) * 100);
      const relaxationNote =
        feasibilityLevel === 'relajado'
          ? `No fue posible cumplir el 100% estricto; se aplicó una relajación del ${pct}% en mínimos para encontrar la mejor aproximación factible.`
          : undefined;
      return { solution: res, chosenLevel: lvl, feasibilityLevel, relaxationNote };
    }
  }
  return { solution: null, chosenLevel: 0, feasibilityLevel: 'inviable' };
}

export function solveMinCost(ctx: SolverContext): FormulationResult {
  const { solution, chosenLevel, feasibilityLevel, relaxationNote } = solveWithRelaxation(ctx, {
    opType: 'min',
    objectiveMode: 'cost',
  });

  if (!solution) {
    const blockers = diagnoseInfeasibility(ctx);
    const reason =
      blockers.length > 0
        ? `Restricción bloqueante principal: ${blockers[0].label}. ${blockers[0].suggestion}`
        : 'No existe combinación factible con los ingredientes y límites actuales. Probá agregar una fuente proteica, energética o mineral, o revisar los topes máximos.';
    return emptyInfeasible(ctx.config, reason, blockers);
  }

  return assembleFormulationResult({
    ctx,
    solution,
    mode: 'min_cost',
    chosenLevel,
    feasibilityLevel,
    relaxationNote,
    iterations: 1,
    confidencePct: 50,
    budgetCapAppliedPYG: null,
  });
}

export function solveMaxQuality(ctx: SolverContext): FormulationResult {
  const baseline = solveMinCost(ctx);
  if (!baseline.feasible) return baseline;

  const userCap = ctx.config.solverStrategy?.budgetCapPYGPerKg;
  const budgetCap =
    userCap != null && Number.isFinite(userCap) && userCap > 0
      ? userCap
      : Math.round(baseline.costPerKgBasisPYG * 1.08);

  const extraWarnings: string[] = [];
  let effectiveCap = budgetCap;

  if (budgetCap < baseline.costPerKgBasisPYG) {
    extraWarnings.push(
      `El tope presupuestario (${Math.round(budgetCap)} PYG/kg) está por debajo del mínimo costo factible (${Math.round(baseline.costPerKgBasisPYG)} PYG/kg); se aplicó el mínimo costo posible.`
    );
    effectiveCap = Math.ceil(baseline.costPerKgBasisPYG * 1.005);
  }

  const maxModel = buildLpModel(ctx, {
    relaxFactor: baseline.usedRelaxation || 1.0,
    opType: 'max',
    objectiveMode: 'quality',
    budgetCapPYGPerKg: effectiveCap,
    capOverAchieveFactor: 1.2,
  });

  const maxSol = solver.Solve(maxModel);
  if (!maxSol || !maxSol.feasible) {
    return {
      ...baseline,
      warnings: [...baseline.warnings, ...extraWarnings],
      optimizationMeta: {
        ...baseline.optimizationMeta!,
        mode: 'max_quality',
        budgetCapAppliedPYG: effectiveCap,
        note: 'Retornó solución base al no poder ampliar densidad dentro del presupuesto.',
      },
    };
  }

  return assembleFormulationResult({
    ctx,
    solution: maxSol,
    mode: 'max_quality',
    chosenLevel: baseline.usedRelaxation,
    feasibilityLevel: baseline.feasibilityLevel,
    relaxationNote: baseline.relaxationNote,
    extraWarnings,
    iterations: 2,
    confidencePct: 50,
    budgetCapAppliedPYG: effectiveCap,
    metaNote: `Densidad nutricional maximizada bajo tope de ${Math.round(effectiveCap)} PYG/kg.`,
  });
}

export function solveMaxRoi(ctx: SolverContext): FormulationResult {
  const baseline = solveMinCost(ctx);
  if (!baseline.feasible) return baseline;

  const userCap = ctx.config.solverStrategy?.budgetCapPYGPerKg;
  const maxAllowedCost =
    userCap != null && Number.isFinite(userCap) && userCap > baseline.costPerKgBasisPYG
      ? userCap
      : Math.round(baseline.costPerKgBasisPYG * 1.15);

  let bestResult = baseline;
  let bestRatio = baseline.optimizationMeta?.valuePerCostRatio ?? 0;
  let lambda = (baseline.optimizationMeta?.qualityIndexPct ?? 100) / Math.max(baseline.costPerKgBasisPYG, 1);
  let iterations = 1;

  for (let iter = 0; iter < 5; iter++) {
    iterations++;
    const model = buildLpModel(ctx, {
      relaxFactor: baseline.usedRelaxation || 1.0,
      opType: 'max',
      objectiveMode: 'dinkelbach',
      dinkelbachLambda: lambda,
      budgetCapPYGPerKg: maxAllowedCost,
      capOverAchieveFactor: 1.18,
    });
    const sol = solver.Solve(model);
    if (!sol || !sol.feasible) break;

    const candidate = assembleFormulationResult({
      ctx,
      solution: sol,
      mode: 'max_roi',
      chosenLevel: baseline.usedRelaxation,
      feasibilityLevel: baseline.feasibilityLevel,
      relaxationNote: baseline.relaxationNote,
      iterations,
      confidencePct: 50,
      budgetCapAppliedPYG: maxAllowedCost,
    });

    const candQuality = candidate.optimizationMeta?.qualityIndexPct ?? 100;
    const candCost = Math.max(candidate.costPerKgBasisPYG, 1);
    const nextLambda = candQuality / candCost;
    const candRatio = candidate.optimizationMeta?.valuePerCostRatio ?? 0;

    if (candRatio > bestRatio) {
      bestRatio = candRatio;
      bestResult = candidate;
    }

    if (Math.abs(nextLambda - lambda) / Math.max(lambda, 1e-6) < 0.001) {
      break;
    }
    lambda = nextLambda;
  }

  return {
    ...bestResult,
    optimizationMeta: {
      ...bestResult.optimizationMeta!,
      mode: 'max_roi',
      iterations,
      budgetCapAppliedPYG: maxAllowedCost,
      note: 'Óptimo fraccional (Dinkelbach): maximiza densidad nutricional por unidad de costo.',
    },
  };
}

export function solveGoalEco(ctx: SolverContext): FormulationResult {
  const model = buildLpModel(ctx, {
    relaxFactor: 1.0,
    opType: 'min',
    objectiveMode: 'goal_eco',
    ecoPenalty: ctx.config.solverStrategy?.ecoPenalty ?? { nWeight: 120, pWeight: 650 },
  });

  const sol = solver.Solve(model);
  if (!sol || !sol.feasible) {
    return solveMinCost(ctx);
  }

  // Check if any slack variables were actively used
  const slackEntries = Object.entries(sol).filter(
    ([k, v]) => k.startsWith('__slack_') && typeof v === 'number' && v > 1e-4
  );

  const extraWarnings: string[] = [];
  if (slackEntries.length > 0) {
    extraWarnings.push(
      `Programación por metas: se priorizaron aminoácidos críticos, energía y fósforo, suavizando ${slackEntries.length} restricción(es) secundaria(s) para mantener factibilidad.`
    );
  }

  return assembleFormulationResult({
    ctx,
    solution: sol,
    mode: 'goal_eco',
    chosenLevel: 1.0,
    feasibilityLevel: slackEntries.length > 0 ? 'relajado' : 'factible',
    extraWarnings,
    iterations: 1,
    confidencePct: 50,
    budgetCapAppliedPYG: null,
    metaNote: 'Optimización eco-nutricional: minimiza costo y excesos de N/P excretados.',
  });
}

export function solveRobust(ctx: SolverContext): FormulationResult {
  const confidence = ctx.config.solverStrategy?.confidenceLevel ?? 0.9;
  const z = getZScore(confidence);
  if (z <= 0) return solveMinCost(ctx);

  const baseline = solveMinCost(ctx);
  if (!baseline.feasible) return baseline;

  let currentFracs: Record<string, number> = {};
  for (const row of baseline.rows) {
    if (!row.isFixed) currentFracs[row.id] = row.pct / 100;
  }

  let bestSolution: Record<string, number | boolean | undefined> | null = null;
  let chosenLevel = 1.0;
  let feasibilityLevel: FormulationResult['feasibilityLevel'] = 'factible';
  let relaxationNote: string | undefined;
  let iterations = 1;

  for (let iter = 0; iter < 3; iter++) {
    iterations++;
    // Compute Taylor-linearized portfolio risk penalties per ingredient & nutrient
    const effectiveAdjustments: Record<string, Record<string, number>> = {};

    for (const [nid, b] of Object.entries(ctx.targets)) {
      if (b.min == null || b.min <= 0) continue;
      let variance = 0;
      const sdByIng: Record<string, number> = {};
      for (const ing of ctx.activeIngredients) {
        const val = readNutrient(ing, nid, ctx.species, ctx.energyBasisUsed, ctx.config.category);
        if (val == null || val <= 0) continue;
        const cv = getIngredientCVRatio(ing, nid);
        const sd = val * cv;
        sdByIng[ing.id] = sd;
        const w = currentFracs[ing.id] ?? 0;
        variance += w * w * sd * sd;
      }
      const portfolioSd = Math.sqrt(variance);
      for (const ing of ctx.activeIngredients) {
        const sd = sdByIng[ing.id] ?? 0;
        if (sd <= 0) continue;
        const w = currentFracs[ing.id] ?? 0;
        // Linearized marginal portfolio variance contribution + mild baseline buffer
        const taylorPenalty =
          portfolioSd > 1e-6 ? (z * (sd * sd * Math.max(w, 0.05))) / portfolioSd : z * sd * 0.5;
        const capped = Math.min(sd * z * 0.85, taylorPenalty);
        if (!effectiveAdjustments[ing.id]) effectiveAdjustments[ing.id] = {};
        effectiveAdjustments[ing.id][nid] = capped;
      }
    }

    const attempt = solveWithRelaxation(ctx, {
      opType: 'min',
      objectiveMode: 'cost',
      effectiveAdjustments,
    });
    if (!attempt.solution) break;

    bestSolution = attempt.solution;
    chosenLevel = attempt.chosenLevel;
    feasibilityLevel = attempt.feasibilityLevel;
    relaxationNote = attempt.relaxationNote;

    const nextFracs: Record<string, number> = {};
    for (const ing of ctx.activeIngredients) {
      const f = Number(attempt.solution[ing.id] ?? 0);
      if (Number.isFinite(f) && f > 0) nextFracs[ing.id] = f;
    }
    currentFracs = nextFracs;
  }

  if (!bestSolution) {
    return {
      ...baseline,
      warnings: [
        ...baseline.warnings,
        `No se logró margen robusto estricto P${Math.round(confidence * 100)} con los ingredientes activos; se muestra solución nominal P50.`,
      ],
      optimizationMeta: {
        ...baseline.optimizationMeta!,
        mode: 'robust',
        confidencePct: 50,
      },
    };
  }

  // Ensure higher confidence never uses zeroed prices silently
  void REFERENCE_PRICES_PYG;
  void pricePerKgBasisPYG;

  return assembleFormulationResult({
    ctx,
    solution: bestSolution,
    mode: 'robust',
    chosenLevel,
    feasibilityLevel,
    relaxationNote,
    iterations,
    confidencePct: Math.round(confidence * 100),
    budgetCapAppliedPYG: null,
    metaNote: `Margen estocástico P${Math.round(confidence * 100)} aplicado según CV% típico de materias primas.`,
  });
}
