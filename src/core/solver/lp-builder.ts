import solver, { type LPModel } from 'javascript-lp-solver';
import { NUTRIENT_CATALOG, REFERENCE_PRICES_PYG, getIngredientById } from '../../data';
import variabilityRaw from '../../data/variability.json';
import type {
  ConfidenceLevel,
  FixedValueItem,
  FormulaRow,
  FormulationConfig,
  FormulationResult,
  InfeasibilityBlocker,
  Ingredient,
  NutrientCheck,
  OptimizationMode,
  RumenSummary,
  SemaphoreSummary,
  Species,
} from '../../domain/types';
import { estimateNetEnergyFromTables } from '../energy-net';
import { evaluateAntiNutritionalAlerts, getRecommendationLimit } from '../recommendations';
import { resolveRequirements } from '../requirements';

interface VariabilityTable {
  byCategoryCVPct: Record<string, Record<string, number>>;
  byIngredientOverridesCVPct: Record<string, Record<string, number>>;
}

const VARIABILITY = variabilityRaw as VariabilityTable;

export function toFiniteOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function getZScore(confidence: ConfidenceLevel | undefined): number {
  if (confidence === 0.95) return 1.645;
  if (confidence === 0.9) return 1.282;
  if (confidence === 0.8) return 0.842;
  return 0;
}

function getVariabilityBucket(nutrientId: string): 'pb' | 'em' | 'ca' | 'p' | 'aa' | 'fdn' | null {
  if (nutrientId === 'pb_total_pct') return 'pb';
  if (nutrientId === 'em_kcal_kg' || nutrientId === 'em_rum_mcal_kg' || nutrientId === 'ndt_pct') return 'em';
  if (nutrientId === 'ca_total_pct') return 'ca';
  if (nutrientId === 'p_disp_pct' || nutrientId === 'p_total_pct' || nutrientId === 'p_dig_estd_pct') return 'p';
  if (nutrientId.endsWith('_dig_pct')) return 'aa';
  if (nutrientId === 'fdn_pct') return 'fdn';
  return null;
}

export function getIngredientCVRatio(ing: Ingredient, nutrientId: string): number {
  const bucket = getVariabilityBucket(nutrientId);
  if (!bucket) return 0;
  const ov = VARIABILITY.byIngredientOverridesCVPct[ing.id]?.[bucket];
  if (typeof ov === 'number') return ov / 100;
  const cat = VARIABILITY.byCategoryCVPct[ing.category]?.[bucket];
  if (typeof cat === 'number') return cat / 100;
  return 0.04;
}

/**
 * Read a numeric nutrient value from an ingredient, preserving genuine 0 and
 * supporting optional Net Energy (EN) basis for monogastrics.
 */
