import type { Currency } from './types';

export type Language = 'es' | 'en';
export type ThemeMode = 'dark' | 'light';
export type UnitSystem = 'metric' | 'imperial';
export type EnergyUnit = 'kcal' | 'Mcal' | 'MJ';
export type NutritionStandardId =
  | 'rostagno_2024'
  | 'brcorte_2023'
  | 'nasem_nrc'
  | 'cvb_eu'
  | 'inra_fr';

export interface AppPreferences {
  language: Language;
  theme: ThemeMode;
  currency: Currency;
  /** Exchange rates expressed as PYG per 1 unit of currency */
  fxRatesPYG: Record<Currency, number>;
  unitSystem: UnitSystem;
  energyUnit: EnergyUnit;
  standard: NutritionStandardId;
  facilityName: string;
}

export interface CurrencyMeta {
  code: Currency;
  symbol: string;
  labelEs: string;
  labelEn: string;
  defaultDecimals: number;
  region: string;
}

export const CURRENCY_META: Record<Currency, CurrencyMeta> = {
  PYG: { code: 'PYG', symbol: 'Gs', labelEs: 'Guaraní paraguayo', labelEn: 'Paraguayan Guaraní', defaultDecimals: 0, region: 'Paraguay' },
  USD: { code: 'USD', symbol: 'US$', labelEs: 'Dólar estadounidense', labelEn: 'US Dollar', defaultDecimals: 3, region: 'International' },
  BRL: { code: 'BRL', symbol: 'R$', labelEs: 'Real brasileño', labelEn: 'Brazilian Real', defaultDecimals: 2, region: 'Brazil' },
  EUR: { code: 'EUR', symbol: '€', labelEs: 'Euro', labelEn: 'Euro', defaultDecimals: 3, region: 'Europe' },
  ARS: { code: 'ARS', symbol: 'AR$', labelEs: 'Peso argentino', labelEn: 'Argentine Peso', defaultDecimals: 1, region: 'Argentina' },
};

export const CURRENCY_LIST: Currency[] = ['PYG', 'USD', 'BRL', 'EUR', 'ARS'];

export const DEFAULT_FX_RATES_PYG: Record<Currency, number> = {
  PYG: 1,
  USD: 7800,
  BRL: 1380,
  EUR: 8450,
  ARS: 7.4,
};

export interface NutritionStandardMeta {
  id: NutritionStandardId;
  label: string;
  shortLabel: string;
  regionEs: string;
  regionEn: string;
  recommendedEnergy: EnergyUnit;
  descriptionEs: string;
  descriptionEn: string;
}

export const NUTRITION_STANDARDS: NutritionStandardMeta[] = [
  {
    id: 'rostagno_2024',
    label: 'Rostagno 2024 (Tablas Brasileñas)',
    shortLabel: 'Rostagno 2024',
    regionEs: 'LatAm / Paraguay / Brasil',
    regionEn: 'LatAm / Paraguay / Brazil',
    recommendedEnergy: 'kcal',
    descriptionEs: 'Matriz base verificada para aves y porcinos (EM, AA digestibles, dEB y fitasa).',
    descriptionEn: 'Verified baseline matrix for poultry and swine (ME, SID AA, dEB, and phytase).',
  },
  {
    id: 'brcorte_2023',
    label: 'BR-CORTE 2023 (Rumiantes tropicales)',
    shortLabel: 'BR-CORTE 2023',
    regionEs: 'Paraguay / Brasil / Trópico',
    regionEn: 'Paraguay / Brazil / Tropics',
    recommendedEnergy: 'Mcal',
    descriptionEs: 'Ecuaciones verificadas de consumo (CMS), PDR/PNDR, FDN y ganancia de peso en base MS.',
    descriptionEn: 'Verified tropical cattle intake (DMI), RDP/RUP, NDF, and ADG equations on a DM basis.',
  },
  {
    id: 'nasem_nrc',
    label: 'NASEM / NRC (Ref. Norteamérica)',
    shortLabel: 'NASEM / NRC',
    regionEs: 'EE. UU. / Canadá / Global',
    regionEn: 'USA / Canada / Global',
    recommendedEnergy: 'Mcal',
    descriptionEs: 'Marco de visualización y reportes en Mcal/kg y unidades imperiales opcionales sobre matrices verificadas.',
    descriptionEn: 'Reporting framework using Mcal/kg and optional imperial units over verified baseline matrices.',
  },
  {
    id: 'cvb_eu',
    label: 'CVB (Ref. Países Bajos / UE)',
    shortLabel: 'CVB / EU',
    regionEs: 'Europa Occidental',
    regionEn: 'Western Europe',
    recommendedEnergy: 'MJ',
    descriptionEs: 'Visualización técnica europea en MJ/kg (1 kcal = 4.184 kJ) y exportación bilingüe.',
    descriptionEn: 'European technical energy display in MJ/kg (1 kcal = 4.184 kJ) with bilingual export sheets.',
  },
  {
    id: 'inra_fr',
    label: 'INRA (Ref. Francia / UE)',
    shortLabel: 'INRA / FR',
    regionEs: 'Europa / África / Global',
    regionEn: 'Europe / Africa / Global',
    recommendedEnergy: 'MJ',
    descriptionEs: 'Referencia de reporte en MJ/kg con énfasis en proteína metabolizable y balance mineral.',
    descriptionEn: 'Reporting profile in MJ/kg highlighting metabolizable protein and mineral balance.',
  },
];

