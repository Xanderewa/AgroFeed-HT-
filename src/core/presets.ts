import { DEFAULT_PYG_PER_USD, PRESET_RECIPES, REFERENCE_PRICES_PYG } from '../data';
import type { FormulationConfig, RecipePreset } from '../domain/types';

export function buildConfigFromPreset(
  preset: RecipePreset,
  prices: Record<string, number> = REFERENCE_PRICES_PYG
): FormulationConfig {
  const sp = preset.config.species;
  return {
    species: sp,
    category: preset.config.category,
    phase: preset.config.phase,
    sex: preset.config.sex ?? (sp === 'vacunos' ? 'Macho entero' : 'Mixto'),
    performance: preset.config.performance ?? 'superior',
    system: preset.config.system ?? 'Confinamiento',
    weight: sp === 'vacunos' ? (preset.config.category === 'vacas_lactantes' ? 550 : preset.config.phase === 'recria' ? 280 : 480) : 2.5,
    gmd: sp === 'vacunos' ? (preset.config.phase === 'recria' ? 0.7 : 1.3) : 0.08,
    lactWeek: 10,
    milkProd: 20,
    ambientTemp: null,
    currency: 'PYG',
    exchangeRate: DEFAULT_PYG_PER_USD,
    priceUnit: 'kg',
    basis: sp === 'vacunos' ? 'MS' : 'MN',
    activeIngredientIds: [...preset.ingredientes],
    prices: { ...REFERENCE_PRICES_PYG, ...prices },
    restrictions: {},
    nutrientTargets: {},
    fixedValues:
      sp === 'vacunos'
        ? []
        : [
            {
              id: 'fv_premix_default',
              name: sp === 'aves' ? 'Premix vitamínico-mineral aves' : 'Premix vitamínico-mineral cerdos',
              type: 'premix',
              pct: 0.4,
              price: 18500,
            },
          ],
    idealProteinActive: false,
    debTarget: null,
    enforceRecommendationLimits: false,
    energyBasis: 'EM',
  };
}

export function getDefaultPreset(species: 'aves' | 'cerdos' | 'vacunos'): RecipePreset {
  if (species === 'cerdos') return PRESET_RECIPES.find((r) => r.id === 'cerdo_crecimiento') ?? PRESET_RECIPES[0];
  if (species === 'vacunos') return PRESET_RECIPES.find((r) => r.id === 'vac_terminacion_corral') ?? PRESET_RECIPES[0];
  return PRESET_RECIPES.find((r) => r.id === 'broiler_inicial') ?? PRESET_RECIPES[0];
}