export function readNutrient(
  ing: Ingredient,
  nutrientId: string,
  species: Species,
  energyBasis: 'EM' | 'EN' = 'EM',
  category?: string
): number | null {
  if (species === 'vacunos') {
    if (nutrientId === 'pb_total_pct') return toFiniteOrNull(ing.composition?.pb);
    if (nutrientId === 'em_rum_mcal_kg') return toFiniteOrNull(ing.energy?.em_rum_mcal_kg);
    if (nutrientId === 'ndt_pct') return toFiniteOrNull(ing.energy?.ndt);
    if (nutrientId === 'ca_total_pct') return toFiniteOrNull(ing.minerals?.ca_total);
    if (nutrientId === 'p_total_pct') return toFiniteOrNull(ing.minerals?.p_total);
    if (nutrientId === 'fdn_pct') return toFiniteOrNull(ing.composition?.fdn);
    if (nutrientId === 'pef') return toFiniteOrNull(ing.composition?.pef);
    if (nutrientId === 'pdr_pb') return toFiniteOrNull(ing.composition?.pdr_pb);
  }

  if (nutrientId === 'em_kcal_kg' && species !== 'vacunos') {
    if (energyBasis === 'EN') {
      if (species === 'cerdos') {
        const isSow = category === 'gestacion' || category === 'lactacion';
        const direct = isSow
          ? toFiniteOrNull(ing.energy?.en_cerdas) ?? toFiniteOrNull(ing.energy?.en_cerdos)
          : toFiniteOrNull(ing.energy?.en_cerdos);
        if (direct != null) return direct;
      }
      const emBase =
        species === 'aves'
          ? toFiniteOrNull(ing.energy?.em_aves)
          : toFiniteOrNull(ing.energy?.em_cerdos);
      if (emBase != null) {
        const eff =
          ing.category === 'grasa'
            ? 0.85
            : ing.category === 'energetico'
            ? 0.77
            : ing.category === 'proteico_veg' || ing.category === 'proteico_anim'
            ? 0.67
            : 0.74;
        return Math.round(emBase * eff);
      }
    } else {
      const val =
        species === 'aves'
          ? toFiniteOrNull(ing.energy?.em_aves)
          : toFiniteOrNull(ing.energy?.em_cerdos);
      if (val != null) return val;
    }
  }

  const meta = NUTRIENT_CATALOG[nutrientId];
  const field = meta?.ingredientField?.[species];
  if (field) {
    const [group, key] = field;
    const bag = (ing as unknown as Record<string, Record<string, unknown>>)[group];
    const val = bag?.[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }

  if (nutrientId === 'pb_total_pct') return toFiniteOrNull(ing.composition?.pb);
  if (nutrientId === 'ca_total_pct') return toFiniteOrNull(ing.minerals?.ca_total);
  if (nutrientId === 'p_disp_pct') return toFiniteOrNull(ing.minerals?.p_disponible);
  if (nutrientId === 'p_total_pct') return toFiniteOrNull(ing.minerals?.p_total);
  if (nutrientId === 'na_pct') return toFiniteOrNull(ing.minerals?.na);
  if (nutrientId === 'k_pct') return toFiniteOrNull(ing.minerals?.k);
  if (nutrientId === 'cl_pct') return toFiniteOrNull(ing.minerals?.cl);
  if (nutrientId === 'linoleic_pct') return toFiniteOrNull(ing.fattyAcids?.linoleico);

  if (
    ing.category === 'mineral' &&
    (nutrientId.endsWith('_dig_pct') || nutrientId === 'em_kcal_kg' || nutrientId === 'pb_total_pct')
  ) {
    return 0;
  }
  if (
    ing.category === 'grasa' &&
    (nutrientId.endsWith('_dig_pct') ||
      nutrientId === 'pb_total_pct' ||
      (nutrientId.endsWith('_pct') && nutrientId !== 'linoleic_pct'))
  ) {
    return 0;
  }
  return null;
}

export function getDmPct(ing: Ingredient): number {
  const ms = toFiniteOrNull(ing.composition?.ms);
  if (ms != null && ms > 0 && ms <= 100) return ms;
  return ing.category === 'mineral' ||
    ing.category === 'aa' ||
    ing.category === 'aditivo' ||
    ing.category === 'grasa'
    ? 99
    : 88;
}

export function pricePerKgBasisPYG(ing: Ingredient, priceMNPYG: number, species: Species): number {
  if (species !== 'vacunos') return priceMNPYG;
  const dm = getDmPct(ing) / 100;
  return priceMNPYG / Math.max(dm, 0.05);
}

export function getPhytaseCredit(ftu: number, species: Species): Record<string, number> {
  if (!Number.isFinite(ftu) || ftu <= 0 || species === 'vacunos') return {};
  const scale = Math.min(ftu, 2000) / 500;
  const factor = Math.pow(scale, 0.65);
  return {
    p_disp_pct: +(0.115 * factor).toFixed(4),
    p_dig_estd_pct: +(0.115 * factor).toFixed(4),
    ca_total_pct: +(0.105 * factor).toFixed(4),
    em_kcal_kg: Math.round(28 * factor),
  };
}

export function computeFixedContributions(
  fixedValues: FixedValueItem[],
  species: Species
): { totalFixedPct: number; credits: Record<string, number> } {
  const credits: Record<string, number> = {};
  let totalFixedPct = 0;

  for (const fv of fixedValues) {
    const pct = Number(fv.pct);
    if (!Number.isFinite(pct) || pct <= 0) continue;
    totalFixedPct += pct;

    if (fv.type === 'fitasa' && (fv.fitasaFtu ?? 0) > 0) {
      const c = getPhytaseCredit(fv.fitasaFtu ?? 0, species);
      for (const [k, v] of Object.entries(c)) credits[k] = (credits[k] ?? 0) + v;
    } else if (fv.type === 'enzima' && fv.matrix) {
      for (const [k, v] of Object.entries(fv.matrix)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          credits[k] = (credits[k] ?? 0) + v;
        }
      }
    }
  }
  return { totalFixedPct, credits };
}

export function getCoreNutrientIds(
  species: Species,
  config: FormulationConfig,
  resolvedTargets: Record<string, number>
): string[] {
  if (species === 'vacunos') {
    return ['em_rum_mcal_kg', 'ndt_pct', 'pb_total_pct', 'ca_total_pct', 'p_total_pct'];
  }
  const preferred = [
    'em_kcal_kg',
    'pb_total_pct',
    'ca_total_pct',
    'p_disp_pct',
    'lys_dig_pct',
    'met_dig_pct',
    'met_cis_dig_pct',
    'thr_dig_pct',
    'trp_dig_pct',
    'na_pct',
    'cl_pct',
    'k_pct',
  ];
  if (config.solverStrategy?.advancedAAProfile) {
    preferred.push('arg_dig_pct', 'val_dig_pct', 'ile_dig_pct');
  }
  const fromTargets = Object.keys(config.nutrientTargets ?? {});
  return [...new Set([...preferred, ...fromTargets])].filter(
    (id) => resolvedTargets[id] != null || config.nutrientTargets?.[id] != null
  );
}

export function isLayingCategory(species: Species, category: string, phase: string): boolean {
  if (species !== 'aves') return false;
  if (/poned|repro/i.test(category)) return true;
  if (/codorn/i.test(category) && /postur|produ|pico/i.test(phase)) return true;
  return false;
}

export function getDefaultMaxInclusion(ing: Ingredient, species: Species, category: string, phase: string): number {
  if (ing.id === 'urea_agricola') return 1.0;
  if (ing.id === 'sal_comun' || ing.id === 'rum_sal_comun') return 1.5;
  if (ing.category === 'aa') return 1.5;
  if (ing.id === 'carbonato_calcitico') {
    return isLayingCategory(species, category, phase) ? 11 : 2.2;
  }
  if (ing.category === 'mineral') return isLayingCategory(species, category, phase) ? 6 : 3.5;
  if (ing.category === 'grasa') return 8;
  if (ing.id === 'harina_sangre' || ing.id === 'harina_plumas_80' || ing.id === 'harina_plumas_84') return 4;
  if (species === 'vacunos' && ing.category === 'forraj') return 85;
  if (ing.id === 'aceite_soja_desgomado') return 8;
  return 85;
}