export const DEFAULT_PREFERENCES: AppPreferences = {
  language: 'es',
  theme: 'dark',
  currency: 'PYG',
  fxRatesPYG: { ...DEFAULT_FX_RATES_PYG },
  unitSystem: 'metric',
  energyUnit: 'kcal',
  standard: 'rostagno_2024',
  facilityName: 'AgroFeed Studio',
};

const PREFS_KEY = 'agrofeed_preferences_v3';

export function loadPreferences(): AppPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES, fxRatesPYG: { ...DEFAULT_FX_RATES_PYG } };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES, fxRatesPYG: { ...DEFAULT_FX_RATES_PYG } };
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      language: parsed.language === 'en' ? 'en' : 'es',
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      currency: CURRENCY_LIST.includes(parsed.currency as Currency) ? (parsed.currency as Currency) : 'PYG',
      fxRatesPYG: {
        ...DEFAULT_FX_RATES_PYG,
        ...(parsed.fxRatesPYG ?? {}),
        PYG: 1,
      },
      unitSystem: parsed.unitSystem === 'imperial' ? 'imperial' : 'metric',
      energyUnit: parsed.energyUnit === 'Mcal' || parsed.energyUnit === 'MJ' ? parsed.energyUnit : 'kcal',
      standard: NUTRITION_STANDARDS.some((s) => s.id === parsed.standard)
        ? (parsed.standard as NutritionStandardId)
        : 'rostagno_2024',
      facilityName: typeof parsed.facilityName === 'string' && parsed.facilityName.trim()
        ? parsed.facilityName.trim()
        : 'AgroFeed Studio',
    };
  } catch {
    return { ...DEFAULT_PREFERENCES, fxRatesPYG: { ...DEFAULT_FX_RATES_PYG } };
  }
}

export function savePreferences(prefs: AppPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, fxRatesPYG: { ...prefs.fxRatesPYG, PYG: 1 } }));
  } catch {
    // ignore storage quota errors
  }
}

export function getRateForCurrency(
  currency: Currency,
  fxRatesPYG?: Partial<Record<Currency, number>>,
  legacyUsdRate = DEFAULT_FX_RATES_PYG.USD
): number {
  if (currency === 'PYG') return 1;
  const fromMap = fxRatesPYG?.[currency];
  if (typeof fromMap === 'number' && Number.isFinite(fromMap) && fromMap > 0) return fromMap;
  if (currency === 'USD' && legacyUsdRate > 0) return legacyUsdRate;
  return DEFAULT_FX_RATES_PYG[currency];
}

export function convertFromPYG(
  amountPYG: number,
  currency: Currency,
  fxRatesPYG?: Partial<Record<Currency, number>>,
  legacyUsdRate = DEFAULT_FX_RATES_PYG.USD
): number {
  return amountPYG / Math.max(getRateForCurrency(currency, fxRatesPYG, legacyUsdRate), 0.0001);
}

export function formatMoneyIntl(
  amountPYG: number | null | undefined,
  currency: Currency,
  fxRatesPYG?: Partial<Record<Currency, number>>,
  decimals?: number,
  lang: Language = 'es',
  legacyUsdRate = DEFAULT_FX_RATES_PYG.USD
): string {
  if (amountPYG == null || !Number.isFinite(amountPYG)) return '—';
  const meta = CURRENCY_META[currency];
  const val = convertFromPYG(amountPYG, currency, fxRatesPYG, legacyUsdRate);
  const d = decimals ?? meta.defaultDecimals;
  const locale = lang === 'en' ? 'en-US' : 'es-PY';
  const formatted = val.toLocaleString(locale, {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  return `${meta.symbol} ${formatted}`;
}

export function convertEnergyFromKcal(kcalPerKg: number, unit: EnergyUnit): number {
  if (unit === 'Mcal') return kcalPerKg / 1000;
  if (unit === 'MJ') return kcalPerKg * 0.004184;
  return kcalPerKg;
}

export function formatEnergy(kcalPerKg: number | null | undefined, unit: EnergyUnit): string {
  if (kcalPerKg == null || !Number.isFinite(kcalPerKg)) return '—';
  const v = convertEnergyFromKcal(kcalPerKg, unit);
  if (unit === 'kcal') return `${Math.round(v)} kcal/kg`;
  if (unit === 'Mcal') return `${v.toFixed(2)} Mcal/kg`;
  return `${v.toFixed(2)} MJ/kg`;
}

export const KG_TO_LB = 2.2046226218;
export const METRIC_TON_TO_SHORT_TON = 1.1023113109;

export function formatWeightFromKg(kg: number, system: UnitSystem, decimals = 2): string {
  if (system === 'imperial') {
    return `${(kg * KG_TO_LB).toFixed(decimals)} lb`;
  }
  return `${kg.toFixed(decimals)} kg`;
}

export function formatTempFromC(c: number, system: UnitSystem): string {
  if (system === 'imperial') {
    return `${((c * 9) / 5 + 32).toFixed(1)} °F`;
  }
  return `${c.toFixed(1)} °C`;
}

export function weightUnitLabel(system: UnitSystem): string {
  return system === 'imperial' ? 'lb' : 'kg';
}

export function tonUnitLabel(system: UnitSystem): string {
  return system === 'imperial' ? 'short t' : 't';
}
