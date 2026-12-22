export type ThiLevel = 'confort' | 'leve' | 'moderado' | 'severo' | 'critico';

export interface ThiResult {
  thi: number;
  level: ThiLevel;
  label: string;
  intakeDropPct: number;
  energyBoostPct: number;
  debSuggestedMeq: number;
  guidance: string;
}

/**
 * Computes Temperature-Humidity Index (NRC / Thom formula) for heat-stress
 * formulation adjustments in Paraguay's subtropical climate.
 */
export function calculateTHI(tempC: number, humidityPct: number): ThiResult {
  const t = Number.isFinite(tempC) ? tempC : 25;
  const rh = Math.max(5, Math.min(100, Number.isFinite(humidityPct) ? humidityPct : 60));
  const thi = +(0.8 * t + (rh / 100) * (t - 14.4) + 46.4).toFixed(1);

  if (thi < 68) {
    return {
      thi,
      level: 'confort',
      label: 'Zona de confort',
      intakeDropPct: 0,
      energyBoostPct: 0,
      debSuggestedMeq: 210,
      guidance: 'Sin estrés térmico relevante. Mantener formulación y densidad energética estándar.',
    };
  }
  if (thi < 72) {
    return {
      thi,
      level: 'leve',
      label: 'Estrés leve',
      intakeDropPct: 3,
      energyBoostPct: 2,
      debSuggestedMeq: 230,
      guidance: 'Aumentar ligeramente la concentración de nutrientes y cuidar agua fresca.',
    };
  }
  if (thi < 79) {
    return {
      thi,
      level: 'moderado',
      label: 'Estrés moderado',
      intakeDropPct: 8,
      energyBoostPct: 4,
      debSuggestedMeq: 250,
      guidance: 'Elevar densidad energética con grasa/aceite, bajar exceso de PB y subir dEB (bicarbonato/K).',
    };
  }
  if (thi < 84) {
    return {
      thi,
      level: 'severo',
      label: 'Estrés severo',
      intakeDropPct: 14,
      energyBoostPct: 6,
      debSuggestedMeq: 270,
      guidance: 'Reducir incremento calórico (fibra/PB excedente), reforzar aminoácidos sintéticos y electrolitos.',
    };
  }
  return {
    thi,
    level: 'critico',
    label: 'Estrés crítico',
    intakeDropPct: 22,
    energyBoostPct: 8,
    debSuggestedMeq: 290,
    guidance: 'Riesgo agudo productivo. Priorizar energía de baja fermentación, suministro en horas frescas y sombra.',
  };
}

export interface MineralSupplementInput {
  animalWeightKg: number;
  dailyIntakeG: number;
  saltPct: number; // NaCl carrier (%)
  ureaPct: number; // Urea (%)
  concentratePct: number; // Maíz / expeller / burlanda (%)
  mineralPackPct: number; // Núcleo mineral / fósforo / Ca (%)
  saltPricePYG: number;
  ureaPricePYG: number;
  concentratePricePYG: number;
  mineralPackPricePYG: number;
  concentratePbPct: number;
  batchKg: number;
}

export interface SupplementRow {
  id: string;
  label: string;
  pct: number;
  kgPerBatch: number;
  gPerHeadDay: number;
  costPerKgPYG: number;
}

export interface MineralSupplementResult {
  totalPct: number;
  balanced: boolean;
  rows: SupplementRow[];
  costPerKgPYG: number;
  costPerHeadDayPYG: number;
  costPerHeadMonthPYG: number;
  intakePctBW: number;
  ureaGPerHeadDay: number;
  ureaGPer100KgBW: number;
  ureaSafety: 'seguro' | 'precaucion' | 'alto';
  estimatedTotalPbPct: number; // True PB + urea NPN eq (281%)
  warning: string | null;
}

/**
 * Formulates self-fed grazing mineral/protein supplements (Paraguay standard)
 * on a g/head/day basis with strict urea toxicity check (max ~40 g / 100 kg BW).
 */
export function buildMineralSupplement(input: MineralSupplementInput): MineralSupplementResult {
  const safeWeight = Math.max(50, input.animalWeightKg);
  const safeIntake = Math.max(20, input.dailyIntakeG);
  const safeBatch = Math.max(50, input.batchKg);

  const totalPct = +(
    input.saltPct +
    input.ureaPct +
    input.concentratePct +
    input.mineralPackPct
  ).toFixed(2);
  const norm = totalPct > 0 ? totalPct : 100;

  const rawRows = [
    { id: 'sal', label: 'Sal blanca (NaCl)', pct: input.saltPct, price: input.saltPricePYG },
    { id: 'urea', label: 'Urea pecuaria', pct: input.ureaPct, price: input.ureaPricePYG },
    { id: 'conc', label: 'Concentrado energía/PB', pct: input.concentratePct, price: input.concentratePricePYG },
    { id: 'min', label: 'Núcleo mineral (P/Ca/Micro)', pct: input.mineralPackPct, price: input.mineralPackPricePYG },
  ];

  const rows: SupplementRow[] = rawRows.map((r) => {
    const share = r.pct / norm;
    return {
      id: r.id,
      label: r.label,
      pct: +r.pct.toFixed(2),
      kgPerBatch: +(share * safeBatch).toFixed(1),
      gPerHeadDay: +(share * safeIntake).toFixed(1),
      costPerKgPYG: Math.round(share * r.price),
    };
  });

  const costPerKgPYG = rows.reduce((s, r) => s + r.costPerKgPYG, 0);
  const costPerHeadDayPYG = Math.round((costPerKgPYG * safeIntake) / 1000);
  const ureaShare = input.ureaPct / norm;
  const ureaGPerHeadDay = +(ureaShare * safeIntake).toFixed(1);
  const ureaGPer100KgBW = +(ureaGPerHeadDay / (safeWeight / 100)).toFixed(1);

  let ureaSafety: MineralSupplementResult['ureaSafety'] = 'seguro';
  let warning: string | null = null;
  if (ureaGPer100KgBW > 45) {
    ureaSafety = 'alto';
    warning = `Riesgo tóxico de urea (${ureaGPer100KgBW} g/100 kg PV). No superar 40 g/100 kg PV y asegurar adaptación previa.`;
  } else if (ureaGPer100KgBW > 30) {
    ureaSafety = 'precaucion';
    warning = `Nivel moderado-alto de urea (${ureaGPer100KgBW} g/100 kg PV). Adaptar gradualmente 10–14 días y evitar batea sin agua.`;
  }

  if (Math.abs(totalPct - 100) > 0.5) {
    warning = warning
      ? `${warning} La suma actual es ${totalPct}% (se normalizó a 100% para cálculo).`
      : `La suma de ingredientes es ${totalPct}%. Ajustá los valores para llegar exactamente a 100%.`;
  }

  const concShare = input.concentratePct / norm;
  const estimatedTotalPbPct = +(concShare * input.concentratePbPct + ureaShare * 281).toFixed(1);

  return {
    totalPct,
    balanced: Math.abs(totalPct - 100) <= 0.5,
    rows,
    costPerKgPYG,
    costPerHeadDayPYG,
    costPerHeadMonthPYG: costPerHeadDayPYG * 30,
    intakePctBW: +((safeIntake / 1000 / safeWeight) * 100).toFixed(3),
    ureaGPerHeadDay,
    ureaGPer100KgBW,
    ureaSafety,
    estimatedTotalPbPct,
    warning,
  };
}