export function getQualityWeight(nid: string, config: FormulationConfig): number {
  const qw = config.solverStrategy?.qualityWeights;
  const wE = qw?.energy ?? 1;
  const wA = qw?.aminoAcids ?? 1;
  const wM = qw?.minerals ?? 1;

  if (nid === 'em_kcal_kg' || nid === 'em_rum_mcal_kg' || nid === 'ndt_pct') return 35 * wE;
  if (nid === 'lys_dig_pct') return 22 * wA;
  if (nid === 'met_dig_pct' || nid === 'met_cis_dig_pct') return 12 * wA;
  if (nid === 'thr_dig_pct' || nid === 'trp_dig_pct') return 8 * wA;
  if (nid.endsWith('_dig_pct')) return 5 * wA;
  if (nid === 'pb_total_pct') return 14 * wA;
  if (nid === 'p_disp_pct' || nid === 'p_total_pct' || nid === 'ca_total_pct') return 6 * wM;
  return 2;
}

export function computeQualityIndex(
  supply: Record<string, number | null>,
  targets: Record<string, { min: number | null; max: number | null }>,
  config: FormulationConfig
): number {
  let num = 0;
  let den = 0;
  for (const [nid, b] of Object.entries(targets)) {
    const tMin = b.min;
    const val = supply[nid];
    if (tMin == null || tMin <= 0 || val == null) continue;
    const w = getQualityWeight(nid, config);
    // Saturate positive bonus at 1.25x so imbalanced nutrient spikes don't inflate score
    const ratio = Math.min(1.25, Math.max(0, val / tMin));
    num += w * ratio;
    den += w;
  }
  return den > 0 ? +((num / den) * 100).toFixed(1) : 100;
}

export interface SolverContext {
  config: FormulationConfig;
  catalog: Ingredient[];
  activeIngredients: Ingredient[];
  species: Species;
  basis: 'MN' | 'MS';
  energyBasisUsed: 'EM' | 'EN';
  resolved: ReturnType<typeof resolveRequirements>;
  credits: Record<string, number>;
  availablePct: number;
  targetIds: string[];
  targets: Record<string, { min: number | null; max: number | null }>;
  fixedCostBasisPYG: number;
}

export function buildSolverContext(
  config: FormulationConfig,
  catalog: Ingredient[]
): { ctx?: SolverContext; error?: FormulationResult } {
  const species = config.species;
  const basis = species === 'vacunos' ? 'MS' : 'MN';
  const energyBasisUsed: 'EM' | 'EN' =
    species !== 'vacunos' && config.energyBasis === 'EN' ? 'EN' : 'EM';

  const resolved = resolveRequirements({
    species,
    category: config.category,
    phase: config.phase,
    sex: config.sex,
    performance: config.performance,
    system: config.system,
    weight: config.weight,
    gmd: config.gmd,
    lactWeek: config.lactWeek,
    milkProd: config.milkProd,
    ambientTemp: config.ambientTemp,
  });

  const activeIngredients = config.activeIngredientIds
    .map((id) => getIngredientById(id, catalog))
    .filter((i): i is Ingredient => Boolean(i));

  if (activeIngredients.length < 2) {
    return {
      error: emptyInfeasible(config, 'Seleccioná al menos 2 ingredientes activos para formular.'),
    };
  }

  const { totalFixedPct, credits: rawCredits } = computeFixedContributions(config.fixedValues, species);
  const availablePct = 100 - totalFixedPct;
  if (availablePct <= 1) {
    return {
      error: emptyInfeasible(config, 'Los valores fijos superan el 99% de la ración.'),
    };
  }

  const credits = { ...rawCredits };
  let fixedCostBasisPYG = 0;
  for (const fv of config.fixedValues) {
    const pct = Number(fv.pct);
    const p = Number(fv.price);
    if (Number.isFinite(pct) && pct > 0 && Number.isFinite(p) && p > 0) {
      const basisP = species === 'vacunos' ? p / 0.98 : p;
      fixedCostBasisPYG += (pct / 100) * basisP;
    }
  }

  const targetIds = getCoreNutrientIds(species, config, resolved.targets);
  const targets: Record<string, { min: number | null; max: number | null }> = {};

  // Convert EM target & phytase credit into NE scale when energyBasis === 'EN'
  let enRatioForTarget = 1;
  if (energyBasisUsed === 'EN' && resolved.targets.em_kcal_kg) {
    const enEst = estimateNetEnergyFromTables(species, resolved.targets.em_kcal_kg, config.category);
    if (enEst && enEst.emRef > 0) {
      enRatioForTarget = enEst.enKcalKg / enEst.emRef;
      if (credits.em_kcal_kg) credits.em_kcal_kg = Math.round(credits.em_kcal_kg * enRatioForTarget);
    }
  }

  for (const nid of targetIds) {
    const user = config.nutrientTargets?.[nid];
    let baseMin = resolved.targets[nid] ?? null;
    if (nid === 'em_kcal_kg' && energyBasisUsed === 'EN' && baseMin != null && user?.min === undefined) {
      baseMin = Math.round(baseMin * enRatioForTarget);
    }
    targets[nid] = {
      min: user?.min !== undefined ? user.min : baseMin,
      max: user?.max !== undefined ? user.max : null,
    };
  }

  return {
    ctx: {
      config,
      catalog,
      activeIngredients,
      species,
      basis,
      energyBasisUsed,
      resolved,
      credits,
      availablePct,
      targetIds,
      targets,
      fixedCostBasisPYG,
    },
  };
}

