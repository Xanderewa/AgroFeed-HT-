import { formulateRation } from './lp-engine';
import { getRecommendationLimit } from './recommendations';
import { REFERENCE_PRICES_PYG, getIngredientById } from '../data';
import type {
  FormulationConfig,
  FormulationResult,
  Ingredient,
  SensitivityPoint,
  SensitivityResult,
  ShadowPriceItem,
} from '../domain/types';

/**
 * Compute exact LP shadow / opportunity prices for every active ingredient
 * currently excluded (`pct === 0`) from the optimal solution.
 *
 * Uses a tiny forced minimum inclusion probe (1% or half of max cap) to measure
 * the exact marginal Δcost / Δkg without relying on opaque solver dual fields.
 */
export function computeShadowPrices(
  config: FormulationConfig,
  baseResult: FormulationResult,
  catalog: Ingredient[]
): ShadowPriceItem[] {
  if (!baseResult.feasible) return [];

  const includedIds = new Set(baseResult.rows.filter((r) => !r.isFixed && r.pct > 0.05).map((r) => r.id));
  const candidates = config.activeIngredientIds.filter((id) => !includedIds.has(id));
  const items: ShadowPriceItem[] = [];

  for (const id of candidates) {
    const ing = getIngredientById(id, catalog);
    if (!ing) continue;
    const currentPrice = Number(config.prices[id] ?? REFERENCE_PRICES_PYG[id] ?? 0);
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) continue;

    const userMax = config.restrictions[id]?.max;
    const recMax = getRecommendationLimit(ing, config.species, config.category, config.phase);
    const effMax = Math.min(userMax ?? 85, Boolean(config.enforceRecommendationLimits) && recMax != null ? recMax : 85);
    if (effMax <= 0.1) continue;

    const probePct = Math.min(1.0, Math.max(0.25, effMax * 0.5));
    const probeConfig: FormulationConfig = {
      ...config,
      restrictions: {
        ...config.restrictions,
        [id]: {
          ...config.restrictions[id],
          min: probePct,
          max: Math.max(effMax, probePct),
        },
      },
    };

    const probed = formulateRation(probeConfig, catalog);
    if (!probed.feasible || probed.feasibilityLevel !== baseResult.feasibilityLevel) continue;

    const deltaCostPerKgDiet = probed.costPerKgBasisPYG - baseResult.costPerKgBasisPYG;
    const dmFrac = Math.max((ing.composition.ms ?? 88) / 100, 0.05);
    const marginalBasis = deltaCostPerKgDiet / (probePct / 100);
    const marginalMN = config.species === 'vacunos' ? marginalBasis * dmFrac : marginalBasis;
    const shadow = Math.max(0, Math.round(marginalMN));
    const breakEven = Math.max(0, Math.round(currentPrice - shadow));
    const dropPct = currentPrice > 0 ? +((shadow / currentPrice) * 100).toFixed(1) : 0;

    items.push({
      id,
      name: ing.name,
      category: ing.category,
      currentPricePYG: Math.round(currentPrice),
      shadowPricePYG: shadow,
      breakEvenPricePYG: breakEven,
      dropNeededPct: Math.min(100, dropPct),
      recommendationMax: recMax,
    });
  }

  return items.sort((a, b) => a.dropNeededPct - b.dropNeededPct);
}

/**
 * Sweep an active ingredient's price from -40% to +60% and record optimal
 * inclusion % and diet cost per ton (sensitivity curve).
 */
export function runPriceSensitivity(
  ingredientId: string,
  config: FormulationConfig,
  catalog: Ingredient[],
  factors = [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6]
): SensitivityResult | null {
  const ing = getIngredientById(ingredientId, catalog);
  if (!ing) return null;

  const basePrice = Number(config.prices[ingredientId] ?? REFERENCE_PRICES_PYG[ingredientId] ?? 0);
  if (!Number.isFinite(basePrice) || basePrice <= 0) return null;

  const baseRes = formulateRation(config, catalog);
  const baseRow = baseRes.rows.find((r) => r.id === ingredientId);

  const points: SensitivityPoint[] = factors.map((factor) => {
    const testPrice = Math.round(basePrice * factor);
    const res = formulateRation(
      {
        ...config,
        prices: { ...config.prices, [ingredientId]: testPrice },
      },
      catalog
    );
    const row = res.rows.find((r) => r.id === ingredientId);
    return {
      factor,
      pricePYG: testPrice,
      inclusionPct: res.feasible && row ? +row.pct.toFixed(2) : 0,
      costPerTonBasisPYG: res.feasible ? res.costPerTonBasisPYG : 0,
      feasible: res.feasible,
    };
  });

  // Entry price: highest tested price where inclusion > 0 when currently excluded
  // Exit price: lowest tested price >= basePrice where inclusion drops to 0
  const baseInc = baseRow?.pct ?? 0;
  let entryPricePYG: number | null = null;
  let exitPricePYG: number | null = null;

  if (baseInc < 0.05) {
    const entering = points.filter((p) => p.feasible && p.inclusionPct > 0.05);
    if (entering.length > 0) entryPricePYG = Math.max(...entering.map((p) => p.pricePYG));
  } else {
    const exiting = points.filter((p) => p.feasible && p.pricePYG > basePrice && p.inclusionPct < 0.05);
    if (exiting.length > 0) exitPricePYG = Math.min(...exiting.map((p) => p.pricePYG));
  }

  return {
    ingredientId,
    ingredientName: ing.name,
    basePricePYG: Math.round(basePrice),
    baseInclusionPct: +baseInc.toFixed(2),
    baseCostPerTonPYG: baseRes.costPerTonBasisPYG,
    points,
    entryPricePYG,
    exitPricePYG,
  };
}
