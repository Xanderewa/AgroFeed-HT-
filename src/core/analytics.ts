import type {
  EconomicsInput,
  EconomicsResult,
  MultiBlendItem,
  MultiBlendResult,
  SavedScenario,
} from '../domain/types';

function safeDiv(num: number, den: number): number | null {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
  const v = num / den;
  return Number.isFinite(v) ? v : null;
}

/** Pure economic/ROI calculator (strictly NaN/Infinity safe). */
export function calculateEconomics(input: EconomicsInput): EconomicsResult {
  const feedCostPerDay =
    Number.isFinite(input.costPerKgPYG) &&
    Number.isFinite(input.dailyIntakeKg) &&
    input.costPerKgPYG > 0 &&
    input.dailyIntakeKg > 0
      ? input.costPerKgPYG * input.dailyIntakeKg
      : null;

  let outputPerDay: number | null = null;
  if (input.mode === 'carne') {
    outputPerDay = input.dailyGainKg && input.dailyGainKg > 0 ? input.dailyGainKg : null;
  } else if (input.mode === 'huevos') {
    // Price entered per dozen eggs
    outputPerDay = input.eggsPerDay && input.eggsPerDay > 0 ? input.eggsPerDay / 12 : null;
  } else {
    outputPerDay = input.milkLitersDay && input.milkLitersDay > 0 ? input.milkLitersDay : null;
  }

  const costPerUnit = feedCostPerDay != null && outputPerDay != null ? safeDiv(feedCostPerDay, outputPerDay) : null;
  const revenuePerDay =
    outputPerDay != null && input.salePricePerUnitPYG > 0
      ? outputPerDay * input.salePricePerUnitPYG
      : null;
  const iofcPerDay = revenuePerDay != null && feedCostPerDay != null ? revenuePerDay - feedCostPerDay : null;
  const feedConversion =
    outputPerDay != null && input.dailyIntakeKg > 0 ? safeDiv(input.dailyIntakeKg, outputPerDay) : null;
  const totalPeriodProfit =
    iofcPerDay != null && input.headCount > 0 && input.days > 0
      ? iofcPerDay * input.headCount * input.days
      : null;
  const marginPct =
    iofcPerDay != null && revenuePerDay != null ? safeDiv(iofcPerDay * 100, revenuePerDay) : null;

  return {
    costPerUnitOutputPYG: costPerUnit != null ? Math.round(costPerUnit) : null,
    revenuePerDayPYG: revenuePerDay != null ? Math.round(revenuePerDay) : null,
    feedCostPerDayPYG: feedCostPerDay != null ? Math.round(feedCostPerDay) : null,
    iofcPerDayPYG: iofcPerDay != null ? Math.round(iofcPerDay) : null,
    feedConversion: feedConversion != null ? +feedConversion.toFixed(2) : null,
    totalPeriodProfitPYG: totalPeriodProfit != null ? Math.round(totalPeriodProfit) : null,
    marginPct: marginPct != null ? +marginPct.toFixed(1) : null,
  };
}

/**
 * Multi-blend batch aggregator — supports ALL 3 species (aves, cerdos AND vacunos),
 * fixing the legacy exclusion of vacunos.
 */
export function calculateMultiBlend(
  items: MultiBlendItem[],
  scenarios: SavedScenario[]
): MultiBlendResult {
  const byId = new Map(scenarios.map((s) => [s.id, s]));
  const ingMap = new Map<
    string,
    { id: string; name: string; category: string; kg: number; costPYG: number }
  >();

  let totalTons = 0;
  let totalCostPYG = 0;

  for (const item of items) {
    const tons = Number(item.tons);
    if (!Number.isFinite(tons) || tons <= 0) continue;
    const sc = byId.get(item.scenarioId);
    if (!sc || !sc.result.feasible) continue;

    totalTons += tons;
    totalCostPYG += tons * sc.result.costPerTonMNPYG;

    for (const row of sc.result.rows) {
      const kg = tons * 1000 * (row.pctMN / 100);
      const costPYG = tons * 1000 * (row.costPerKgBasisPYG ?? 0);
      const prev = ingMap.get(row.id);
      if (prev) {
        prev.kg += kg;
        prev.costPYG += costPYG;
      } else {
        ingMap.set(row.id, {
          id: row.id,
          name: row.name,
          category: row.category,
          kg,
          costPYG,
        });
      }
    }
  }

  const totalKg = Math.max(totalTons * 1000, 1);
  const ingredients = [...ingMap.values()]
    .map((x) => ({
      ...x,
      kg: +x.kg.toFixed(1),
      tons: +(x.kg / 1000).toFixed(3),
      sharePct: +((x.kg / totalKg) * 100).toFixed(2),
      costPYG: Math.round(x.costPYG),
    }))
    .sort((a, b) => b.kg - a.kg);

  return {
    totalTons: +totalTons.toFixed(2),
    totalCostPYG: Math.round(totalCostPYG),
    avgCostPerTonPYG: totalTons > 0 ? Math.round(totalCostPYG / totalTons) : 0,
    ingredients,
  };
}