export interface BuildLpOptions {
  relaxFactor?: number;
  opType?: 'min' | 'max';
  objectiveMode?: 'cost' | 'quality' | 'dinkelbach' | 'goal_eco';
  dinkelbachLambda?: number;
  budgetCapPYGPerKg?: number | null;
  capOverAchieveFactor?: number | null;
  effectiveAdjustments?: Record<string, Record<string, number>>; // [ingId][nid] -> penalty subtracted from nutrient
  ecoPenalty?: { nWeight: number; pWeight: number };
}

export function buildLpModel(ctx: SolverContext, opts: BuildLpOptions = {}): LPModel {
  const {
    relaxFactor = 1.0,
    opType = 'min',
    objectiveMode = 'cost',
    dinkelbachLambda = 0,
    budgetCapPYGPerKg = null,
    capOverAchieveFactor = null,
    effectiveAdjustments,
    ecoPenalty,
  } = opts;

  const { config, activeIngredients, targets, credits, availablePct, species, energyBasisUsed } = ctx;

  const constraints: LPModel['constraints'] = {
    sumPct: { equal: availablePct / 100 },
  };

  for (const [nid, b] of Object.entries(targets)) {
    const credit = credits[nid] ?? 0;
    const minVal = b.min != null ? Math.max(0, (b.min - credit) * relaxFactor) : undefined;
    let maxVal = b.max != null ? Math.max(0, b.max / relaxFactor) : undefined;
    if (maxVal == null && capOverAchieveFactor != null && b.min != null && b.min > 0) {
      // Keep max-quality / max-ROI formulations balanced instead of hyper-concentrating a single nutrient
      if (nid === 'em_kcal_kg' || nid === 'em_rum_mcal_kg' || nid === 'ndt_pct') {
        maxVal = Math.max(0, (b.min * capOverAchieveFactor - credit));
      } else if (nid === 'pb_total_pct' || nid.endsWith('_dig_pct')) {
        maxVal = Math.max(0, (b.min * (capOverAchieveFactor + 0.06) - credit));
      }
    }
    if (minVal != null && minVal > 0) {
      constraints[`min_${nid}`] = { min: minVal };
    }
    if (maxVal != null && maxVal > 0) {
      constraints[`max_${nid}`] = { max: maxVal };
    }
  }

  // Budget cap constraint for max_quality / max_roi
  if (budgetCapPYGPerKg != null && Number.isFinite(budgetCapPYGPerKg) && budgetCapPYGPerKg > 0) {
    const varBudget = Math.max(0.01, budgetCapPYGPerKg - ctx.fixedCostBasisPYG);
    constraints.maxBudgetVar = { max: varBudget };
  }

  // Automatic Ca upper cap & linear Ca:P ratio guard
  const laying = isLayingCategory(species, config.category, config.phase);
  const caMin = targets.ca_total_pct?.min ?? null;
  if (!laying && !constraints.max_ca_total_pct && caMin != null && caMin > 0) {
    const capFloor = species === 'vacunos' ? 1.5 : species === 'cerdos' ? 1.1 : 1.25;
    constraints.max_ca_total_pct = { max: Math.max(caMin * 1.18, capFloor) / relaxFactor };
  }

  const maxCaPRatio = laying
    ? null
    : species === 'aves'
    ? 2.45 / relaxFactor
    : species === 'cerdos'
    ? 1.75 / relaxFactor
    : 3.4 / relaxFactor;

  if (maxCaPRatio != null) {
    const caCredit = credits.ca_total_pct ?? 0;
    const pCredit = species === 'aves' ? credits.p_disp_pct ?? 0 : credits.p_total_pct ?? 0;
    constraints.caPRatioMax = { max: maxCaPRatio * pCredit - caCredit };
  }

  // Ideal Protein AA/Lys floor ratios
  const idealRatios: Record<string, number> =
    species === 'cerdos'
      ? { met_dig_pct: 0.3, met_cis_dig_pct: 0.56, thr_dig_pct: 0.65, trp_dig_pct: 0.19 }
      : { met_dig_pct: 0.41, met_cis_dig_pct: 0.72, thr_dig_pct: 0.65, trp_dig_pct: 0.17 };

  const lysMin = targets.lys_dig_pct?.min ?? null;
  if (species !== 'vacunos' && config.idealProteinActive && lysMin != null && lysMin > 0) {
    for (const [aaId, ratio] of Object.entries(idealRatios)) {
      const credit = credits[aaId] ?? 0;
      const ratioMin = Math.max(0, (lysMin * ratio - credit) * relaxFactor);
      const existing = constraints[`min_${aaId}`]?.min ?? 0;
      if (ratioMin > existing) {
        constraints[`min_${aaId}`] = { min: ratioMin };
      }
    }
  }

  // dEB electrolyte balance band
  if (species !== 'vacunos' && config.debTarget != null && Number.isFinite(config.debTarget)) {
    constraints.debMin = { min: (config.debTarget - 40) * relaxFactor };
    constraints.debMax = { max: (config.debTarget + 40) / relaxFactor };
  }

  // Ruminant fiber & optional strict acidosis guard (peFDN >= 18%, starch <= 35%)
  const hasForage = activeIngredients.some((i) => i.category === 'forraj');
  if (species === 'vacunos' && hasForage) {
    constraints.fdnMin = { min: 18 * relaxFactor };
    if (config.solverStrategy?.strictRumenGuards) {
      constraints.peFdnMin = { min: 16 * relaxFactor };
      constraints.starchMax = { max: 35 / relaxFactor };
    }
  }

  const variables: LPModel['variables'] = {};

  for (const ing of activeIngredients) {
    const rawPricePYG = Number(config.prices[ing.id] ?? REFERENCE_PRICES_PYG[ing.id] ?? 0);
    const costBasis = pricePerKgBasisPYG(ing, Math.max(rawPricePYG, 0.01), species);

    let qualityContrib = 0;
    const v: Record<string, number> = {
      sumPct: 1,
    };

    if (constraints.maxBudgetVar) {
      v.maxBudgetVar = costBasis;
    }

    const userR = config.restrictions[ing.id];
    const recMax = Boolean(config.enforceRecommendationLimits)
      ? getRecommendationLimit(ing, species, config.category, config.phase)
      : null;
    const defaultMax = getDefaultMaxInclusion(ing, species, config.category, config.phase);
    const effectiveDefaultMax = recMax != null && recMax > 0 ? Math.min(defaultMax, recMax) : defaultMax;

    const minInc = (userR?.min != null ? Math.max(0, userR.min) : 0) / 100;
    const maxInc =
      (userR?.max != null ? Math.min(availablePct, userR.max) : Math.min(availablePct, effectiveDefaultMax)) / 100;

    if (minInc > 0) {
      constraints[`ing_min_${ing.id}`] = { min: minInc };
      v[`ing_min_${ing.id}`] = 1;
    }
    if (maxInc < 1) {
      constraints[`ing_max_${ing.id}`] = { max: Math.max(maxInc, minInc) };
      v[`ing_max_${ing.id}`] = 1;
    }

    for (const nid of Object.keys(targets)) {
      const rawVal = readNutrient(ing, nid, species, energyBasisUsed, config.category);
      if (rawVal != null) {
        const penalty = effectiveAdjustments?.[ing.id]?.[nid] ?? 0;
        const val = Math.max(0, rawVal - penalty);
        if (constraints[`min_${nid}`]) v[`min_${nid}`] = val;
        if (constraints[`max_${nid}`]) v[`max_${nid}`] = val;

        const tMin = targets[nid]?.min;
        if (tMin != null && tMin > 0) {
          qualityContrib += (getQualityWeight(nid, config) * rawVal) / tMin;
        }
      }
    }

    if (constraints.max_ca_total_pct && v.max_ca_total_pct === undefined) {
      const caVal = readNutrient(ing, 'ca_total_pct', species, energyBasisUsed, config.category);
      if (caVal != null) v.max_ca_total_pct = caVal;
    }

    if (constraints.caPRatioMax && maxCaPRatio != null) {
      const caVal = readNutrient(ing, 'ca_total_pct', species) ?? 0;
      const pVal =
        species === 'aves'
          ? readNutrient(ing, 'p_disp_pct', species) ?? 0
          : readNutrient(ing, 'p_total_pct', species) ?? 0;
      v.caPRatioMax = caVal - maxCaPRatio * pVal;
    }

    if (constraints.debMin || constraints.debMax) {
      const na = readNutrient(ing, 'na_pct', species) ?? 0;
      const k = readNutrient(ing, 'k_pct', species) ?? 0;
      const cl = readNutrient(ing, 'cl_pct', species) ?? 0;
      const debVal = na * 434.8 + k * 255.8 - cl * 282.1;
      if (constraints.debMin) v.debMin = debVal;
      if (constraints.debMax) v.debMax = debVal;
    }

    if (constraints.fdnMin) {
      v.fdnMin = readNutrient(ing, 'fdn_pct', 'vacunos') ?? 0;
    }
    if (constraints.peFdnMin) {
      const f = readNutrient(ing, 'fdn_pct', 'vacunos') ?? 0;
      const pef = readNutrient(ing, 'pef', 'vacunos') ?? (ing.category === 'forraj' ? 0.85 : 0.15);
      v.peFdnMin = f * pef;
    }
    if (constraints.starchMax) {
      const st = toFiniteOrNull(ing.composition?.almidon);
      v.starchMax = st != null ? st : ing.category === 'energetico' ? 62 : 0;
    }

    if (objectiveMode === 'quality') {
      v.obj = qualityContrib;
    } else if (objectiveMode === 'dinkelbach') {
      // Maximize Q(x) - lambda * C(x)
      v.obj = qualityContrib - dinkelbachLambda * costBasis;
    } else if (objectiveMode === 'goal_eco') {
      // Minimize Cost + N/P environmental excretion loading penalty
      const pb = readNutrient(ing, 'pb_total_pct', species) ?? 0;
      const pTot = readNutrient(ing, 'p_total_pct', species) ?? 0;
      const nW = ecoPenalty?.nWeight ?? 120;
      const pW = ecoPenalty?.pWeight ?? 650;
      v.obj = costBasis + pb * nW + pTot * pW;
    } else {
      v.obj = costBasis;
    }

    variables[ing.id] = v;
  }

  // Slack variables for prioritized Goal Programming when objectiveMode === 'goal_eco'
  if (objectiveMode === 'goal_eco') {
    for (const [nid, b] of Object.entries(targets)) {
      if (b.min == null || b.min <= 0 || !constraints[`min_${nid}`]) continue;
      // Critical nutrients (Lys, P, Ca, Energy) receive much higher deviation penalty
      const isCritical =
        nid === 'lys_dig_pct' ||
        nid === 'p_disp_pct' ||
        nid === 'p_total_pct' ||
        nid === 'ca_total_pct' ||
        nid === 'em_kcal_kg' ||
        nid === 'em_rum_mcal_kg';
      const slackPenaltyPerUnit = (isCritical ? 18000 : 3500) / Math.max(b.min, 0.01);
      const slackVar: Record<string, number> = {
        obj: slackPenaltyPerUnit,
        [`min_${nid}`]: 1,
      };
      constraints[`slack_cap_${nid}`] = { max: b.min * 0.25 };
      slackVar[`slack_cap_${nid}`] = 1;
      variables[`__slack_${nid}`] = slackVar;
    }
  }

  return {
    optimize: 'obj',
    opType,
    constraints,
    variables,
    options: { tolerance: 1e-6, timeout: 1500 },
  };
}

