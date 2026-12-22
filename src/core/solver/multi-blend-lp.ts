import solver, { type LPModel } from 'javascript-lp-solver';
import { REFERENCE_PRICES_PYG } from '../../data';
import type { FormulationConfig, FormulationResult, Ingredient, SavedScenario } from '../../domain/types';
import {
  buildSolverContext,
  getDefaultMaxInclusion,
  getDmPct,
  getQualityWeight,
  isLayingCategory,
  pricePerKgBasisPYG,
  readNutrient,
  toFiniteOrNull,
} from './lp-builder';
import { getRecommendationLimit } from '../recommendations';

export interface SiloAllocationInputItem {
  scenarioId: string;
  tons: number; // As-fed (MN) production tons scheduled
}

export interface SiloDietPlan {
  scenarioId: string;
  nombre: string;
  species: FormulationConfig['species'];
  tonsMN: number;
  baselineCostPYG: number;
  optimizedCostPYG: number;
  costPerTonMNPYG: number;
  rows: Array<{
    id: string;
    name: string;
    pctMN: number;
    kgMN: number;
    isFixed: boolean;
  }>;
}

export interface SiloUsageSummary {
  id: string;
  name: string;
  stockTons: number | null; // null = unconstrained silo
  usedTons: number;
  shortageTons: number; // >0 if stock insufficient and purchase needed
  utilizationPct: number | null;
}

export interface MultiBlendSiloLPResult {
  feasible: boolean;
  siloConstrained: boolean;
  requiresPurchase: boolean;
  totalTonsMN: number;
  baselineTotalCostPYG: number;
  optimizedTotalCostPYG: number;
  deltaCostPYG: number;
  diets: SiloDietPlan[];
  siloUsage: SiloUsageSummary[];
  warnings: string[];
}

/**
 * Joint Plant-Wide Multi-Diet LP Optimizer under Global Silo Stock Constraints.
 * Optimizes all scheduled diets simultaneously so shared limited silos (e.g. corn, soy)
 * are allocated to the diets where they yield the lowest total mill feed cost.
 */
