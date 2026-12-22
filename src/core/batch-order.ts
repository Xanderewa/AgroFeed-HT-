import type { BatchOrder, BatchStage, BatchStep, FormulaRow } from '../domain/types';

export const BATCH_STAGE_META: Record<BatchStage, { order: number; label: string; note: string }> = {
  macro_energia: {
    order: 1,
    label: 'Macro energéticos y forrajes',
    note: 'Cargar primero para formar el lecho base de la mezcladora.',
  },
  proteicos: {
    order: 2,
    label: 'Proteicos vegetales / animales',
    note: 'Distribuir de forma uniforme sobre el lecho energético.',
  },
  minerales_aa: {
    order: 3,
    label: 'Minerales y aminoácidos',
    note: 'Pesar en balanza de precisión antes de incorporar.',
  },
  premezcla_enzimas: {
    order: 4,
    label: 'Premezclas, fitasa y enzimas',
    note: 'Pre-mezclar con 5–10 kg de maíz fino antes de volcar al mixer.',
  },
  liquidos: {
    order: 5,
    label: 'Aceites, grasas y líquidos',
    note: 'Agregar al final con la mezcladora en marcha para evitar grumos.',
  },
};

function classifyStage(row: FormulaRow): BatchStage {
  if (row.isFixed || row.category === 'aditivo') return 'premezcla_enzimas';
  if (row.category === 'grasa') return 'liquidos';
  if (row.category === 'mineral' || row.category === 'aa') return 'minerales_aa';
  if (row.category === 'proteico_veg' || row.category === 'proteico_anim' || row.category === 'lacteo' || row.category === 'levadura') {
    return 'proteicos';
  }
  return 'macro_energia';
}

/**
 * Build a plant-ready Batch Sheet (Orden de Mezcla) from formulated rows.
 * Always uses `pctMN` (as-fed / como ofrecido) so the scale operator weighs actual product!
 */
export function buildBatchOrder(
  rows: FormulaRow[],
  batchSizeKg: number,
  tolerancePct = 1.0
): BatchOrder {
  const safeBatch = Number.isFinite(batchSizeKg) && batchSizeKg > 0 ? batchSizeKg : 1000;
  const safeTol = Number.isFinite(tolerancePct) && tolerancePct >= 0 ? Math.min(tolerancePct, 10) : 1.0;

  const sorted = [...rows]
    .filter((r) => r.pctMN > 0)
    .sort((a, b) => {
      const sa = BATCH_STAGE_META[classifyStage(a)].order;
      const sb = BATCH_STAGE_META[classifyStage(b)].order;
      if (sa !== sb) return sa - sb;
      return b.pctMN - a.pctMN;
    });

  let cumulative = 0;
  let totalCostPYG = 0;
  const steps: BatchStep[] = sorted.map((row, idx) => {
    const stage = classifyStage(row);
    const meta = BATCH_STAGE_META[stage];
    const targetKg = (row.pctMN / 100) * safeBatch;
    cumulative += targetKg;
    const priceMN = row.pricePerKgMNPYG ?? row.pricePerKgBasisPYG ?? 0;
    const costPYG = targetKg * priceMN;
    totalCostPYG += costPYG;

    const tolFactor = safeTol / 100;
    return {
      order: idx + 1,
      id: row.id,
      name: row.name,
      stage,
      stageLabel: meta.label,
      pct: +row.pctMN.toFixed(2),
      targetKg: +targetKg.toFixed(2),
      minKg: +(targetKg * (1 - tolFactor)).toFixed(2),
      maxKg: +(targetKg * (1 + tolFactor)).toFixed(2),
      cumulativeKg: +cumulative.toFixed(2),
      costPYG: Math.round(costPYG),
      note: meta.note,
    };
  });

  const hasMicro = steps.some((s) => s.stage === 'premezcla_enzimas' || s.targetKg < safeBatch * 0.02);
  const liquidPct = steps.filter((s) => s.stage === 'liquidos').reduce((s, x) => s + x.pct, 0);

  const mixingNotes = [
    `Todas las pesadas están en Materia Natural (producto tal cual entra a la mezcladora) para una batida de ${safeBatch.toLocaleString('es-PY')} kg.`,
    'Tiempo sugerido de mezcla seca: 3–4 min (vertical: 10–12 min; horizontal doble cinta: 3–5 min).',
  ];
  if (hasMicro) {
    mixingNotes.push('Se detectan microingredientes (<2%): usar balanza de precisión (±0,05%) y pre-diluir con harina de maíz para homogeneidad (CV < 10%).');
  }
  if (liquidPct > 3.5) {
    mixingNotes.push(`Atención peletizado: ${liquidPct.toFixed(1)}% de aceites/grasas en mezcladora (>3,5%). Dosificar parte pos-pellet para no perder durabilidad del pellet.`);
  } else if (liquidPct > 0) {
    mixingNotes.push('Incorporar aceites/grasas en forma de llovizna fina durante el último minuto y mezclar 2 min adicionales.');
  }

  return {
    batchSizeKg: safeBatch,
    tolerancePct: safeTol,
    totalCostPYG: Math.round(totalCostPYG),
    costPerKgPYG: safeBatch > 0 ? +(totalCostPYG / safeBatch).toFixed(2) : 0,
    steps,
    mixingNotes,
  };
}
