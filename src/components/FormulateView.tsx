import { useMemo, useState } from 'react';
import { Download, FileText, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  CATEGORY_COLORS,
  ENZYME_MATRIX,
  PRESET_RECIPES,
  SPECIES_OPTIONS,
  formatMoney,
  isIngredientRelevantForSpecies,
} from '../data';
import { calculateEconomics } from '../core/analytics';
import { getCategoriesForSpecies, getPhasesForCategory } from '../core/requirements';
import { buildFormulaCSV, buildFormulaJSON, downloadTextFile, exportFormulaPDF } from '../io/exporters';
import type {
  EnzymeType,
  FixedValueItem,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Species,
} from '../domain/types';
import { CostBreakdownChart, NutrientBalanceChart } from './Charts';
import BatchOrderPanel from './BatchOrderPanel';
import FieldToolsPanel from './FieldToolsPanel';
import Lab3DPanel from './Lab3DPanel';
import RationStudio3D, { type StudioViewMode } from './RationStudio3D';
import SensitivityPanel from './SensitivityPanel';

interface FormulateViewProps {
  config: FormulationConfig;
  result: FormulationResult;
  catalog: Ingredient[];
  stockTons?: Record<string, number>;
  onChangeConfig: (next: FormulationConfig) => void;
  onChangeSpecies: (species: Species) => void;
  onPriceChange: (id: string, pricePYG: number) => void;
  onFormulateNow: () => void;
  onSaveScenario: (nombre: string) => void;
  onEditIngredient: (id: string) => void;
}

