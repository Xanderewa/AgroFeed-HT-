import { REFERENCE_PRICES_PYG, getIngredientById, isIngredientRelevantForSpecies } from '../data';
import type { FormulationConfig, FormulationResult, Ingredient, Species } from '../domain/types';
import { formulateRation, readNutrient } from './lp-engine';

export interface SensitivitySurfaceData {
  ingAId: string;
  ingAName: string;
  ingBId: string;
  ingBName: string;
  basePriceA: number;
  basePriceB: number;
  factors: number[]; // e.g. [0.7, 0.85, 1.0, 1.15, 1.3, 1.45]
  costsPYGPerTon: number[][]; // [iA][iB]
  minCost: number;
  maxCost: number;
  baseCost: number;
}

/**
 * Compute a 2D price-pair sensitivity grid (Ingredient A × Ingredient B)
 * for the interactive 3D Surface chart.
 */
export function computeSensitivitySurface(
  config: FormulationConfig,
  catalog: Ingredient[],
  ingAId: string,
  ingBId: string,
  factors = [0.7, 0.85, 1.0, 1.15, 1.3, 1.45]
): SensitivitySurfaceData | null {
  const ingA = getIngredientById(ingAId, catalog);
  const ingB = getIngredientById(ingBId, catalog);
  if (!ingA || !ingB || ingAId === ingBId) return null;

  const basePriceA = Number(config.prices[ingAId] ?? REFERENCE_PRICES_PYG[ingAId] ?? 0);
  const basePriceB = Number(config.prices[ingBId] ?? REFERENCE_PRICES_PYG[ingBId] ?? 0);
  if (basePriceA <= 0 || basePriceB <= 0) return null;

  const baseRes = formulateRation(config, catalog);
  if (!baseRes.feasible) return null;

  const costsPYGPerTon: number[][] = [];
  let minCost = Infinity;
  let maxCost = -Infinity;

  for (const fa of factors) {
    const row: number[] = [];
    for (const fb of factors) {
      const testRes = formulateRation(
        {
          ...config,
          prices: {
            ...config.prices,
            [ingAId]: Math.round(basePriceA * fa),
            [ingBId]: Math.round(basePriceB * fb),
          },
        },
        catalog
      );
      const val = testRes.feasible ? testRes.costPerTonBasisPYG : baseRes.costPerTonBasisPYG;
      row.push(val);
      if (val < minCost) minCost = val;
      if (val > maxCost) maxCost = val;
    }
    costsPYGPerTon.push(row);
  }

  return {
    ingAId,
    ingAName: ingA.name,
    ingBId,
    ingBName: ingB.name,
    basePriceA: Math.round(basePriceA),
    basePriceB: Math.round(basePriceB),
    factors,
    costsPYGPerTon,
    minCost,
    maxCost,
    baseCost: baseRes.costPerTonBasisPYG,
  };
}

export interface Radar3DMetric {
  id: string;
  label: string;
  ratio: number; // actual / targetMin (1.0 = exact match, clamped 0.2..1.6 for visual sanity)
  rawRatio: number;
  actual: number;
  target: number;
  status: 'ok' | 'warn' | 'bad' | 'missing';
}

export function buildRadar3DMetrics(result: FormulationResult): Radar3DMetric[] {
  return result.nutrients
    .filter((n) => n.targetMin != null && n.targetMin > 0 && n.actual != null)
    .slice(0, 10)
    .map((n) => {
      const raw = (n.actual ?? 0) / Math.max(n.targetMin ?? 1, 1e-6);
      return {
        id: n.id,
        label: n.label.replace(/ digestibles?| total/gi, '').trim(),
        ratio: Math.max(0.25, Math.min(1.55, raw)),
        rawRatio: +raw.toFixed(2),
        actual: n.actual ?? 0,
        target: n.targetMin ?? 0,
        status: n.status,
      };
    });
}

export interface CostValuePoint {
  id: string;
  name: string;
  category: string;
  pricePYG: number;
  costPerMcalPYG: number;
  costPerKgPBPYG: number;
  isActive: boolean;
}

/**
 * Scatter plot data comparing ingredients by Gs/Mcal energy vs Gs/kg CP (protein)
 * to quickly spot Paraguay's cheapest real nutrient sources.
 */
export function buildCostValueScatter(
  catalog: Ingredient[],
  prices: Record<string, number>,
  species: Species,
  activeIds: string[]
): CostValuePoint[] {
  const activeSet = new Set(activeIds);
  const pts: CostValuePoint[] = [];

  for (const ing of catalog) {
    if (!isIngredientRelevantForSpecies(ing, species)) continue;
    if (ing.category === 'mineral' || ing.category === 'aa' || ing.category === 'aditivo') continue;
    const price = Number(prices[ing.id] ?? REFERENCE_PRICES_PYG[ing.id] ?? 0);
    if (!Number.isFinite(price) || price <= 0) continue;

    const pb = readNutrient(ing, 'pb_total_pct', species);
    const em =
      species === 'vacunos'
        ? readNutrient(ing, 'em_rum_mcal_kg', 'vacunos')
        : (() => {
            const kcal = readNutrient(ing, 'em_kcal_kg', species);
            return kcal != null ? kcal / 1000 : null;
          })();

    if (pb == null || pb < 4 || em == null || em < 0.8) continue;

    const costPerMcal = price / em;
    const costPerKgPB = price / (pb / 100);
    if (!Number.isFinite(costPerMcal) || !Number.isFinite(costPerKgPB)) continue;
    if (costPerMcal > 8000 || costPerKgPB > 60000) continue;

    pts.push({
      id: ing.id,
      name: ing.name,
      category: ing.category,
      pricePYG: Math.round(price),
      costPerMcalPYG: Math.round(costPerMcal),
      costPerKgPBPYG: Math.round(costPerKgPB),
      isActive: activeSet.has(ing.id),
    });
  }

  return pts.sort((a, b) => Number(b.isActive) - Number(a.isActive));
}