export function solveMultiBlendSiloLP(
  items: SiloAllocationInputItem[],
  scenarios: SavedScenario[],
  catalog: Ingredient[],
  stockTonsById: Record<string, number>,
  currentPrices?: Record<string, number>
): MultiBlendSiloLPResult {
  const byId = new Map(scenarios.map((s) => [s.id, s]));
  const activeItems = items
    .map((item) => ({
      item,
      scenario: byId.get(item.scenarioId),
    }))
    .filter(
      (x): x is { item: SiloAllocationInputItem; scenario: SavedScenario } =>
        Boolean(x.scenario) && Number.isFinite(x.item.tons) && x.item.tons > 0
    );

  if (activeItems.length === 0) {
    return {
      feasible: false,
      siloConstrained: false,
      requiresPurchase: false,
      totalTonsMN: 0,
      baselineTotalCostPYG: 0,
      optimizedTotalCostPYG: 0,
      deltaCostPYG: 0,
      diets: [],
      siloUsage: [],
      warnings: ['Ingresá toneladas (>0) en al menos una dieta guardada.'],
    };
  }

  const constraints: LPModel['constraints'] = {};
  const variables: LPModel['variables'] = {};
  const siloTerms: Record<string, Array<{ varName: string; coeffTons: number }>> = {};
  const fixedSiloUsageTons: Record<string, number> = {};
  const ingMetaMap = new Map<string, { name: string; priceMNPYG: number }>();

  interface DietMeta {
    idx: number;
    scenario: SavedScenario;
    tonsMN: number;
    basisTons: number;
    fixedCostPYG: number;
    ctx: NonNullable<ReturnType<typeof buildSolverContext>['ctx']>;
    varDetails: Array<{ varName: string; ing: Ingredient; mnPerBasis: number; costBasis: number }>;
  }

  const dietMetas: DietMeta[] = [];
  let totalTonsMN = 0;
  let baselineTotalCostPYG = 0;
  const warnings: string[] = [];

  for (let idx = 0; idx < activeItems.length; idx++) {
    const { item, scenario } = activeItems[idx];
    const tonsMN = item.tons;
    totalTonsMN += tonsMN;
    baselineTotalCostPYG += tonsMN * (scenario.result.costPerTonMNPYG || scenario.result.costPerTonBasisPYG);

    const cfg: FormulationConfig = {
      ...scenario.config,
      prices: currentPrices ? { ...scenario.config.prices, ...currentPrices } : scenario.config.prices,
    };
    const { ctx, error } = buildSolverContext(cfg, catalog);
    if (!ctx) {
      return {
        feasible: false,
        siloConstrained: false,
        requiresPurchase: false,
        totalTonsMN: +totalTonsMN.toFixed(2),
        baselineTotalCostPYG: Math.round(baselineTotalCostPYG),
        optimizedTotalCostPYG: 0,
        deltaCostPYG: 0,
        diets: [],
        siloUsage: [],
        warnings: [error?.warnings[0] ?? `No se pudo construir modelo LP para ${scenario.nombre}.`],
      };
    }

    // Estimate diet DM ratio so vacunos MN tons map cleanly to MS basis tons
    let avgDmRatio = 1;
    if (ctx.species === 'vacunos' && scenario.result.rows.length > 0) {
      const sumMN = scenario.result.rows.reduce((s, r) => s + r.pctMN, 0);
      const sumMS = scenario.result.rows.reduce((s, r) => s + r.pctMS, 0);
      if (sumMN > 0 && sumMS > 0) avgDmRatio = Math.max(0.35, Math.min(1, sumMS / sumMN));
    }
    const basisTons = ctx.species === 'vacunos' ? tonsMN * avgDmRatio : tonsMN;
    const prefix = `d${idx}_`;

    constraints[`${prefix}sumPct`] = { equal: ctx.availablePct / 100 };

    for (const [nid, b] of Object.entries(ctx.targets)) {
      const credit = ctx.credits[nid] ?? 0;
      const minVal = b.min != null ? Math.max(0, b.min - credit) : undefined;
      const maxVal = b.max != null ? Math.max(0, b.max) : undefined;
      if (minVal != null && minVal > 0) constraints[`${prefix}min_${nid}`] = { min: minVal };
      if (maxVal != null && maxVal > 0) constraints[`${prefix}max_${nid}`] = { max: maxVal };
    }

    const laying = isLayingCategory(ctx.species, cfg.category, cfg.phase);
    const caMin = ctx.targets.ca_total_pct?.min ?? null;
    if (!laying && !constraints[`${prefix}max_ca_total_pct`] && caMin != null && caMin > 0) {
      const capFloor = ctx.species === 'vacunos' ? 1.5 : ctx.species === 'cerdos' ? 1.1 : 1.25;
      constraints[`${prefix}max_ca_total_pct`] = { max: Math.max(caMin * 1.18, capFloor) };
    }

    const maxCaPRatio = laying ? null : ctx.species === 'aves' ? 2.45 : ctx.species === 'cerdos' ? 1.75 : 3.4;
    if (maxCaPRatio != null) {
      const caCredit = ctx.credits.ca_total_pct ?? 0;
      const pCredit = ctx.species === 'aves' ? ctx.credits.p_disp_pct ?? 0 : ctx.credits.p_total_pct ?? 0;
      constraints[`${prefix}caPRatioMax`] = { max: maxCaPRatio * pCredit - caCredit };
    }

    const idealRatios: Record<string, number> =
      ctx.species === 'cerdos'
        ? { met_dig_pct: 0.3, met_cis_dig_pct: 0.56, thr_dig_pct: 0.65, trp_dig_pct: 0.19 }
        : { met_dig_pct: 0.41, met_cis_dig_pct: 0.72, thr_dig_pct: 0.65, trp_dig_pct: 0.17 };

    const lysMin = ctx.targets.lys_dig_pct?.min ?? null;
    if (ctx.species !== 'vacunos' && cfg.idealProteinActive && lysMin != null && lysMin > 0) {
      for (const [aaId, ratio] of Object.entries(idealRatios)) {
        const credit = ctx.credits[aaId] ?? 0;
        const ratioMin = Math.max(0, lysMin * ratio - credit);
        const existing = constraints[`${prefix}min_${aaId}`]?.min ?? 0;
        if (ratioMin > existing) constraints[`${prefix}min_${aaId}`] = { min: ratioMin };
      }
    }

    if (ctx.species !== 'vacunos' && cfg.debTarget != null && Number.isFinite(cfg.debTarget)) {
      constraints[`${prefix}debMin`] = { min: cfg.debTarget - 40 };
      constraints[`${prefix}debMax`] = { max: cfg.debTarget + 40 };
    }

    const hasForage = ctx.activeIngredients.some((i) => i.category === 'forraj');
    if (ctx.species === 'vacunos' && hasForage) {
      constraints[`${prefix}fdnMin`] = { min: 18 };
      if (cfg.solverStrategy?.strictRumenGuards) {
        constraints[`${prefix}peFdnMin`] = { min: 16 };
        constraints[`${prefix}starchMax`] = { max: 35 };
      }
    }

    const varDetails: DietMeta['varDetails'] = [];

    for (const ing of ctx.activeIngredients) {
      const varName = `${prefix}ing_${ing.id}`;
      const rawPricePYG = Number(cfg.prices[ing.id] ?? REFERENCE_PRICES_PYG[ing.id] ?? 0);
      const costBasis = pricePerKgBasisPYG(ing, Math.max(rawPricePYG, 0.01), ctx.species);
      ingMetaMap.set(ing.id, { name: ing.name, priceMNPYG: Math.max(rawPricePYG, 0.01) });

      const v: Record<string, number> = {
        [`${prefix}sumPct`]: 1,
        obj: basisTons * 1000 * costBasis,
      };

      const userR = cfg.restrictions[ing.id];
      const recMax = Boolean(cfg.enforceRecommendationLimits)
        ? getRecommendationLimit(ing, ctx.species, cfg.category, cfg.phase)
        : null;
      const defaultMax = getDefaultMaxInclusion(ing, ctx.species, cfg.category, cfg.phase);
      const effectiveDefaultMax = recMax != null && recMax > 0 ? Math.min(defaultMax, recMax) : defaultMax;

      const minInc = (userR?.min != null ? Math.max(0, userR.min) : 0) / 100;
      const maxInc =
        (userR?.max != null ? Math.min(ctx.availablePct, userR.max) : Math.min(ctx.availablePct, effectiveDefaultMax)) /
        100;

      if (minInc > 0) {
        constraints[`${prefix}ing_min_${ing.id}`] = { min: minInc };
        v[`${prefix}ing_min_${ing.id}`] = 1;
      }
      if (maxInc < 1) {
        constraints[`${prefix}ing_max_${ing.id}`] = { max: Math.max(maxInc, minInc) };
        v[`${prefix}ing_max_${ing.id}`] = 1;
      }

      for (const nid of Object.keys(ctx.targets)) {
        const rawVal = readNutrient(ing, nid, ctx.species, ctx.energyBasisUsed, cfg.category);
        if (rawVal != null) {
          if (constraints[`${prefix}min_${nid}`]) v[`${prefix}min_${nid}`] = rawVal;
          if (constraints[`${prefix}max_${nid}`]) v[`${prefix}max_${nid}`] = rawVal;
        }
      }

      if (constraints[`${prefix}max_ca_total_pct`] && v[`${prefix}max_ca_total_pct`] === undefined) {
        const caVal = readNutrient(ing, 'ca_total_pct', ctx.species, ctx.energyBasisUsed, cfg.category);
        if (caVal != null) v[`${prefix}max_ca_total_pct`] = caVal;
      }

      if (constraints[`${prefix}caPRatioMax`] && maxCaPRatio != null) {
        const caVal = readNutrient(ing, 'ca_total_pct', ctx.species) ?? 0;
        const pVal =
          ctx.species === 'aves'
            ? readNutrient(ing, 'p_disp_pct', ctx.species) ?? 0
            : readNutrient(ing, 'p_total_pct', ctx.species) ?? 0;
        v[`${prefix}caPRatioMax`] = caVal - maxCaPRatio * pVal;
      }

      if (constraints[`${prefix}debMin`] || constraints[`${prefix}debMax`]) {
        const na = readNutrient(ing, 'na_pct', ctx.species) ?? 0;
        const k = readNutrient(ing, 'k_pct', ctx.species) ?? 0;
        const cl = readNutrient(ing, 'cl_pct', ctx.species) ?? 0;
        const debVal = na * 434.8 + k * 255.8 - cl * 282.1;
        if (constraints[`${prefix}debMin`]) v[`${prefix}debMin`] = debVal;
        if (constraints[`${prefix}debMax`]) v[`${prefix}debMax`] = debVal;
      }

      if (constraints[`${prefix}fdnMin`]) v[`${prefix}fdnMin`] = readNutrient(ing, 'fdn_pct', 'vacunos') ?? 0;
      if (constraints[`${prefix}peFdnMin`]) {
        const f = readNutrient(ing, 'fdn_pct', 'vacunos') ?? 0;
        const pef = readNutrient(ing, 'pef', 'vacunos') ?? (ing.category === 'forraj' ? 0.85 : 0.15);
        v[`${prefix}peFdnMin`] = f * pef;
      }
      if (constraints[`${prefix}starchMax`]) {
        const st = toFiniteOrNull(ing.composition?.almidon);
        v[`${prefix}starchMax`] = st != null ? st : ing.category === 'energetico' ? 62 : 0;
      }

      // Silo tons consumed per unit fraction of this diet
      const mnPerBasis = ctx.species === 'vacunos' ? 1 / Math.max(getDmPct(ing) / 100, 0.1) : 1;
      const coeffTons = basisTons * mnPerBasis;
      if (!siloTerms[ing.id]) siloTerms[ing.id] = [];
      siloTerms[ing.id].push({ varName, coeffTons });

      variables[varName] = v;
      varDetails.push({ varName, ing, mnPerBasis, costBasis });
    }

    // Account for fixed additives cost cleanly
    const fixedCostPYG = Math.round(basisTons * 1000 * ctx.fixedCostBasisPYG);
    for (const fv of cfg.fixedValues) {
      if (fv.pct > 0) {
        fixedSiloUsageTons[fv.id] = (fixedSiloUsageTons[fv.id] ?? 0) + (fv.pct / 100) * tonsMN;
      }
    }

    dietMetas.push({
      idx,
      scenario,
      tonsMN,
      basisTons,
      fixedCostPYG,
      ctx,
      varDetails,
    });
  }

  // Attach global silo constraints + emergency buy slack variables for shortage calculation
  let siloConstrained = false;
  for (const [ingId, terms] of Object.entries(siloTerms)) {
    const rawStock = stockTonsById[ingId];
    if (rawStock == null || !Number.isFinite(rawStock) || rawStock <= 0) continue;
    siloConstrained = true;
    const cName = `silo_${ingId}`;
    constraints[cName] = { max: rawStock };
    for (const term of terms) {
      variables[term.varName][cName] = term.coeffTons;
    }
  }

  const strictModel: LPModel = {
    optimize: 'obj',
    opType: 'min',
    constraints,
    variables,
  };

  let solution = solver.Solve(strictModel);
  let requiresPurchase = false;

  if ((!solution || !solution.feasible) && siloConstrained) {
    // Allow emergency purchase variables `buy_{ingId}` (subtracting from silo constraint)
    // priced cleanly at 12x market price so optimizer minimizes extra procurement needed.
    const relaxedVars: LPModel['variables'] = {};
    for (const [vk, vv] of Object.entries(variables)) {
      relaxedVars[vk] = { ...vv };
    }
    for (const ingId of Object.keys(siloTerms)) {
      const cName = `silo_${ingId}`;
      if (!constraints[cName]) continue;
      const basePrice = ingMetaMap.get(ingId)?.priceMNPYG ?? 3500;
      relaxedVars[`__buy_${ingId}`] = {
        [cName]: -1,
        obj: basePrice * 1000 * 12,
      };
    }

    const fallbackModel: LPModel = {
      optimize: 'obj',
      opType: 'min',
      constraints,
      variables: relaxedVars,
    };
    const fallbackSol = solver.Solve(fallbackModel);
    if (fallbackSol && fallbackSol.feasible) {
      solution = fallbackSol;
      requiresPurchase = Object.entries(fallbackSol).some(
        ([k, v]) => k.startsWith('__buy_') && typeof v === 'number' && v > 0.001
      );
      if (requiresPurchase) {
        warnings.push(
          'El inventario actual en silos no alcanza para cubrir todas las dietas programadas; se calculó el faltante mínimo a comprar.'
        );
      }
    }
  }

  if (!solution || !solution.feasible) {
    return {
      feasible: false,
      siloConstrained,
      requiresPurchase: false,
      totalTonsMN: +totalTonsMN.toFixed(2),
      baselineTotalCostPYG: Math.round(baselineTotalCostPYG),
      optimizedTotalCostPYG: 0,
      deltaCostPYG: 0,
      diets: [],
      siloUsage: [],
      warnings: [
        'Las dietas seleccionadas son incompatibles con las restricciones actuales incluso permitiendo compras adicionales.',
      ],
    };
  }

  const usedTonsByIng: Record<string, number> = {};
  const diets: SiloDietPlan[] = [];
  let optimizedTotalCostPYG = 0;

  for (const dm of dietMetas) {
    let varCostPYG = 0;
    const rawRows: Array<{ id: string; name: string; basisFrac: number; mnPerBasis: number; isFixed: boolean }> = [];

    for (const vd of dm.varDetails) {
      const frac = Number(solution[vd.varName] ?? 0);
      if (!Number.isFinite(frac) || frac <= 1e-5) continue;
      varCostPYG += dm.basisTons * 1000 * vd.costBasis * frac;
      const mnTons = dm.basisTons * vd.mnPerBasis * frac;
      usedTonsByIng[vd.ing.id] = (usedTonsByIng[vd.ing.id] ?? 0) + mnTons;
      rawRows.push({
        id: vd.ing.id,
        name: vd.ing.name,
        basisFrac: frac,
        mnPerBasis: vd.mnPerBasis,
        isFixed: false,
      });
    }

    const fixedMNTotal = dm.scenario.config.fixedValues.reduce((s, f) => s + (f.pct > 0 ? f.pct : 0), 0);
    const varMNSum = rawRows.reduce((s, r) => s + r.basisFrac * r.mnPerBasis * 100, 0);
    const scaleMN = varMNSum > 0 ? (100 - fixedMNTotal) / varMNSum : 1;

    const rows = [
      ...rawRows.map((r) => {
        const pctMN = r.basisFrac * r.mnPerBasis * 100 * scaleMN;
        return {
          id: r.id,
          name: r.name,
          pctMN: +pctMN.toFixed(2),
          kgMN: +((pctMN / 100) * dm.tonsMN * 1000).toFixed(1),
          isFixed: false,
        };
      }),
      ...dm.scenario.config.fixedValues
        .filter((f) => f.pct > 0)
        .map((f) => ({
          id: f.id,
          name: f.name,
          pctMN: +f.pct.toFixed(2),
          kgMN: +((f.pct / 100) * dm.tonsMN * 1000).toFixed(1),
          isFixed: true,
        })),
    ].sort((a, b) => b.pctMN - a.pctMN);

    const dietOptCost = Math.round(varCostPYG + dm.fixedCostPYG);
    optimizedTotalCostPYG += dietOptCost;

    diets.push({
      scenarioId: dm.scenario.id,
      nombre: dm.scenario.nombre,
      species: dm.ctx.species,
      tonsMN: +dm.tonsMN.toFixed(2),
      baselineCostPYG: Math.round(dm.tonsMN * (dm.scenario.result.costPerTonMNPYG || dm.scenario.result.costPerTonBasisPYG)),
      optimizedCostPYG: dietOptCost,
      costPerTonMNPYG: Math.round(dietOptCost / dm.tonsMN),
      rows,
    });
  }

  const siloUsage: SiloUsageSummary[] = Object.entries(usedTonsByIng)
    .map(([id, used]) => {
      const rawStock = stockTonsById[id];
      const hasStock = rawStock != null && Number.isFinite(rawStock) && rawStock > 0;
      const buyQty = Number(solution[`__buy_${id}`] ?? 0);
      const shortage = hasStock ? Math.max(0, used - rawStock, buyQty) : 0;
      return {
        id,
        name: ingMetaMap.get(id)?.name ?? id,
        stockTons: hasStock ? +rawStock.toFixed(2) : null,
        usedTons: +used.toFixed(2),
        shortageTons: +shortage.toFixed(2),
        utilizationPct: hasStock ? +Math.min(999, (used / rawStock) * 100).toFixed(1) : null,
      };
    })
    .sort((a, b) => {
      if (b.shortageTons !== a.shortageTons) return b.shortageTons - a.shortageTons;
      if ((b.utilizationPct ?? -1) !== (a.utilizationPct ?? -1)) {
        return (b.utilizationPct ?? -1) - (a.utilizationPct ?? -1);
      }
      return b.usedTons - a.usedTons;
    });

  // Unused helper safeguard
  void getQualityWeight;
  void fixedSiloUsageTons;

  return {
    feasible: true,
    siloConstrained,
    requiresPurchase,
    totalTonsMN: +totalTonsMN.toFixed(2),
    baselineTotalCostPYG: Math.round(baselineTotalCostPYG),
    optimizedTotalCostPYG: Math.round(optimizedTotalCostPYG),
    deltaCostPYG: Math.round(optimizedTotalCostPYG - baselineTotalCostPYG),
    diets,
    siloUsage,
    warnings,
  };
}