export default function FormulateView({
  config,
  result,
  catalog,
  stockTons = {},
  onChangeConfig,
  onChangeSpecies,
  onPriceChange,
  onFormulateNow,
  onSaveScenario,
  onEditIngredient,
}: FormulateViewProps) {
  const [rightTab, setRightTab] = useState<'formula' | 'nutrientes' | 'sensibilidad' | 'batida' | 'lab3d' | 'campo' | 'economia'>('formula');
  const [addIngQuery, setAddIngQuery] = useState('');
  const [showAddIng, setShowAddIng] = useState(false);
  const [showSaveBox, setShowSaveBox] = useState(false);
  const [scenarioName, setScenarioName] = useState('');
  const [studioMode, setStudioMode] = useState<StudioViewMode>('mezcla');
  const [selected3dId, setSelected3dId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Economics state
  const [econIntake, setEconIntake] = useState(config.species === 'vacunos' ? 10 : config.species === 'cerdos' ? 2.4 : 0.12);
  const [econGain, setEconGain] = useState(config.species === 'vacunos' ? 1.3 : config.species === 'cerdos' ? 0.85 : 0.065);
  const [econSale, setEconSale] = useState(config.species === 'vacunos' ? 18500 : config.species === 'cerdos' ? 13500 : 12800);
  const [econHead, setEconHead] = useState(config.species === 'aves' ? 5000 : 100);
  const [econDays, setEconDays] = useState(config.species === 'aves' ? 42 : config.species === 'cerdos' ? 90 : 120);

  const categories = useMemo(() => getCategoriesForSpecies(config.species), [config.species]);
  const phases = useMemo(() => getPhasesForCategory(config.species, config.category), [config.species, config.category]);

  const activeSet = useMemo(() => new Set(config.activeIngredientIds), [config.activeIngredientIds]);
  const availableToAdd = useMemo(() => {
    const q = addIngQuery.trim().toLowerCase();
    return catalog
      .filter((i) => !activeSet.has(i.id))
      .filter((i) => isIngredientRelevantForSpecies(i, config.species) || q.length >= 2)
      .filter((i) => !q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q))
      .slice(0, 24);
  }, [catalog, activeSet, config.species, addIngQuery]);

  const econMode =
    config.category === 'ponedoras'
      ? 'huevos'
      : config.category === 'vacas_lactantes'
      ? 'leche'
      : 'carne';

  const econResult = useMemo(
    () =>
      calculateEconomics({
        species: config.species,
        mode: econMode,
        costPerKgPYG: result.costPerKgBasisPYG,
        dailyIntakeKg: econIntake,
        dailyGainKg: econGain,
        eggsPerDay: econMode === 'huevos' ? 0.9 : undefined,
        milkLitersDay: econMode === 'leche' ? config.milkProd : undefined,
        salePricePerUnitPYG: econSale,
        headCount: econHead,
        days: econDays,
      }),
    [config.species, config.milkProd, econMode, result.costPerKgBasisPYG, econIntake, econGain, econSale, econHead, econDays]
  );

  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const handleAddFixed = (type: FixedValueItem['type']) => {
    const id = `fv_${Date.now()}`;
    const item: FixedValueItem =
      type === 'fitasa'
        ? { id, name: 'Fitasa 500 FTU/kg', type: 'fitasa', pct: 0.01, price: 45000, fitasaFtu: 500 }
        : type === 'enzima'
        ? {
            id,
            name: ENZYME_MATRIX.xilanasa.label,
            type: 'enzima',
            pct: ENZYME_MATRIX.xilanasa.pct,
            price: 38000,
            enzima: 'xilanasa',
            matrix: { ...(config.species === 'cerdos' ? ENZYME_MATRIX.xilanasa.cerdos : ENZYME_MATRIX.xilanasa.aves) },
          }
        : { id, name: 'Premix vitamínico-mineral', type: 'premix', pct: 0.4, price: 18500 };
    onChangeConfig({ ...config, fixedValues: [...config.fixedValues, item] });
  };

  const updateFixed = (idx: number, patch: Partial<FixedValueItem>) => {
    const next = [...config.fixedValues];
    next[idx] = { ...next[idx], ...patch };
    onChangeConfig({ ...config, fixedValues: next });
  };

  const removeFixed = (idx: number) => {
    onChangeConfig({ ...config, fixedValues: config.fixedValues.filter((_, i) => i !== idx) });
  };

  const toggleIngredient = (id: string) => {
    const exists = config.activeIngredientIds.includes(id);
    const next = exists
      ? config.activeIngredientIds.filter((x) => x !== id)
      : [...config.activeIngredientIds, id];
    onChangeConfig({ ...config, activeIngredientIds: next });
  };

  const labelCls = 'text-xs font-medium text-[var(--color-ink-muted)] block mb-1';
  const inputCls =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25 focus:border-[var(--color-accent)]';

  const cur = config.currency;
  const ex = config.exchangeRate;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12">
      {/* Species segmented switcher + currency */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[var(--color-hairline)]">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface-muted)]" role="tablist" aria-label="Especie">
          {SPECIES_OPTIONS.map((sp) => (
            <button
              key={sp.id}
              type="button"
              role="tab"
              aria-selected={config.species === sp.id}
              onClick={() => onChangeSpecies(sp.id)}
              className={`min-h-[40px] px-4 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                config.species === sp.id
                  ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                  : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {sp.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--color-surface-muted)]">
            {(['PYG', 'USD'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onChangeConfig({ ...config, currency: c })}
                className={`min-h-[34px] px-3 text-xs font-medium rounded-md whitespace-nowrap ${
                  config.currency === c ? 'bg-[var(--color-surface)] text-[var(--color-ink)]' : 'text-[var(--color-ink-muted)]'
                }`}
              >
                {c === 'PYG' ? 'Gs (PYG)' : 'USD'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setScenarioName(`${SPECIES_OPTIONS.find((s) => s.id === config.species)?.label} · ${config.phase}`);
              setShowSaveBox(true);
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            Guardar
          </button>

          <button
            type="button"
            onClick={onFormulateNow}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-lg bg-[var(--color-accent)] text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
          >
            Formular ración
          </button>
        </div>
      </div>

      {showSaveBox && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!scenarioName.trim()) return;
            onSaveScenario(scenarioName.trim());
            setShowSaveBox(false);
            flash(`Escenario "${scenarioName.trim()}" guardado`);
          }}
          className="mt-4 flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-hairline)]"
        >
          <input
            type="text"
            value={scenarioName}
            onChange={(e) => setScenarioName(e.target.value)}
            placeholder="Nombre del escenario"
            className="flex-1 min-w-[200px] h-10 px-3 rounded-lg border border-[var(--color-hairline)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25"
            autoFocus
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-lg bg-[var(--color-accent)] text-white text-sm font-medium"
          >
            Confirmar guardado
          </button>
          <button
            type="button"
            onClick={() => setShowSaveBox(false)}
            className="min-h-[40px] px-3 rounded-lg text-sm text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)]"
          >
            Cancelar
          </button>
        </form>
      )}

      {feedback && (
        <div role="status" className="mt-4 px-4 py-2.5 rounded-lg bg-[var(--color-ink)] text-white text-sm">
          {feedback}
        </div>
      )}

      {/* Main 2-column workspace */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT: Formulation Parameters & Ingredients */}
        <section className="lg:col-span-5 space-y-6">
          {/* Category / Phase / Biometrics */}
          <div className="space-y-4">
            <h2 className="text-base font-semibold text-[var(--color-ink)] flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[var(--color-ink-muted)]" />
              Parámetros nutricionales
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className={labelCls}>Categoría</span>
                <select
                  value={config.category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    const nextPhases = getPhasesForCategory(config.species, nextCat);
                    onChangeConfig({ ...config, category: nextCat, phase: nextPhases[0]?.id ?? '' });
                  }}
                  className={inputCls}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className={labelCls}>Fase</span>
                <select
                  value={config.phase}
                  onChange={(e) => onChangeConfig({ ...config, phase: e.target.value })}
                  className={inputCls}
                >
                  {phases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              {config.species === 'aves' && config.category === 'broilers' && (
                <label className="block">
                  <span className={labelCls}>Sexo</span>
                  <select
                    value={config.sex}
                    onChange={(e) => onChangeConfig({ ...config, sex: e.target.value })}
                    className={inputCls}
                  >
                    <option value="Mixto">Mixto</option>
                    <option value="Macho">Macho</option>
                    <option value="Hembra">Hembra</option>
                  </select>
                </label>
              )}

              {config.species !== 'vacunos' && (
                <label className="block">
                  <span className={labelCls}>Desempeño</span>
                  <select
                    value={config.performance}
                    onChange={(e) => onChangeConfig({ ...config, performance: e.target.value })}
                    className={inputCls}
                  >
                    <option value="superior">Superior</option>
                    <option value="medio">Medio</option>
                  </select>
                </label>
              )}

              {config.species !== 'vacunos' && (
                <>
                  <label className="block">
                    <span className={labelCls}>Temp. ambiente (°C, opcional)</span>
                    <input
                      type="number"
                      placeholder="22 (neutro)"
                      value={config.ambientTemp ?? ''}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          ambientTemp: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </label>
                  <label className="block">
                    <span className={labelCls}>dEB objetivo (mEq/kg, opcional)</span>
                    <input
                      type="number"
                      placeholder="220 (±40)"
                      value={config.debTarget ?? ''}
                      onChange={(e) =>
                        onChangeConfig({
                          ...config,
                          debTarget: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </label>
                </>
              )}

              {config.species === 'vacunos' && (
                <>
                  <label className="block">
                    <span className={labelCls}>Peso vivo (kg)</span>
                    <input
                      type="number"
                      min={80}
                      max={900}
                      value={config.weight}
                      onChange={(e) => onChangeConfig({ ...config, weight: Number(e.target.value) || 400 })}
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </label>
                  {config.category === 'vacas_lactantes' ? (
                    <label className="block">
                      <span className={labelCls}>Producción de leche (L/d)</span>
                      <input
                        type="number"
                        min={5}
                        max={50}
                        step={0.5}
                        value={config.milkProd}
                        onChange={(e) => onChangeConfig({ ...config, milkProd: Number(e.target.value) || 20 })}
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </label>
                  ) : (
                    <label className="block">
                      <span className={labelCls}>GMD objetivo (kg/día)</span>
                      <input
                        type="number"
                        min={0.1}
                        max={2.2}
                        step={0.05}
                        value={config.gmd}
                        onChange={(e) => onChangeConfig({ ...config, gmd: Number(e.target.value) || 1.0 })}
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </label>
                  )}
                </>
              )}
            </div>

            {/* Technical constraint switches */}
            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs text-[var(--color-ink-muted)]">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(config.enforceRecommendationLimits)}
                  onChange={(e) =>
                    onChangeConfig({ ...config, enforceRecommendationLimits: e.target.checked })
                  }
                  className="w-4 h-4 accent-[var(--color-accent)]"
                />
                Topes de recomendación (tablas)
              </label>

              {config.species !== 'vacunos' && (
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={config.idealProteinActive}
                    onChange={(e) =>
                      onChangeConfig({ ...config, idealProteinActive: e.target.checked })
                    }
                    className="w-4 h-4 accent-[var(--color-accent)]"
                  />
                  Proteína ideal (AA/Lys)
                </label>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {PRESET_RECIPES.filter((r) => r.config.species === config.species).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() =>
                    onChangeConfig({
                      ...config,
                      category: r.config.category,
                      phase: r.config.phase,
                      sex: r.config.sex ?? config.sex,
                      performance: r.config.performance ?? config.performance,
                      system: r.config.system ?? config.system,
                      activeIngredientIds: [...r.ingredientes],
                    })
                  }
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:border-[var(--color-accent)] transition-colors"
                >
                  {r.nombre}
                </button>
              ))}
            </div>
          </div>

          {/* Active ingredients + inline price edit */}
          <div className="pt-5 border-t border-[var(--color-hairline)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--color-ink)]">
                Ingredientes activos ({config.activeIngredientIds.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowAddIng((v) => !v)}
                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg text-xs font-medium bg-[var(--color-surface-muted)] text-[var(--color-ink)] hover:bg-[var(--color-hairline)]"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar
              </button>
            </div>

            {showAddIng && (
              <div className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-2">
                <input
                  type="search"
                  value={addIngQuery}
                  onChange={(e) => setAddIngQuery(e.target.value)}
                  placeholder="Buscar ingrediente para sumar..."
                  className={inputCls}
                />
                <div className="max-h-48 overflow-y-auto divide-y divide-[var(--color-hairline)]">
                  {availableToAdd.map((ing) => (
                    <button
                      key={ing.id}
                      type="button"
                      onClick={() => {
                        toggleIngredient(ing.id);
                        setAddIngQuery('');
                      }}
                      className="w-full flex items-center justify-between gap-2 py-2 px-1 text-left text-sm hover:bg-[var(--color-surface-muted)] rounded"
                    >
                      <span className="truncate text-[var(--color-ink)]">{ing.name}</span>
                      <span className="text-xs font-mono tabular-nums text-[var(--color-ink-muted)] shrink-0">
                        + Sumar
                      </span>
                    </button>
                  ))}
                  {availableToAdd.length === 0 && (
                    <p className="text-xs text-[var(--color-ink-muted)] py-3">Sin coincidencias.</p>
                  )}
                </div>
              </div>
            )}

            <div className="divide-y divide-[var(--color-hairline)] border-y border-[var(--color-hairline)]">
              {config.activeIngredientIds.map((id) => {
                const ing = catalog.find((x) => x.id === id);
                if (!ing) return null;
                const pricePYG = config.prices[id] ?? 0;
                return (
                  <div key={id} className="flex items-center gap-2 py-2.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: CATEGORY_COLORS[ing.category] ?? '#999' }}
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      onClick={() => onEditIngredient(id)}
                      className="flex-1 min-w-0 text-left text-sm text-[var(--color-ink)] hover:text-[var(--color-accent)] truncate"
                      title="Editar nutrientes y precio"
                    >
                      {ing.name}
                    </button>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      aria-label={`Precio de ${ing.name} en guaraníes por kg`}
                      value={pricePYG}
                      onChange={(e) => onPriceChange(id, Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 h-8 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                    />
                    <button
                      type="button"
                      onClick={() => toggleIngredient(id)}
                      aria-label={`Quitar ${ing.name}`}
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md text-[var(--color-ink-muted)] hover:text-[#b43c32] hover:bg-[var(--color-surface-muted)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Fixed values, phytase & enzymes */}
          {config.species !== 'vacunos' && (
            <div className="pt-5 border-t border-[var(--color-hairline)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[var(--color-ink)]">Valores fijos y enzimas</h2>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAddFixed('premix')}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--color-surface-muted)] hover:bg-[var(--color-hairline)] text-[var(--color-ink)]"
                  >
                    + Premix
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddFixed('fitasa')}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--color-surface-muted)] hover:bg-[var(--color-hairline)] text-[var(--color-ink)]"
                  >
                    + Fitasa
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddFixed('enzima')}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--color-surface-muted)] hover:bg-[var(--color-hairline)] text-[var(--color-ink)]"
                  >
                    + Enzima
                  </button>
                </div>
              </div>

              {config.fixedValues.length === 0 ? (
                <p className="text-xs text-[var(--color-ink-muted)]">Sin aditivos fijos configurados.</p>
              ) : (
                <div className="space-y-2.5">
                  {config.fixedValues.map((fv, idx) => (
                    <div key={fv.id} className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={fv.name}
                          onChange={(e) => updateFixed(idx, { name: e.target.value })}
                          className="flex-1 h-8 px-2 text-sm rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)]"
                        />
                        <button
                          type="button"
                          onClick={() => removeFixed(idx)}
                          aria-label={`Eliminar ${fv.name}`}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded text-[var(--color-ink-muted)] hover:text-[#b43c32]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="block">
                          <span className="text-[11px] text-[var(--color-ink-muted)]">% inclusión</span>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            max={20}
                            value={fv.pct}
                            onChange={(e) => updateFixed(idx, { pct: parseFloat(e.target.value) || 0 })}
                            className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] font-mono text-xs tabular-nums"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] text-[var(--color-ink-muted)]">Precio ({cur}/kg)</span>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={fv.price}
                            onChange={(e) => updateFixed(idx, { price: parseFloat(e.target.value) || 0 })}
                            className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] font-mono text-xs tabular-nums"
                          />
                        </label>
                        {fv.type === 'fitasa' ? (
                          <label className="block">
                            <span className="text-[11px] text-[var(--color-ink-muted)]">Dosis FTU/kg</span>
                            <input
                              type="number"
                              step={100}
                              min={0}
                              max={2000}
                              value={fv.fitasaFtu ?? 500}
                              onChange={(e) => updateFixed(idx, { fitasaFtu: parseFloat(e.target.value) || 0 })}
                              className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] font-mono text-xs tabular-nums"
                            />
                          </label>
                        ) : fv.type === 'enzima' ? (
                          <label className="block">
                            <span className="text-[11px] text-[var(--color-ink-muted)]">Tipo</span>
                            <select
                              value={fv.enzima ?? 'xilanasa'}
                              onChange={(e) => {
                                const et = e.target.value as EnzymeType;
                                updateFixed(idx, {
                                  enzima: et,
                                  name: ENZYME_MATRIX[et].label,
                                  matrix: { ...(config.species === 'cerdos' ? ENZYME_MATRIX[et].cerdos : ENZYME_MATRIX[et].aves) },
                                });
                              }}
                              className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] text-xs"
                            >
                              <option value="xilanasa">Xilanasa</option>
                              <option value="carbohidrasa">Carbohidrasa</option>
                              <option value="proteasa">Proteasa</option>
                            </select>
                          </label>
                        ) : (
                          <div className="flex items-end pb-1 text-[11px] text-[var(--color-ink-muted)]">Fijo en mezcla</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* RIGHT: Live KPIs + Compact 3D Preview + Results Tabs */}
        <section className="lg:col-span-7 space-y-6">
          {/* KPI Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-5 pb-6 border-b border-[var(--color-hairline)]">
            <div className="min-w-0">
              <p className="text-xs text-[var(--color-ink-muted)]">Costo ({result.basis})</p>
              <p className="text-lg xl:text-xl font-semibold font-mono tabular-nums text-[var(--color-ink)] mt-1 whitespace-nowrap" data-testid="kpi-cost-kg">
                {result.feasible ? formatMoney(result.costPerKgBasisPYG, cur, ex) : '—'}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">por kg</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[var(--color-ink-muted)]">Costo por tonelada</p>
              <p className="text-lg xl:text-xl font-semibold font-mono tabular-nums text-[var(--color-ink)] mt-1 whitespace-nowrap">
                {result.feasible ? formatMoney(result.costPerTonBasisPYG, cur, ex, 0) : '—'}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">base {result.basis}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[var(--color-ink-muted)]">
                {result.species === 'vacunos' ? 'Costo MN (ofrecido)' : 'Balance nutricional'}
              </p>
              <p className="text-lg xl:text-xl font-semibold font-mono tabular-nums text-[var(--color-ink)] mt-1 whitespace-nowrap">
                {result.species === 'vacunos'
                  ? result.feasible
                    ? formatMoney(result.costPerKgMNPYG, cur, ex)
                    : '—'
                  : `${result.semaphore.ok}/${result.nutrients.length}`}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">
                {result.species === 'vacunos' ? 'por kg en comedero' : 'metas cumplidas'}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--color-ink-muted)]">Estado</p>
              <p className="text-lg font-semibold text-[var(--color-ink)] mt-1.5">
                {result.feasibilityLevel === 'factible'
                  ? 'Factible'
                  : result.feasibilityLevel === 'relajado'
                  ? 'Relajado'
                  : 'Inviable'}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">
                {result.species === 'vacunos' && result.cmsKgDay
                  ? `CMS ${result.cmsKgDay} kg/d`
                  : `${result.rows.length} componentes`}
              </p>
            </div>
          </div>

          {result.warnings.length > 0 && (
            <div className="px-4 py-3 rounded-xl bg-[var(--color-surface-muted)] text-xs text-[var(--color-ink)] space-y-1">
              {result.warnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
              {result.infeasibilityBlockers && result.infeasibilityBlockers.length > 0 && (
                <ul className="pt-2 mt-2 border-t border-[var(--color-hairline)] space-y-1 list-disc pl-4">
                  {result.infeasibilityBlockers.map((b) => (
                    <li key={b.id}>
                      <strong>{b.label}:</strong> {b.suggestion}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {result.alerts && result.alerts.length > 0 && (
            <div className="space-y-1.5">
              {result.alerts.map((a) => (
                <div
                  key={a.id}
                  className={`px-3.5 py-2.5 rounded-xl border text-xs ${
                    a.severity === 'bad'
                      ? 'bg-[#b43c32]/8 border-[#b43c32]/30 text-[#7d251e]'
                      : a.severity === 'warn'
                      ? 'bg-[#b79049]/10 border-[#b79049]/35 text-[#5d471f]'
                      : 'bg-[var(--color-surface-muted)] border-[var(--color-hairline)] text-[var(--color-ink-muted)]'
                  }`}
                >
                  <strong className="font-semibold">{a.title}:</strong> {a.detail}
                </div>
              ))}
            </div>
          )}

          {/* Compact interactive 3D Ration Breakdown */}
          {result.feasible && (
            <div className="relative h-[220px] sm:h-[260px] rounded-2xl overflow-hidden border border-[var(--color-hairline)] bg-[#ECEEE9]">
              <RationStudio3D
                rows={result.rows}
                viewMode={studioMode}
                selectedId={selected3dId}
                onSelectRow={setSelected3dId}
                compact
              />
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                <div className="flex gap-1 p-1 rounded-lg bg-white/95 border border-[var(--color-hairline)] pointer-events-auto">
                  {(['silos', 'mezcla', 'despiece', 'batida'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setStudioMode(m)}
                      className={`px-2 py-1 text-[11px] sm:text-xs font-medium rounded-md capitalize ${
                        studioMode === m ? 'bg-[var(--color-ink)] text-white' : 'text-[var(--color-ink-muted)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {selected3dId && (
                  <div className="px-3 py-1.5 rounded-lg bg-white/95 border border-[var(--color-hairline)] text-xs text-[var(--color-ink)] pointer-events-auto truncate max-w-[60%]">
                    {result.rows.find((r) => r.id === selected3dId)?.name} ·{' '}
                    <span className="font-mono tabular-nums">
                      {result.rows.find((r) => r.id === selected3dId)?.pct.toFixed(2)}%
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tabs + export controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-hairline)] pb-3">
            <div className="flex gap-1 overflow-x-auto max-w-full pb-1" role="tablist">
              {(
                [
                  ['formula', 'Fórmula'],
                  ['nutrientes', 'Balance'],
                  ['sensibilidad', 'Sensibilidad'],
                  ['batida', 'Batida'],
                  ['lab3d', 'Lab 3D'],
                  ['campo', 'Campo'],
                  ['economia', 'ROI'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={rightTab === id}
                  onClick={() => setRightTab(id)}
                  className={`min-h-[38px] px-3 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 ${
                    rightTab === id
                      ? 'bg-[var(--color-ink)] text-white'
                      : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {result.feasible && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    downloadTextFile(
                      `AgroFeed_${config.species}_${config.phase}.csv`,
                      buildFormulaCSV(result, config),
                      'text/csv;charset=utf-8'
                    );
                    flash('CSV descargado');
                  }}
                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportFormulaPDF(result, config, `${SPECIES_OPTIONS.find((s) => s.id === config.species)?.label} · ${config.phase}`);
                    flash('PDF generado');
                  }}
                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
                >
                  <FileText className="w-3.5 h-3.5" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadTextFile(
                      `AgroFeed_${config.species}_${config.phase}.json`,
                      buildFormulaJSON(result, config),
                      'application/json'
                    );
                    flash('JSON descargado');
                  }}
                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
                >
                  JSON
                </button>
              </div>
            )}
          </div>

          {rightTab === 'formula' && (
            <div className="space-y-4">
              {result.species !== 'vacunos' && (result.enEstimate || result.debActual != null) && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs py-3 border-b border-[var(--color-hairline)]">
                  {result.enEstimate && (
                    <div>
                      <span className="text-[var(--color-ink-muted)] block">EN estimada ({result.enEstimate.source})</span>
                      <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                        {result.enEstimate.enKcalKg} kcal/kg ({Math.round(result.enEstimate.enRatio * 100)}% EM)
                      </span>
                    </div>
                  )}
                  {result.debActual != null && (
                    <div>
                      <span className="text-[var(--color-ink-muted)] block">Balance electrolítico (dEB)</span>
                      <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                        {result.debActual} mEq/kg
                      </span>
                    </div>
                  )}
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">Proteína ideal</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {config.idealProteinActive ? 'Bloqueada (AA/Lys)' : 'Libre'}
                    </span>
                  </div>
                </div>
              )}

              {result.rumen && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs py-3 border-b border-[var(--color-hairline)]">
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">FDN / peFDN</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {result.rumen.fdnPct}% / {result.rumen.peFdnPct}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">PDR / PNDR</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {result.rumen.pdrPctPb}% / {result.rumen.pndrPctPb}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">Relación Ca:P / N:S</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {result.rumen.caPRatio ?? '—'} / {result.rumen.nsRatio != null ? `${result.rumen.nsRatio}:1` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">DCAD / Riesgo acidosis</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {result.rumen.dcadMeqKg != null ? `${result.rumen.dcadMeqKg} mEq` : '—'} ·{' '}
                      <span className="capitalize">{result.rumen.acidosisRisk}</span>
                    </span>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="text-left text-xs text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                      <th className="py-2.5 pr-3 font-medium">Ingrediente</th>
                      <th className="py-2.5 px-2 font-medium text-right">% {result.basis}</th>
                      <th className="py-2.5 px-2 font-medium text-right hidden sm:table-cell">
                        % {result.basis === 'MN' ? 'MS' : 'MN'}
                      </th>
                      {result.species === 'vacunos' && (
                        <th className="py-2.5 px-2 font-medium text-right hidden sm:table-cell">kg MN/d</th>
                      )}
                      <th className="py-2.5 px-2 font-medium text-right">Precio/kg</th>
                      <th className="py-2.5 pl-2 font-medium text-right">Aporte</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-hairline)]">
                    {result.rows.map((r) => (
                      <tr key={r.id} className="hover:bg-[var(--color-surface-muted)]/60">
                        <td className="py-2.5 pr-3 text-[var(--color-ink)]">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: CATEGORY_COLORS[r.category] ?? '#999' }}
                              aria-hidden="true"
                            />
                            <span className="truncate max-w-[210px]">{r.name}</span>
                            {r.isFixed && (
                              <span className="text-[11px] text-[var(--color-ink-muted)]">· fijo</span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--color-ink)]">
                          {r.pct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)] hidden sm:table-cell">
                          {(result.basis === 'MN' ? r.pctMS : r.pctMN).toFixed(2)}%
                        </td>
                        {result.species === 'vacunos' && (
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)] hidden sm:table-cell">
                            {r.kgMNday?.toFixed(2) ?? '—'}
                          </td>
                        )}
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)]">
                          {formatMoney(r.pricePerKgBasisPYG, cur, ex)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-medium text-[var(--color-ink)]">
                          {formatMoney(r.costPerKgBasisPYG, cur, ex)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {rightTab === 'nutrientes' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-2">
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-ink)] mb-4">Aporte vs. requerimiento</h3>
                <NutrientBalanceChart nutrients={result.nutrients} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-ink)] mb-4">Participación en el costo ({result.basis})</h3>
                <CostBreakdownChart rows={result.rows} currency={cur} exchangeRate={ex} />
              </div>
            </div>
          )}

          {rightTab === 'sensibilidad' && (
            <SensitivityPanel
              config={config}
              result={result}
              catalog={catalog}
              currency={cur}
              exchangeRate={ex}
            />
          )}

          {rightTab === 'batida' && (
            <BatchOrderPanel
              result={result}
              title={`${SPECIES_OPTIONS.find((s) => s.id === config.species)?.label} · ${config.phase}`}
              currency={cur}
              exchangeRate={ex}
              stockTons={stockTons}
              onNotify={flash}
            />
          )}

          {rightTab === 'lab3d' && (
            <Lab3DPanel
              config={config}
              result={result}
              catalog={catalog}
              currency={cur}
              exchangeRate={ex}
            />
          )}

          {rightTab === 'campo' && (
            <FieldToolsPanel
              currency={cur}
              exchangeRate={ex}
              ambientTemp={config.ambientTemp}
              onApplyThermalToFormula={(tempC, debMeq) => {
                onChangeConfig({ ...config, ambientTemp: tempC, debTarget: debMeq });
                flash(`Aplicado ${tempC}°C y dEB ${debMeq} mEq/kg a la fórmula`);
              }}
            />
          )}

          {rightTab === 'economia' && (
            <div className="space-y-6 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className={labelCls}>Consumo (kg/cabeza/d)</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={econIntake}
                    onChange={(e) => setEconIntake(Number(e.target.value) || 0)}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </label>
                {econMode === 'carne' && (
                  <label className="block">
                    <span className={labelCls}>Ganancia diaria (kg/d)</span>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={econGain}
                      onChange={(e) => setEconGain(Number(e.target.value) || 0)}
                      className={`${inputCls} font-mono tabular-nums`}
                    />
                  </label>
                )}
                <label className="block">
                  <span className={labelCls}>
                    Precio venta ({econMode === 'huevos' ? 'Gs/doc.' : econMode === 'leche' ? 'Gs/L' : 'Gs/kg'})
                  </span>
                  <input
                    type="number"
                    step={100}
                    min={0}
                    value={econSale}
                    onChange={(e) => setEconSale(Number(e.target.value) || 0)}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </label>
                <label className="block">
                  <span className={labelCls}>Cabezas</span>
                  <input
                    type="number"
                    min={1}
                    value={econHead}
                    onChange={(e) => setEconHead(Number(e.target.value) || 1)}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </label>
                <label className="block">
                  <span className={labelCls}>Días de ciclo</span>
                  <input
                    type="number"
                    min={1}
                    value={econDays}
                    onChange={(e) => setEconDays(Number(e.target.value) || 1)}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[var(--color-hairline)]">
                <div>
                  <span className="text-xs text-[var(--color-ink-muted)]">Costo / unidad</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-ink)] mt-1">
                    {formatMoney(econResult.costPerUnitOutputPYG, cur, ex)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[var(--color-ink-muted)]">Conversión</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-ink)] mt-1">
                    {econResult.feedConversion != null ? `${econResult.feedConversion}:1` : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[var(--color-ink-muted)]">IOFC diario</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-ink)] mt-1">
                    {formatMoney(econResult.iofcPerDayPYG, cur, ex)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[var(--color-ink-muted)]">Resultado ciclo</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-ink)] mt-1">
                    {formatMoney(econResult.totalPeriodProfitPYG, cur, ex, 0)}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
