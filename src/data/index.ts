import ingredientsRaw from './ingredients.raw.json';
import pricesRaw from './prices-py.json';
import recipesRaw from './recipes.json';
import requirementsRaw from './requirements.json';
import nutrientsRaw from './nutrients.json';
import enzymesRaw from './enzymes.json';
import type { EnzymeMatrixDef, EnzymeType, Ingredient, RecipePreset } from '../domain/types';

export const APP_ICON_URL = '/src/assets/images/app_icon_agrofeed_1797953703267.jpg';
export const HERO_STUDIO_URL = '/src/assets/images/hero_precision_plant_1797959464812.jpg';
export const SPECIES_IMAGES = {
  aves: '/src/assets/images/species_poultry_pro_1797959465937.jpg',
  codornices: '/src/assets/images/species_poultry_pro_1797959465937.jpg',
  cerdos: '/src/assets/images/species_swine_pro_1797959465567.jpg',
  vacunos: '/src/assets/images/species_cattle_pro_1797959467301.jpg',
} as const;

export const DEFAULT_PYG_PER_USD = 7800;

export const CATEGORY_LABELS: Record<string, string> = {
  energetico: 'Energéticos',
  proteico_veg: 'Proteicos vegetales',
  proteico_anim: 'Proteicos animales',
  grasa: 'Grasas y aceites',
  mineral: 'Minerales',
  lacteo: 'Lácteos',
  levadura: 'Levaduras',
  aa: 'Aminoácidos',
  forraj: 'Forrajes y silos',
  aditivo: 'Aditivos',
};

export const CATEGORY_COLORS: Record<string, string> = {
  energetico: '#C9A24B',   // warm maize gold
  proteico_veg: '#9B7B56', // toasted soy tan
  proteico_anim: '#6D5446',// warm umber
  grasa: '#D4B96A',        // pale oil amber
  mineral: '#A3A8A4',      // cool stone gray
  lacteo: '#E6E1D3',       // cream ivory
  levadura: '#B6895B',     // malt ochre
  aa: '#4F7A68',           // muted laboratory sage
  forraj: '#5B7453',       // deep olive alfalfa
  aditivo: '#4E5D66',      // brushed slate
};

export const BASE_INGREDIENTS: Ingredient[] = (ingredientsRaw as { ingredients: Ingredient[] }).ingredients;
export const REFERENCE_PRICES_PYG: Record<string, number> = pricesRaw as Record<string, number>;
export const REQUIREMENTS_TABLE = requirementsRaw as Record<string, unknown>;
export const ENZYME_MATRIX = enzymesRaw as Record<EnzymeType, EnzymeMatrixDef>;

export interface NutrientMeta {
  label: string;
  unit: string;
  mandatory?: boolean;
  decimals: number;
  key: string;
  hasMax?: boolean;
  ingredientField?: Record<string, [string, string]>;
}

export const NUTRIENT_CATALOG = nutrientsRaw as unknown as Record<string, NutrientMeta>;

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/^¿Por qué funciona esta receta\?\s*/i, '')
    .replace(/^¿Por qué esta combinación\?\s*/i, '')
    .trim();
}

export const PRESET_RECIPES: RecipePreset[] = Object.values(
  recipesRaw as unknown as Record<string, {
    id: string;
    nombre: string;
    grupo: 'aves' | 'codornices' | 'cerdos' | 'vacunos';
    descripcion: string;
    notaDidactica?: string;
    color?: string;
    config: {
      species: 'aves' | 'cerdos' | 'vacunos';
      category: string;
      phase: string;
      sex?: string | null;
      performance?: string | null;
      system?: string | null;
    };
    ingredientes: string[];
  }>
).map((r) => ({
  id: r.id,
  nombre: r.nombre,
  grupo: r.grupo,
  descripcion: r.descripcion,
  nota: stripHtml(r.notaDidactica ?? ''),
  color: r.color ?? '#1d4d3c',
  config: {
    species: r.config.species,
    category: r.config.category,
    phase: r.config.phase,
    sex: r.config.sex ?? undefined,
    performance: r.config.performance ?? undefined,
    system: r.config.system ?? undefined,
  },
  ingredientes: r.ingredientes,
}));

export function getIngredientById(id: string, catalog: Ingredient[] = BASE_INGREDIENTS): Ingredient | undefined {
  return catalog.find((i) => i.id === id);
}

/** Format a number in PYG/USD/BRL/EUR/ARS safely using tabular conventions */
export function formatMoney(
  amountPYG: number | null | undefined,
  currency: 'PYG' | 'USD' | 'BRL' | 'EUR' | 'ARS',
  exchangeRate = DEFAULT_PYG_PER_USD,
  decimals?: number
): string {
  if (amountPYG == null || !Number.isFinite(amountPYG)) return '—';
  const rates: Record<string, number> = { PYG: 1, USD: exchangeRate, BRL: 1380, EUR: 8450, ARS: 7.4 };
  const symbols: Record<string, string> = { PYG: 'Gs', USD: 'US$', BRL: 'R$', EUR: '€', ARS: 'AR$' };
  const defDec: Record<string, number> = { PYG: 0, USD: 2, BRL: 2, EUR: 2, ARS: 1 };
  const rate = Math.max(rates[currency] ?? 1, 0.0001);
  const val = amountPYG / rate;
  const d = decimals ?? defDec[currency] ?? 2;
  return `${symbols[currency] ?? currency} ${val.toLocaleString('es-PY', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;
}

export function isIngredientRelevantForSpecies(ing: Ingredient, species: 'aves' | 'cerdos' | 'vacunos'): boolean {
  if (species === 'vacunos') {
    return Boolean(
      ing.forRuminants ||
      ing.category === 'forraj' ||
      ing.category === 'mineral' ||
      ing.category === 'aditivo' ||
      ing.id.endsWith('_rum')
    );
  }
  return !ing.forRuminants && ing.category !== 'forraj' && !ing.id.startsWith('rum_');
}

export const SPECIES_OPTIONS = [
  { id: 'aves' as const, label: 'Aves', subtitle: 'Broilers, ponedoras, reproductoras y codornices' },
  { id: 'cerdos' as const, label: 'Cerdos', subtitle: 'Lechones, crecimiento, terminación y cerdas' },
  { id: 'vacunos' as const, label: 'Vacunos', subtitle: 'Confinamiento, pastoreo, vacas lecheras y terneros' },
];
