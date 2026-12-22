import solver, { type LPModel } from 'javascript-lp-solver';
import { NUTRIENT_CATALOG, REFERENCE_PRICES_PYG, getIngredientById } from '../data';
import type {
  FixedValueItem,
  FormulaRow,
  FormulationConfig,
  FormulationResult,
  InfeasibilityBlocker,
  Ingredient,
  NutrientCheck,
  RumenSummary,
  SemaphoreSummary,
  Species,
} from '../domain/types';
import { estimateNetEnergyFromTables } from './energy-net';
import { evaluateAntiNutritionalAlerts, getRecommendationLimit } from './recommendations';
import { resolveRequirements } from './requirements';

/** Read a numeric nutrient value from an ingredient, preserving genuine 0 and distinguishing null/undefined. */
export function readNutrient(ing: Ingredient, nutrientId: string, species: Species): number | null {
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

  const meta = NUTRIENT_CATALOG[nutrientId];
  const field = meta?.ingredientField?.[species];
  if (field) {
    const [group, key] = field;
    const bag = (ing as unknown as Record<string, Record<string, unknown>>)[group];
    const val = bag?.[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }

  // Fallback direct mappings for monogastrics
  if (nutrientId === 'pb_total_pct') return toFiniteOrNull(ing.composition?.pb);
  if (nutrientId === 'ca_total_pct') return toFiniteOrNull(ing.minerals?.ca_total);
  if (nutrientId === 'p_disp_pct') return toFiniteOrNull(ing.minerals?.p_disponible);
  if (nutrientId === 'p_total_pct') return toFiniteOrNull(ing.minerals?.p_total);
  if (nutrientId === 'na_pct') return toFiniteOrNull(ing.minerals?.na);
  if (nutrientId === 'k_pct') return toFiniteOrNull(ing.minerals?.k);
  if (nutrientId === 'cl_pct') return toFiniteOrNull(ing.minerals?.cl);
  if (nutrientId === 'linoleic_pct') return toFiniteOrNull(ing.fattyAcids?.linoleico);
  if (nutrientId === 'em_kcal_kg') {
    const val = species === 'aves'
      ? toFiniteOrNull(ing.energy?.em_aves)
      : toFiniteOrNull(ing.energy?.em_cerdos);
    if (val != null) return val;
  }

  // Pure amino acid/mineral/fat fallback to 0 ONLY when category guarantees absence
  if (ing.category === 'mineral' && (nutrientId.endsWith('_dig_pct') || nutrientId === 'em_kcal_kg' || nutrientId === 'pb_total_pct')) {
    return 0;
  }
  if (ing.category === 'grasa' && (nutrientId.endsWith('_dig_pct') || nutrientId === 'pb_total_pct' || (nutrientId.endsWith('_pct') && nutrientId !== 'linoleic_pct'))) {
    return 0;
  }
  return null;
}

function toFiniteOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function getDmPct(ing: Ingredient): number {
  const ms = toFiniteOrNull(ing.composition?.ms);
  if (ms != null && ms > 0 && ms <= 100) return ms;
  return ing.category === 'mineral' || ing.category === 'aa' || ing.category === 'aditivo' || ing.category === 'grasa' ? 99 : 88;
}

/** Price per kg of DM for ruminants; price per kg as-fed (MN) for monogastrics. */
export function pricePerKgBasisPYG(ing: Ingredient, priceMNPYG: number, species: Species): number {
  if (species !== 'vacunos') return priceMNPYG;
  const dm = getDmPct(ing) / 100;
  return priceMNPYG / Math.max(dm, 0.05);
}

/** Standard phytase matrix credit (FTU/kg -> % P disp, % Ca, kcal/kg EM) */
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

/** Total nutrient credit contributed by all fixed items (phytase, enzymes, premix) */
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

function getCoreNutrientIds(species: Species, config: FormulationConfig, resolvedTargets: Record<string, number>): string[] {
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
  const fromTargets = Object.keys(config.nutrientTargets ?? {});
  return [...new Set([...preferred, ...fromTargets])].filter(
    (id) => resolvedTargets[id] != null || config.nutrientTargets?.[id] != null
  );
}

function isLayingCategory(species: Species, category: string, phase: string): boolean {
  if (species !== 'aves') return false;
  if (/poned|repro/i.test(category)) return true;
  if (/codorn/i.test(category) && /postur|produ|pico/i.test(phase)) return true;
  return false;
}

function getDefaultMaxInclusion(ing: Ingredient, species: Species, category: string, phase: string): number {
  if (ing.id === 'urea_agricola') return 1.0; // Strict ruminant urea safety cap (% DM)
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

function buildLpModel(
  ingredients: Ingredient[],
  config: FormulationConfig,
  targets: Record<string, { min: number | null; max: number | null }>,
  fixedCredits: Record<string, number>,
  availablePct: number,
  relaxFactor: number
): LPModel {
  const constraints: LPModel['constraints'] = {
    sumPct: { equal: availablePct / 100 },
  };

  for (const [nid, b] of Object.entries(targets)) {
    const credit = fixedCredits[nid] ?? 0;
    const minVal = b.min != null ? Math.max(0, (b.min - credit) * relaxFactor) : undefined;
    const maxVal = b.max != null ? Math.max(0, b.max / relaxFactor) : undefined;
    if (minVal != null && minVal > 0) {
      constraints[`min_${nid}`] = { min: minVal };
    }
    if (maxVal != null && maxVal > 0) {
      constraints[`max_${nid}`] = { max: maxVal };
    }
  }

  // Automatic Ca upper cap & linear Ca:P ratio guard (prevents cheap limestone filler bloat!)
  const laying = isLayingCategory(config.species, config.category, config.phase);
  const caMin = targets.ca_total_pct?.min ?? null;
  if (!laying && !constraints.max_ca_total_pct && caMin != null && caMin > 0) {
    const capFloor =
      config.species === 'vacunos' ? 1.5 : config.species === 'cerdos' ? 1.1 : 1.25;
    constraints.max_ca_total_pct = { max: Math.max(caMin * 1.18, capFloor) / relaxFactor };
  }

  const maxCaPRatio = laying
    ? null
    : config.species === 'aves'
    ? 2.45 / relaxFactor
    : config.species === 'cerdos'
    ? 1.75 / relaxFactor
    : 3.4 / relaxFactor;

  if (maxCaPRatio != null) {
    const caCredit = fixedCredits.ca_total_pct ?? 0;
    const pCredit =
      config.species === 'aves' ? fixedCredits.p_disp_pct ?? 0 : fixedCredits.p_total_pct ?? 0;
    constraints.caPRatioMax = { max: maxCaPRatio * pCredit - caCredit };
  }

  // Ideal Protein AA/Lys floor ratios for monogastrics (Rostagno 2024 reference)
  const idealRatios: Record<string, number> =
    config.species === 'cerdos'
      ? { met_dig_pct: 0.30, met_cis_dig_pct: 0.56, thr_dig_pct: 0.65, trp_dig_pct: 0.19 }
      : { met_dig_pct: 0.41, met_cis_dig_pct: 0.72, thr_dig_pct: 0.65, trp_dig_pct: 0.17 };

  const lysMin = targets.lys_dig_pct?.min ?? null;
  if (config.species !== 'vacunos' && config.idealProteinActive && lysMin != null && lysMin > 0) {
    for (const [aaId, ratio] of Object.entries(idealRatios)) {
      const credit = fixedCredits[aaId] ?? 0;
      const ratioMin = Math.max(0, (lysMin * ratio - credit) * relaxFactor);
      const existing = constraints[`min_${aaId}`]?.min ?? 0;
      if (ratioMin > existing) {
        constraints[`min_${aaId}`] = { min: ratioMin };
      }
    }
  }

  // dEB electrolyte balance band for monogastrics (mEq/kg = 434.8*Na + 255.8*K - 282.1*Cl)
  if (config.species !== 'vacunos' && config.debTarget != null && Number.isFinite(config.debTarget)) {
    constraints.debMin = { min: (config.debTarget - 40) * relaxFactor };
    constraints.debMax = { max: (config.debTarget + 40) / relaxFactor };
  }

  // Ruminant fiber minimum when forages are present
  const hasForage = ingredients.some((i) => i.category === 'forraj');
  if (config.species === 'vacunos' && hasForage) {
    constraints.fdnMin = { min: 18 * relaxFactor };
  }

  const variables: LPModel['variables'] = {};
  for (const ing of ingredients) {
    const varName = ing.id;
    const rawPricePYG = Number(config.prices[ing.id] ?? REFERENCE_PRICES_PYG[ing.id] ?? 0);
    const costBasis = pricePerKgBasisPYG(ing, Math.max(rawPricePYG, 0.01), config.species);
    const v: Record<string, number> = {
      cost: costBasis,
      sumPct: 1,
    };

    const userR = config.restrictions[ing.id];
    const recMax =
      Boolean(config.enforceRecommendationLimits)
        ? getRecommendationLimit(ing, config.species, config.category, config.phase)
        : null;
    const defaultMax = getDefaultMaxInclusion(ing, config.species, config.category, config.phase);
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
      const val = readNutrient(ing, nid, config.species);
      if (val != null) {
        if (constraints[`min_${nid}`]) v[`min_${nid}`] = val;
        if (constraints[`max_${nid}`]) v[`max_${nid}`] = val;
      }
    }

    if (constraints.max_ca_total_pct && v.max_ca_total_pct === undefined) {
      const caVal = readNutrient(ing, 'ca_total_pct', config.species);
      if (caVal != null) v.max_ca_total_pct = caVal;
    }

    if (constraints.caPRatioMax && maxCaPRatio != null) {
      const caVal = readNutrient(ing, 'ca_total_pct', config.species) ?? 0;
      const pVal =
        config.species === 'aves'
          ? readNutrient(ing, 'p_disp_pct', config.species) ?? 0
          : readNutrient(ing, 'p_total_pct', config.species) ?? 0;
      v.caPRatioMax = caVal - maxCaPRatio * pVal;
    }

    if (constraints.debMin || constraints.debMax) {
      const na = readNutrient(ing, 'na_pct', config.species) ?? 0;
      const k = readNutrient(ing, 'k_pct', config.species) ?? 0;
      const cl = readNutrient(ing, 'cl_pct', config.species) ?? 0;
      const debVal = na * 434.8 + k * 255.8 - cl * 282.1;
      if (constraints.debMin) v.debMin = debVal;
      if (constraints.debMax) v.debMax = debVal;
    }

    if (constraints.fdnMin) {
      v.fdnMin = readNutrient(ing, 'fdn_pct', 'vacunos') ?? 0;
    }

    variables[varName] = v;
  }

  return {
    optimize: 'cost',
    opType: 'min',
    constraints,
    variables,
    options: { tolerance: 1e-6, timeout: 1500 },
  };
}

/**
 * Evaluate nutritional semaphore.
 * Fixes legacy bug: known numeric 0 is evaluated accurately instead of flagged as 'missing'.
 */
export function computeSemaphore(checks: NutrientCheck[]): SemaphoreSummary {
  const s: SemaphoreSummary = { ok: 0, warn: 0, bad: 0, missing: 0 };
  for (const c of checks) s[c.status]++;
  return s;
}

export function formulateRation(
  config: FormulationConfig,
  catalog: Ingredient[]
): FormulationResult {
  const warnings: string[] = [];
  const species = config.species;
  const basis = species === 'vacunos' ? 'MS' : 'MN';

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
    return emptyInfeasible(config, 'Seleccioná al menos 2 ingredientes activos para formular.');
  }

  const { totalFixedPct, credits } = computeFixedContributions(config.fixedValues, species);
  const availablePct = 100 - totalFixedPct;
  if (availablePct <= 1) {
    return emptyInfeasible(config, 'Los valores fijos superan el 99% de la ración.');
  }

  // Merge requirement targets with user overrides
  const targetIds = getCoreNutrientIds(species, config, resolved.targets);
  const targets: Record<string, { min: number | null; max: number | null }> = {};
  for (const nid of targetIds) {
    const user = config.nutrientTargets?.[nid];
    const baseMin = resolved.targets[nid] ?? null;
    targets[nid] = {
      min: user?.min !== undefined ? user.min : baseMin,
      max: user?.max !== undefined ? user.max : null,
    };
  }

  // Strict LP first, then progressive relaxation diagnosis if infeasible
  const levels = [1.0, 0.96, 0.92, 0.85, 0.78];
  let chosenLevel = 0;
  let solution: Record<string, number | boolean | undefined> | null = null;
  let feasibilityLevel: FormulationResult['feasibilityLevel'] = 'inviable';

  for (const lvl of levels) {
    const model = buildLpModel(activeIngredients, config, targets, credits, availablePct, lvl);
    const res = solver.Solve(model);
    if (res && res.feasible) {
      solution = res;
      chosenLevel = lvl;
      feasibilityLevel = lvl === 1.0 ? 'factible' : 'relajado';
      break;
    }
  }

  if (!solution) {
    const blockers = diagnoseInfeasibility(activeIngredients, config, targets, credits, availablePct);
    const reason =
      blockers.length > 0
        ? `Restricción bloqueante principal: ${blockers[0].label}. ${blockers[0].suggestion}`
        : 'No existe combinación factible con los ingredientes y límites actuales. Probá agregar una fuente proteica, energética o mineral, o revisar los topes máximos.';
    return emptyInfeasible(config, reason, blockers);
  }

  let relaxationNote: string | undefined;
  if (feasibilityLevel === 'relajado') {
    const pct = Math.round((1 - chosenLevel) * 100);
    relaxationNote = `No fue posible cumplir el 100% estricto; se aplicó una relajación del ${pct}% en mínimos para encontrar la mejor aproximación factible.`;
    warnings.push(relaxationNote);
  }

  // Assemble raw inclusion rows (variable + fixed)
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
    // Fixed value price stored in active currency/kg -> convert to canonical PYG/kg
    const priceMNPYG =
      Number.isFinite(rawPrice) && rawPrice > 0
        ? config.currency === 'USD'
          ? rawPrice * Math.max(config.exchangeRate, 1)
          : rawPrice
        : 0;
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

  // Exact MN <-> MS mass balance conversion
  const cms = resolved.cmsKgDay ?? null;
  let totalMNper100MS = 0;
  let totalMSper100MN = 0;

  if (species === 'vacunos') {
    for (const r of rawRows) {
      totalMNper100MS += r.pct / Math.max(r.dmPct / 100, 0.05);
    }
  } else {
    for (const r of rawRows) {
      totalMSper100MN += r.pct * (r.dmPct / 100);
    }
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
    row.costSharePct = totalCostBasisPYG > 0 ? +(((row.costPerKgBasisPYG ?? 0) / totalCostBasisPYG) * 100).toFixed(2) : 0;
  }

  // Convert total cost between basis (MS) and as-fed (MN) cleanly
  const costPerKgMNPYG =
    species === 'vacunos' && totalMNper100MS > 0
      ? (totalCostBasisPYG * 100) / totalMNper100MS
      : totalCostBasisPYG;

  // Compute exact nutrient supply + semaphore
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
      const v = readNutrient(ing, nid, species);
      if (v == null) {
        missingIngredients.push(row.name);
      } else {
        acc += (row.pct / 100) * v;
      }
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
      label: meta?.label ?? nid,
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

  const enEstimate = species !== 'vacunos' ? estimateNetEnergyFromTables(species, supply.em_kcal_kg, config.category) : null;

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
      ? Math.round((naAcc * 434.8 + kAcc * 255.8) - (clAcc * 282.1 + sAcc * 623.8))
      : null;
    const nsRatio = sAcc > 0.01 && pbDen > 0 ? +(((pbDen / 6.25) / sAcc)).toFixed(1) : null;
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
  };
}

/** Identify exact blocking constraint(s) by relaxing each candidate individually. */
function diagnoseInfeasibility(
  ingredients: Ingredient[],
  config: FormulationConfig,
  targets: Record<string, { min: number | null; max: number | null }>,
  credits: Record<string, number>,
  availablePct: number
): InfeasibilityBlocker[] {
  const blockers: InfeasibilityBlocker[] = [];

  for (const [nid, bounds] of Object.entries(targets)) {
    if (bounds.min == null || bounds.min <= 0) continue;
    const without = { ...targets, [nid]: { min: null, max: bounds.max } };
    const model = buildLpModel(ingredients, config, without, credits, availablePct, 0.9);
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

  if (config.species !== 'vacunos' && config.debTarget != null) {
    const model = buildLpModel(ingredients, { ...config, debTarget: null }, targets, credits, availablePct, 0.95);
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

  if (Boolean(config.enforceRecommendationLimits)) {
    const model = buildLpModel(
      ingredients,
      { ...config, enforceRecommendationLimits: false },
      targets,
      credits,
      availablePct,
      1.0
    );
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

function emptyInfeasible(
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