export function computeSemaphore(checks: NutrientCheck[]): SemaphoreSummary {
  const s: SemaphoreSummary = { ok: 0, warn: 0, bad: 0, missing: 0 };
  for (const c of checks) s[c.status]++;
  return s;
}

export function assembleFormulationResult(params: {
  ctx: SolverContext;
  solution: Record<string, number | boolean | undefined>;
  mode: OptimizationMode;
  chosenLevel: number;
  feasibilityLevel: FormulationResult['feasibilityLevel'];
  relaxationNote?: string;
  extraWarnings?: string[];
  iterations: number;
  confidencePct: number;
  budgetCapAppliedPYG: number | null;
  metaNote?: string;
}): FormulationResult {
  const {
    ctx,
    solution,
    mode,
    chosenLevel,
    feasibilityLevel,
    relaxationNote,
    extraWarnings = [],
    iterations,
    confidencePct,
    budgetCapAppliedPYG,
    metaNote,
  } = params;

  const { config, catalog, activeIngredients, species, basis, energyBasisUsed, resolved, credits, targetIds, targets } = ctx;
  const warnings: string[] = [...extraWarnings];
  if (relaxationNote) warnings.push(relaxationNote);

  const rawRows: Array<{
    id: string;
    name: string;
    category: string;
    isFixed: boolean;
    pct: number;
    dmPct: number;
    priceMNPYG: number | null;
    priceBasisPYG: number | null;
    estimated?: boolean;
  }> = [];

  for (const ing of activeIngredients) {
    const rawFrac = Number(solution[ing.id] ?? 0);
    if (!Number.isFinite(rawFrac) || rawFrac <= 1e-6) continue;
    const priceMN = Number(config.prices[ing.id] ?? REFERENCE_PRICES_PYG[ing.id] ?? 0);
    const validPrice = Number.isFinite(priceMN) && priceMN > 0 ? priceMN : null;
    rawRows.push({
      id: ing.id,
      name: ing.name,
      category: ing.category,
      isFixed: false,
      pct: rawFrac * 100,
      dmPct: getDmPct(ing),
      priceMNPYG: validPrice,
      priceBasisPYG: validPrice != null ? pricePerKgBasisPYG(ing, validPrice, species) : null,
      estimated: Boolean(ing.estimatedFields?.length),
    });
  }

  for (const fv of config.fixedValues) {
    const pct = Number(fv.pct);
    if (!Number.isFinite(pct) || pct <= 0) continue;
    const rawPrice = Number(fv.price);
    const priceMNPYG = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
    if (priceMNPYG === 0) {
      warnings.push(`"${fv.name}" no tiene precio cargado (se contabiliza como Gs 0/kg).`);
    }
    rawRows.push({
      id: fv.id,
      name: fv.name,
      category: 'aditivo',
      isFixed: true,
      pct,
      dmPct: 98,
      priceMNPYG,
      priceBasisPYG: species === 'vacunos' ? priceMNPYG / 0.98 : priceMNPYG,
    });
  }

  const cms = resolved.cmsKgDay ?? null;
  let totalMNper100MS = 0;
  let totalMSper100MN = 0;

  if (species === 'vacunos') {
    for (const r of rawRows) totalMNper100MS += r.pct / Math.max(r.dmPct / 100, 0.05);
  } else {
    for (const r of rawRows) totalMSper100MN += r.pct * (r.dmPct / 100);
  }

  let totalCostBasisPYG = 0;
  const rows: FormulaRow[] = rawRows
    .map((r) => {
      const pctMS =
        species === 'vacunos'
          ? r.pct
          : totalMSper100MN > 0
          ? ((r.pct * (r.dmPct / 100)) / totalMSper100MN) * 100
          : r.pct;
      const pctMN =
        species === 'vacunos'
          ? totalMNper100MS > 0
            ? ((r.pct / Math.max(r.dmPct / 100, 0.05)) / totalMNper100MS) * 100
            : r.pct
          : r.pct;
      const costContrib = r.priceBasisPYG != null ? (r.pct / 100) * r.priceBasisPYG : 0;
      totalCostBasisPYG += costContrib;

      const kgMSday = cms != null ? (pctMS / 100) * cms : null;
      const kgMNday = kgMSday != null ? kgMSday / Math.max(r.dmPct / 100, 0.05) : null;

      return {
        id: r.id,
        name: r.name,
        category: r.category,
        isFixed: r.isFixed,
        pct: +r.pct.toFixed(3),
        pctMS: +pctMS.toFixed(3),
        pctMN: +pctMN.toFixed(3),
        kgMSday: kgMSday != null ? +kgMSday.toFixed(3) : null,
        kgMNday: kgMNday != null ? +kgMNday.toFixed(3) : null,
        pricePerKgBasisPYG: r.priceBasisPYG != null ? Math.round(r.priceBasisPYG) : null,
        pricePerKgMNPYG: r.priceMNPYG != null ? Math.round(r.priceMNPYG) : null,
        costPerKgBasisPYG: +costContrib.toFixed(2),
        costSharePct: 0,
        dmPct: r.dmPct,
        estimated: r.estimated,
        recommendationMax: !r.isFixed
          ? (() => {
              const ing = getIngredientById(r.id, catalog);
              return ing ? getRecommendationLimit(ing, species, config.category, config.phase) : null;
            })()
          : null,
      };
    })
    .sort((a, b) => b.pct - a.pct);

  for (const row of rows) {
    row.costSharePct =
      totalCostBasisPYG > 0 ? +(((row.costPerKgBasisPYG ?? 0) / totalCostBasisPYG) * 100).toFixed(2) : 0;
  }

  const costPerKgMNPYG =
    species === 'vacunos' && totalMNper100MS > 0
      ? (totalCostBasisPYG * 100) / totalMNper100MS
      : totalCostBasisPYG;

  const supply: Record<string, number | null> = {};
  const nutrients: NutrientCheck[] = [];

  for (const nid of targetIds) {
    const meta = NUTRIENT_CATALOG[nid];
    let acc = credits[nid] ?? 0;
    const missingIngredients: string[] = [];
    for (const row of rows) {
      if (row.isFixed) continue;
      const ing = getIngredientById(row.id, catalog);
      if (!ing) continue;
      const v = readNutrient(ing, nid, species, energyBasisUsed, config.category);
      if (v == null) missingIngredients.push(row.name);
      else acc += (row.pct / 100) * v;
    }

    const tMin = targets[nid].min;
    const tMax = targets[nid].max;
    const decimals = meta?.decimals ?? 2;
    const actual = Number.isFinite(acc) ? +acc.toFixed(Math.max(decimals, 2)) : null;
    supply[nid] = actual;

    let status: NutrientCheck['status'] = 'ok';
    let deltaPct: number | null = null;

    if (actual == null || (missingIngredients.length > 0 && actual === 0)) {
      status = 'missing';
    } else if (tMin != null && tMin > 0) {
      deltaPct = +(((actual - tMin) / tMin) * 100).toFixed(1);
      if (actual < tMin * 0.96) status = 'bad';
      else if (actual < tMin * 0.995) status = 'warn';
    } else if (tMax != null && tMax > 0 && actual > tMax * 1.005) {
      deltaPct = +(((actual - tMax) / tMax) * 100).toFixed(1);
      status = actual > tMax * 1.05 ? 'bad' : 'warn';
    }

    nutrients.push({
      id: nid,
      label:
        nid === 'em_kcal_kg' && energyBasisUsed === 'EN'
          ? 'Energía Neta (EN)'
          : meta?.label ?? nid,
      unit: meta?.unit ?? '%',
      targetMin: tMin,
      targetMax: tMax,
      actual,
      status,
      deltaPct,
      missingIngredients: [...new Set(missingIngredients)],
    });
  }

  let debActual: number | null = null;
  if (species !== 'vacunos') {
    const na = supply.na_pct ?? 0;
    const k = supply.k_pct ?? 0;
    const cl = supply.cl_pct ?? 0;
    if (supply.na_pct != null || supply.k_pct != null || supply.cl_pct != null) {
      debActual = Math.round(na * 434.8 + k * 255.8 - cl * 282.1);
    }
  }

  const enEstimate =
    species !== 'vacunos'
      ? estimateNetEnergyFromTables(
          species,
          energyBasisUsed === 'EN' ? resolved.targets.em_kcal_kg ?? supply.em_kcal_kg : supply.em_kcal_kg,
          config.category
        )
      : null;

  let rumen: RumenSummary | undefined;
  if (species === 'vacunos') {
    let fdn = 0;
    let peFdn = 0;
    let pdrNum = 0;
    let pbDen = 0;
    let ureaPct = 0;
    let naAcc = 0;
    let kAcc = 0;
    let clAcc = 0;
    let sAcc = 0;
    let hasElec = false;
    let starchAcc = 0;

    for (const row of rows) {
      if (row.id === 'urea_agricola') ureaPct += row.pctMS;
      const ing = getIngredientById(row.id, catalog);
      if (!ing) continue;
      const w = row.pctMS / 100;
      const f = readNutrient(ing, 'fdn_pct', 'vacunos') ?? 0;
      const pef = readNutrient(ing, 'pef', 'vacunos') ?? (ing.category === 'forraj' ? 0.85 : 0.15);
      const pb = readNutrient(ing, 'pb_total_pct', 'vacunos') ?? 0;
      const pdr = readNutrient(ing, 'pdr_pb', 'vacunos') ?? 65;
      fdn += w * f;
      peFdn += w * f * pef;
      pdrNum += w * pb * (pdr / 100);
      pbDen += w * pb;

      const na = toFiniteOrNull(ing.minerals?.na);
      const k = toFiniteOrNull(ing.minerals?.k);
      const cl = toFiniteOrNull(ing.minerals?.cl);
      const s = toFiniteOrNull(ing.minerals?.s);
      if (na != null || k != null || cl != null || s != null) hasElec = true;
      naAcc += w * (na ?? 0);
      kAcc += w * (k ?? 0);
      clAcc += w * (cl ?? 0);
      sAcc += w * (s ?? 0);

      const st = toFiniteOrNull(ing.composition?.almidon);
      if (st != null) starchAcc += w * st;
      else if (ing.category === 'energetico') starchAcc += w * 62;
    }

    const ca = supply.ca_total_pct;
    const p = supply.p_total_pct;
    const pdrPct = pbDen > 0 ? (pdrNum / pbDen) * 100 : 0;
    const dcadMeqKg = hasElec
      ? Math.round(naAcc * 434.8 + kAcc * 255.8 - (clAcc * 282.1 + sAcc * 623.8))
      : null;
    const nsRatio = sAcc > 0.01 && pbDen > 0 ? +(pbDen / 6.25 / sAcc).toFixed(1) : null;
    const acidosisRisk: RumenSummary['acidosisRisk'] =
      peFdn < 15 && starchAcc > 32 ? 'alto' : peFdn < 20 || starchAcc > 36 ? 'medio' : 'bajo';

    rumen = {
      cmsKgDay: +(cms ?? 9).toFixed(2),
      fdnPct: +fdn.toFixed(1),
      peFdnPct: +peFdn.toFixed(1),
      pdrPctPb: +pdrPct.toFixed(1),
      pndrPctPb: +(100 - pdrPct).toFixed(1),
      caPRatio: ca != null && p != null && p > 0 ? +(ca / p).toFixed(2) : null,
      ureaPctMS: +ureaPct.toFixed(2),
      dcadMeqKg,
      nsRatio,
      starchPctMS: +starchAcc.toFixed(1),
      acidosisRisk,
    };
  }

  const qualityIndexPct = computeQualityIndex(supply, targets, config);
  const valuePerCostRatio =
    totalCostBasisPYG > 0 ? +((qualityIndexPct / totalCostBasisPYG) * 1000).toFixed(2) : 0;
  const pbExcess =
    targets.pb_total_pct?.min && supply.pb_total_pct != null
      ? Math.max(0, supply.pb_total_pct - targets.pb_total_pct.min)
      : 0;
  const pKey = species === 'aves' ? 'p_disp_pct' : 'p_total_pct';
  const pExcess =
    targets[pKey]?.min && supply[pKey] != null ? Math.max(0, (supply[pKey] ?? 0) - (targets[pKey].min ?? 0)) : 0;
  const ecoLoadScore = +Math.max(0, 100 - pbExcess * 12 - pExcess * 80).toFixed(1);

  const alerts = evaluateAntiNutritionalAlerts(rows, species, rumen, debActual);

  return {
    feasible: true,
    feasibilityLevel,
    usedRelaxation: chosenLevel,
    species,
    basis,
    costPerKgBasisPYG: +totalCostBasisPYG.toFixed(2),
    costPerTonBasisPYG: Math.round(totalCostBasisPYG * 1000),
    costPerKgMNPYG: +costPerKgMNPYG.toFixed(2),
    costPerTonMNPYG: Math.round(costPerKgMNPYG * 1000),
    rows,
    nutrients,
    supply,
    semaphore: computeSemaphore(nutrients),
    warnings,
    alerts,
    debActual,
    enEstimate,
    relaxationNote,
    rumen,
    cmsKgDay: cms,
    solvedAt: new Date().toISOString(),
    optimizationMeta: {
      mode,
      qualityIndexPct,
      valuePerCostRatio,
      ecoLoadScore,
      confidencePct,
      energyBasisUsed,
      iterations,
      budgetCapAppliedPYG,
      note: metaNote,
    },
  };
}

