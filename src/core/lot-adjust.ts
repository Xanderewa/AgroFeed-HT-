import type { FormulaRow } from '../domain/types';

export interface LotMoistureAdjustment {
  refDmPct: number;
  actualMoisturePct: number;
  actualDmPct: number;
  dmFactor: number; // >1 means drier than ref, <1 means wetter than ref
  effectivePricePerKgDM: number;
  equivalentPriceAtRefMoisture: number; // What you'd effectively pay per kg at ref moisture
}

/**
 * Corrects effective ingredient cost when a truck/silo arrives wetter or drier
 * than the reference table (e.g., maíz zafriña at 16% moisture vs. 12% ref).
 */
export function adjustLotMoistureAndPrice(
  priceAsFedPYG: number,
  refDmPct: number,
  actualMoisturePct: number
): LotMoistureAdjustment {
  const safeRefDm = Math.max(10, Math.min(100, refDmPct));
  const safeMoist = Math.max(0, Math.min(88, actualMoisturePct));
  const actualDmPct = Math.max(12, 100 - safeMoist);
  const dmFactor = actualDmPct / safeRefDm;
  const effectivePricePerKgDM = priceAsFedPYG / (actualDmPct / 100);
  const equivalentPriceAtRefMoisture = effectivePricePerKgDM * (safeRefDm / 100);

  return {
    refDmPct: +safeRefDm.toFixed(1),
    actualMoisturePct: +safeMoist.toFixed(1),
    actualDmPct: +actualDmPct.toFixed(1),
    dmFactor: +dmFactor.toFixed(4),
    effectivePricePerKgDM: Math.round(effectivePricePerKgDM),
    equivalentPriceAtRefMoisture: Math.round(equivalentPriceAtRefMoisture),
  };
}

export interface StockCoverageRow {
  id: string;
  name: string;
  kgPerBatch: number;
  stockTons: number;
  stockKg: number;
  possibleBatches: number;
}

export interface StockCoverageSummary {
  hasStockData: boolean;
  limitingIngredient: StockCoverageRow | null;
  maxBatches: number | null;
  maxTotalTons: number | null;
  rows: StockCoverageRow[];
}

/**
 * Computes how many feed batches of `batchSizeKg` can be manufactured given
 * per-ingredient silo stock in metric tons.
 */
export function evaluateStockCoverage(
  rows: FormulaRow[],
  stockTonsById: Record<string, number>,
  batchSizeKg: number
): StockCoverageSummary {
  const safeBatch = Math.max(1, batchSizeKg);
  const evaluated: StockCoverageRow[] = [];

  for (const r of rows) {
    if (r.isFixed) continue;
    const raw = stockTonsById[r.id];
    if (raw == null || !Number.isFinite(raw) || raw <= 0) continue;
    const kgPerBatch = Math.max(0.01, (r.pctMN / 100) * safeBatch);
    const stockKg = raw * 1000;
    evaluated.push({
      id: r.id,
      name: r.name,
      kgPerBatch: +kgPerBatch.toFixed(2),
      stockTons: raw,
      stockKg,
      possibleBatches: +(stockKg / kgPerBatch).toFixed(1),
    });
  }

  if (evaluated.length === 0) {
    return {
      hasStockData: false,
      limitingIngredient: null,
      maxBatches: null,
      maxTotalTons: null,
      rows: [],
    };
  }

  evaluated.sort((a, b) => a.possibleBatches - b.possibleBatches);
  const limiting = evaluated[0];

  return {
    hasStockData: true,
    limitingIngredient: limiting,
    maxBatches: limiting.possibleBatches,
    maxTotalTons: +((limiting.possibleBatches * safeBatch) / 1000).toFixed(2),
    rows: evaluated,
  };
}
