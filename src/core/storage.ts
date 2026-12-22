import { BASE_INGREDIENTS, REFERENCE_PRICES_PYG } from '../data';
import type { Ingredient, SavedScenario } from '../domain/types';

const KEYS = {
  ingredientsOverrides: 'agrofeed.studio.ingOverrides.v1',
  customIngredients: 'agrofeed.studio.customIngs.v1',
  prices: 'agrofeed.studio.prices.v1',
  scenarios: 'agrofeed.studio.scenarios.v1',
  stockTons: 'agrofeed.studio.stockTons.v1',
};

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function loadMergedCatalog(): {
  catalog: Ingredient[];
  editedIds: Set<string>;
} {
  const editedIds = new Set<string>();
  let overrides: Record<string, Partial<Ingredient>> = {};
  let custom: Ingredient[] = [];

  if (canUseStorage()) {
    try {
      overrides = JSON.parse(window.localStorage.getItem(KEYS.ingredientsOverrides) || '{}');
    } catch {
      overrides = {};
    }
    try {
      custom = JSON.parse(window.localStorage.getItem(KEYS.customIngredients) || '[]');
    } catch {
      custom = [];
    }
  }

  const base = BASE_INGREDIENTS.map((ing) => {
    const ov = overrides[ing.id];
    if (!ov) return ing;
    editedIds.add(ing.id);
    return {
      ...ing,
      ...ov,
      composition: { ...ing.composition, ...(ov.composition ?? {}) },
      energy: { ...ing.energy, ...(ov.energy ?? {}) },
      minerals: { ...ing.minerals, ...(ov.minerals ?? {}) },
      aminoAcids: { ...ing.aminoAcids, ...(ov.aminoAcids ?? {}) },
    };
  });

  const safeCustom = Array.isArray(custom) ? custom.map((c) => ({ ...c, isCustom: true })) : [];
  safeCustom.forEach((c) => editedIds.add(c.id));

  return { catalog: [...safeCustom, ...base], editedIds };
}

export function saveIngredientOverride(ing: Ingredient): void {
  if (!canUseStorage()) return;
  if (ing.isCustom) {
    const existing: Ingredient[] = JSON.parse(window.localStorage.getItem(KEYS.customIngredients) || '[]');
    const idx = existing.findIndex((x) => x.id === ing.id);
    if (idx >= 0) existing[idx] = ing;
    else existing.unshift(ing);
    window.localStorage.setItem(KEYS.customIngredients, JSON.stringify(existing));
    return;
  }
  const overrides: Record<string, Ingredient> = JSON.parse(
    window.localStorage.getItem(KEYS.ingredientsOverrides) || '{}'
  );
  overrides[ing.id] = ing;
  window.localStorage.setItem(KEYS.ingredientsOverrides, JSON.stringify(overrides));
}

export function resetIngredientOverride(id: string): void {
  if (!canUseStorage()) return;
  const overrides: Record<string, Ingredient> = JSON.parse(
    window.localStorage.getItem(KEYS.ingredientsOverrides) || '{}'
  );
  delete overrides[id];
  window.localStorage.setItem(KEYS.ingredientsOverrides, JSON.stringify(overrides));

  const custom: Ingredient[] = JSON.parse(window.localStorage.getItem(KEYS.customIngredients) || '[]');
  const nextCustom = custom.filter((c) => c.id !== id);
  if (nextCustom.length !== custom.length) {
    window.localStorage.setItem(KEYS.customIngredients, JSON.stringify(nextCustom));
  }
}

export function loadPrices(): Record<string, number> {
  const base = { ...REFERENCE_PRICES_PYG };
  if (!canUseStorage()) return base;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEYS.prices) || '{}');
    for (const [k, v] of Object.entries(saved)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) base[k] = v;
    }
  } catch {
    // ignore corrupt storage
  }
  return base;
}

export function savePrices(prices: Record<string, number>): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(KEYS.prices, JSON.stringify(prices));
}

export function loadScenarios(): SavedScenario[] {
  if (!canUseStorage()) return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEYS.scenarios) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveScenarios(scenarios: SavedScenario[]): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(KEYS.scenarios, JSON.stringify(scenarios));
}

export function loadStockTons(): Record<string, number> {
  if (!canUseStorage()) return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEYS.stockTons) || '{}');
    const clean: Record<string, number> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveStockTons(stock: Record<string, number>): void {
  if (!canUseStorage()) return;
  window.localStorage.setItem(KEYS.stockTons, JSON.stringify(stock));
}

export function buildBackupPayload(): string {
  let customIngredients: Ingredient[] = [];
  let ingredientOverrides: Record<string, Partial<Ingredient>> = {};
  let prices: Record<string, number> = { ...REFERENCE_PRICES_PYG };
  let scenarios: SavedScenario[] = [];

  if (canUseStorage()) {
    try {
      customIngredients = JSON.parse(window.localStorage.getItem(KEYS.customIngredients) || '[]');
    } catch {
      customIngredients = [];
    }
    try {
      ingredientOverrides = JSON.parse(window.localStorage.getItem(KEYS.ingredientsOverrides) || '{}');
    } catch {
      ingredientOverrides = {};
    }
    prices = loadPrices();
    scenarios = loadScenarios();
  }

  return JSON.stringify(
    {
      app: 'AgroFeed Studio',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      customIngredients: Array.isArray(customIngredients) ? customIngredients : [],
      ingredientOverrides: ingredientOverrides && typeof ingredientOverrides === 'object' ? ingredientOverrides : {},
      prices,
      stockTons: loadStockTons(),
      scenarios: Array.isArray(scenarios) ? scenarios : [],
    },
    null,
    2
  );
}

export function restoreFromBackupPayload(rawJson: string): {
  ok: boolean;
  message: string;
  counts?: { custom: number; overrides: number; prices: number; scenarios: number };
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, message: 'El archivo no es un JSON válido.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, message: 'Estructura de respaldo inválida.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.app !== 'AgroFeed Studio') {
    return { ok: false, message: 'El archivo no corresponde a un respaldo de AgroFeed Studio.' };
  }

  const custom = Array.isArray(obj.customIngredients) ? (obj.customIngredients as Ingredient[]) : [];
  const overrides =
    obj.ingredientOverrides && typeof obj.ingredientOverrides === 'object' && !Array.isArray(obj.ingredientOverrides)
      ? (obj.ingredientOverrides as Record<string, Partial<Ingredient>>)
      : {};
  const prices =
    obj.prices && typeof obj.prices === 'object' && !Array.isArray(obj.prices)
      ? (obj.prices as Record<string, number>)
      : {};
  const scenarios = Array.isArray(obj.scenarios) ? (obj.scenarios as SavedScenario[]) : [];
  const stockTons =
    obj.stockTons && typeof obj.stockTons === 'object' && !Array.isArray(obj.stockTons)
      ? (obj.stockTons as Record<string, number>)
      : {};

  if (canUseStorage()) {
    window.localStorage.setItem(KEYS.customIngredients, JSON.stringify(custom));
    window.localStorage.setItem(KEYS.ingredientsOverrides, JSON.stringify(overrides));
    savePrices(prices);
    saveStockTons(stockTons);
    saveScenarios(scenarios);
  }

  return {
    ok: true,
    message: `Respaldo restaurado: ${custom.length} propios, ${Object.keys(overrides).length} editados, ${scenarios.length} escenarios.`,
    counts: {
      custom: custom.length,
      overrides: Object.keys(overrides).length,
      prices: Object.keys(prices).length,
      scenarios: scenarios.length,
    },
  };
}