export function diagnoseInfeasibility(ctx: SolverContext): InfeasibilityBlocker[] {
  const blockers: InfeasibilityBlocker[] = [];

  for (const [nid, bounds] of Object.entries(ctx.targets)) {
    if (bounds.min == null || bounds.min <= 0) continue;
    const subCtx: SolverContext = {
      ...ctx,
      targets: { ...ctx.targets, [nid]: { min: null, max: bounds.max } },
    };
    const model = buildLpModel(subCtx, { relaxFactor: 0.9 });
    const res = solver.Solve(model);
    if (res && res.feasible) {
      const label = NUTRIENT_CATALOG[nid]?.label ?? nid;
      blockers.push({
        id: nid,
        label,
        type: 'nutrient',
        suggestion: `Agregá un ingrediente concentrado en ${label} o reducí el mínimo exigido.`,
      });
    }
  }

  if (ctx.species !== 'vacunos' && ctx.config.debTarget != null) {
    const subCtx: SolverContext = {
      ...ctx,
      config: { ...ctx.config, debTarget: null },
    };
    const model = buildLpModel(subCtx, { relaxFactor: 0.95 });
    const res = solver.Solve(model);
    if (res && res.feasible) {
      blockers.push({
        id: 'deb',
        label: 'Balance electrolítico (dEB)',
        type: 'deb',
        suggestion: 'Ampliá o desactivá temporalmente el objetivo dEB, o incorporá bicarbonato/sal.',
      });
    }
  }

  if (Boolean(ctx.config.enforceRecommendationLimits)) {
    const subCtx: SolverContext = {
      ...ctx,
      config: { ...ctx.config, enforceRecommendationLimits: false },
    };
    const model = buildLpModel(subCtx, { relaxFactor: 1.0 });
    const res = solver.Solve(model);
    if (res && res.feasible) {
      blockers.push({
        id: 'recommendation_caps',
        label: 'Topes máximos de recomendación',
        type: 'ingredient',
        suggestion: 'Desactivá los topes de recomendación o sumá un ingrediente alternativo.',
      });
    }
  }

  return blockers.slice(0, 4);
}

export function emptyInfeasible(
  config: FormulationConfig,
  reason: string,
  infeasibilityBlockers?: InfeasibilityBlocker[]
): FormulationResult {
  return {
    feasible: false,
    feasibilityLevel: 'inviable',
    usedRelaxation: 0,
    species: config.species,
    basis: config.species === 'vacunos' ? 'MS' : 'MN',
    costPerKgBasisPYG: 0,
    costPerTonBasisPYG: 0,
    costPerKgMNPYG: 0,
    costPerTonMNPYG: 0,
    rows: [],
    nutrients: [],
    supply: {},
    semaphore: { ok: 0, warn: 0, bad: 0, missing: 0 },
    warnings: [reason],
    alerts: [],
    infeasibilityBlockers,
    relaxationNote: reason,
    solvedAt: new Date().toISOString(),
  };
}
