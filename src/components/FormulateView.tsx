import { useMemo, useState } from 'react';
import { Download, FileText, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  CATEGORY_COLORS,
  ENZYME_MATRIX,
  PRESET_RECIPES,
  SPECIES_OPTIONS,
  isIngredientRelevantForSpecies,
} from '../data';
import {
  CURRENCY_LIST,
  NUTRITION_STANDARDS,
  formatEnergy,
  formatMoneyIntl,
  type AppPreferences,
} from '../domain/preferences';
import { t } from '../i18n';
import { calculateEconomics } from '../core/analytics';
import { getCategoriesForSpecies, getPhasesForCategory } from '../core/requirements';
import {
  exportFormulaCSVAsync,
  exportFormulaJSONAsync,
  exportFormulaPDFAsync,
} from '../io/exporters';
import type { ExportOutcome } from '../io/native-export';
import type {
  Currency,
  EnzymeType,
  FixedValueItem,
  FormulationConfig,
  FormulationResult,
  Ingredient,
  Species,
} from '../domain/types';
import { CostBreakdownChart, NutrientBalanceChart } from './Charts';
import BatchOrderPanel from './BatchOrderPanel';
import EngineModeSelector from './EngineModeSelector';
import FieldToolsPanel from './FieldToolsPanel';
import Lab3DPanel from './Lab3DPanel';
import ParetoFrontierChart from './ParetoFrontierChart';
import RationStudio3D, { type StudioViewMode } from './RationStudio3D';
import SensitivityPanel from './SensitivityPanel';

interface FormulateViewProps {
  config: FormulationConfig;
  result: FormulationResult;
  catalog: Ingredient[];
  stockTons?: Record<string, number>;
  prefs: AppPreferences;
  onChangePrefs: (next: AppPreferences) => void;
  onChangeConfig: (next: FormulationConfig) => void;
  onChangeSpecies: (species: Species) => void;
  onPriceChange: (id: string, pricePYG: number) => void;
  onFormulateNow: () => void;
  onSaveScenario: (nombre: string) => void;
  onExportOutcome: (outcome: ExportOutcome) => void;
  onEditIngredient: (id: string) => void;
}

export default function FormulateView({
  config,
  result,
  catalog,
  stockTons = {},
  prefs,
  onChangePrefs,
  onChangeConfig,
  onChangeSpecies,
  onPriceChange,
  onFormulateNow,
  onSaveScenario,
  onExportOutcome,
  onEditIngredient,
}: FormulateViewProps) {
  const [rightTab, setRightTab] = useState<'formula' | 'nutrientes' | 'pareto' | 'sensibilidad' | 'batida' | 'lab3d' | 'campo' | 'economia'>('formula');
  const [addIngQuery, setAddIngQuery] = useState('');
  const [showAddIng, setShowAddIng] = useState(false);
  const [showSaveBox, setShowSaveBox] = useState(false);
  const [scenarioName, setScenarioName] = useState('');
  const [studioMode, setStudioMode] = useState<StudioViewMode>('mezcla');
  const [selected3dId, setSelected3dId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState<'csv' | 'pdf' | 'json' | null>(null);

  // Economics state
  const [econIntake, setEconIntake] = useState(config.species === 'vacunos' ? 10 : config.species === 'cerdos' ? 2.4 : 0.12);
  const [econGain, setEconGain] = useState(config.species === 'vacunos' ? 1.3 : config.species === 'cerdos' ? 0.85 : 0.065);
  const [econSale, setEconSale] = useState(config.species === 'vacunos' ? 18500 : config.species === 'cerdos' ? 13500 : 12800);
  const [econHead, setEconHead] = useState(config.species === 'aves' ? 5000 : 100);
  const [econDays, setEconDays] = useState(config.species === 'aves' ? 42 : config.species === 'cerdos' ? 90 : 120);

  const lang = prefs.language;
  const en = lang === 'en';
  const cur = prefs.currency;
  const activeStandard = useMemo(
    () => NUTRITION_STANDARDS.find((s) => s.id === prefs.standard) ?? NUTRITION_STANDARDS[0],
    [prefs.standard]
  );

  const speciesLabel = (sp: Species) =>
    sp === 'aves' ? t(lang, 'speciesAves') : sp === 'cerdos' ? t(lang, 'speciesCerdos') : t(lang, 'speciesVacunos');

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
    window.setTimeout(() => setFeedback(null), 2800);
  };

  const handleAddFixed = (type: FixedValueItem['type']) => {
    const id = `fv_${Date.now()}`;
    const item: FixedValueItem =
      type === 'fitasa'
        ? { id, name: 'Phytase 500 FTU/kg', type: 'fitasa', pct: 0.01, price: 45000, fitasaFtu: 500 }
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
        : { id, name: en ? 'Vitamin-mineral premix' : 'Premix vitamínico-mineral', type: 'premix', pct: 0.4, price: 18500 };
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

  const handleExport = async (kind: 'csv' | 'pdf' | 'json') => {
    setExportBusy(kind);
    try {
      const title = `${speciesLabel(config.species)} · ${config.phase}`;
      if (kind === 'csv') {
        const outcome = await exportFormulaCSVAsync(result, config, prefs);
        onExportOutcome(outcome);
        flash(t(lang, 'exportCsvOk'));
      } else if (kind === 'pdf') {
        const outcome = await exportFormulaPDFAsync(result, config, title, prefs);
        onExportOutcome(outcome);
        flash(t(lang, 'exportPdfOk'));
      } else {
        const outcome = await exportFormulaJSONAsync(result, config, prefs);
        onExportOutcome(outcome);
        flash(t(lang, 'exportJsonOk'));
      }
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Export error');
    } finally {
      setExportBusy(null);
    }
  };

  const labelCls = 'text-xs font-medium text-[var(--color-ink-muted)] block mb-1';
  const inputCls =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25 focus:border-[var(--color-accent)]';

  const modeLabels: Record<StudioViewMode, string> = {
    silos: t(lang, 'studioModeSilos'),
    mezcla: t(lang, 'studioModeMezcla'),
    despiece: t(lang, 'studioModeDespiece'),
    batida: t(lang, 'studioModeBatida'),
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12">
      {/* Species segmented switcher + international currency selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[var(--color-hairline)]">
        <div
          className="flex items-center gap-1 p-1 rounded-xl bg-[var(--color-surface-muted)] border border-[var(--color-hairline)]"
          role="tablist"
          aria-label="Species"
        >
          {SPECIES_OPTIONS.map((sp) => (
            <button
              key={sp.id}
              type="button"
              role="tab"
              aria-selected={config.species === sp.id}
              onClick={() => onChangeSpecies(sp.id)}
              className={`min-h-[40px] px-4 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                config.species === sp.id
                  ? 'bg-[var(--color-surface)] text-[var(--color-ink)]'
                  : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {speciesLabel(sp.id)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Currency"
              value={prefs.currency}
              onChange={(e) =>
                onChangePrefs({
                  ...prefs,
                  currency: e.target.value as Currency,
                })
              }
              className="h-[40px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-mono font-medium text-[var(--color-ink)]"
            >
              {CURRENCY_LIST.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <span className="hidden xl:inline text-xs font-mono text-[var(--color-brass)] px-1 whitespace-nowrap">
              {activeStandard.shortLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setScenarioName(`${speciesLabel(config.species)} · ${config.phase}`);
              setShowSaveBox(true);
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {t(lang, 'btnSave')}
          </button>

          <button
            type="button"
            onClick={onFormulateNow}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-5 rounded-lg bg-[var(--color-accent)] text-sm font-semibold text-white dark:text-[#04140e] hover:bg-[var(--color-accent-hover)] whitespace-nowrap transition-colors"
          >
            {t(lang, 'btnFormulateNow')}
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
            flash(`${t(lang, 'scenarioSaved')}: "${scenarioName.trim()}"`);
          }}
          className="mt-4 flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-hairline)]"
        >
          <input
            type="text"
            value={scenarioName}
            onChange={(e) => setScenarioName(e.target.value)}
            placeholder={t(lang, 'scenarioNamePlaceholder')}
            className="flex-1 min-w-[200px] h-10 px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25"
            autoFocus
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-lg bg-[var(--color-accent)] text-white dark:text-[#04140e] text-sm font-semibold"
          >
            {t(lang, 'btnConfirmSave')}
          </button>
          <button
            type="button"
            onClick={() => setShowSaveBox(false)}
            className="min-h-[40px] px-3 rounded-lg text-sm text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)]"
          >
            {t(lang, 'btnCancel')}
          </button>
        </form>
      )}

      {feedback && (
        <div
          role="status"
          className="mt-4 px-4 py-2.5 rounded-lg bg-[var(--color-ink)] text-[var(--color-canvas)] text-sm font-medium"
        >
          {feedback}
        </div>
      )}

      {/* Main 2-column workspace */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT: Mathematical Engine Mode + Formulation Parameters & Ingredients */}
        <section className="lg:col-span-5 space-y-6">
          <EngineModeSelector
            config={config}
            meta={result.optimizationMeta}
            prefs={prefs}
            onChangeConfig={onChangeConfig}
          />

          <div className="space-y-4">
            <h2 className="text-base font-semibold text-[var(--color-ink)] flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[var(--color-accent)]" />
              {t(lang, 'nutritionalParams')}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className={labelCls}>{t(lang, 'category')}</span>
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
                <span className={labelCls}>{t(lang, 'phase')}</span>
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
                  <span className={labelCls}>{t(lang, 'sex')}</span>
                  <select
                    value={config.sex}
                    onChange={(e) => onChangeConfig({ ...config, sex: e.target.value })}
                    className={inputCls}
                  >
                    <option value="Mixto">{t(lang, 'sexMixed')}</option>
                    <option value="Macho">{t(lang, 'sexMale')}</option>
                    <option value="Hembra">{t(lang, 'sexFemale')}</option>
                  </select>
                </label>
              )}

              {config.species !== 'vacunos' && (
                <label className="block">
                  <span className={labelCls}>{t(lang, 'performance')}</span>
                  <select
                    value={config.performance}
                    onChange={(e) => onChangeConfig({ ...config, performance: e.target.value })}
                    className={inputCls}
                  >
                    <option value="superior">{t(lang, 'perfSuperior')}</option>
                    <option value="medio">{t(lang, 'perfMedium')}</option>
                  </select>
                </label>
              )}

              {config.species !== 'vacunos' && (
                <>
                  <label className="block">
                    <span className={labelCls}>{t(lang, 'ambientTemp')} (°C)</span>
                    <input
                      type="number"
                      placeholder="22"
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
                    <span className={labelCls}>{t(lang, 'debTarget')}</span>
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
                    <span className={labelCls}>{t(lang, 'liveWeight')} (kg)</span>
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
                      <span className={labelCls}>{t(lang, 'milkProd')}</span>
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
                      <span className={labelCls}>{t(lang, 'adgTarget')} (kg/d)</span>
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
                {t(lang, 'enforceLimits')}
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
                  {t(lang, 'idealProtein')}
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

          {/* Active ingredients */}
          <div className="pt-5 border-t border-[var(--color-hairline)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--color-ink)]">
                {t(lang, 'activeIngredients')} ({config.activeIngredientIds.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowAddIng((v) => !v)}
                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg text-xs font-medium bg-[var(--color-surface-muted)] border border-[var(--color-hairline)] text-[var(--color-ink)] hover:border-[var(--color-accent)]"
              >
                <Plus className="w-3.5 h-3.5" />
                {t(lang, 'btnAdd')}
              </button>
            </div>

            {showAddIng && (
              <div className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-2">
                <input
                  type="search"
                  value={addIngQuery}
                  onChange={(e) => setAddIngQuery(e.target.value)}
                  placeholder={t(lang, 'searchIngPlaceholder')}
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
                      <span className="text-xs font-mono tabular-nums text-[var(--color-accent)] shrink-0">
                        {t(lang, 'addLabel')}
                      </span>
                    </button>
                  ))}
                  {availableToAdd.length === 0 && (
                    <p className="text-xs text-[var(--color-ink-muted)] py-3">{t(lang, 'noMatches')}</p>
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
                    >
                      {ing.name}
                    </button>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      aria-label={`${t(lang, 'colPrice')} ${ing.name} PYG/kg`}
                      value={pricePYG}
                      onChange={(e) => onPriceChange(id, Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 h-8 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                    />
                    <button
                      type="button"
                      onClick={() => toggleIngredient(id)}
                      aria-label={`Remove ${ing.name}`}
                      className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md text-[var(--color-ink-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)]"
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
                <h2 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'fixedValues')}</h2>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAddFixed('premix')}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--color-surface-muted)] border border-[var(--color-hairline)] hover:border-[var(--color-accent)] text-[var(--color-ink)]"
                  >
                    + Premix
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddFixed('fitasa')}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--color-surface-muted)] border border-[var(--color-hairline)] hover:border-[var(--color-accent)] text-[var(--color-ink)]"
                  >
                    + {en ? 'Phytase' : 'Fitasa'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddFixed('enzima')}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--color-surface-muted)] border border-[var(--color-hairline)] hover:border-[var(--color-accent)] text-[var(--color-ink)]"
                  >
                    + {en ? 'Enzyme' : 'Enzima'}
                  </button>
                </div>
              </div>

              {config.fixedValues.length === 0 ? (
                <p className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'noFixed')}</p>
              ) : (
                <div className="space-y-2.5">
                  {config.fixedValues.map((fv, idx) => (
                    <div key={fv.id} className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={fv.name}
                          onChange={(e) => updateFixed(idx, { name: e.target.value })}
                          className="flex-1 h-8 px-2 text-sm rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink)]"
                        />
                        <button
                          type="button"
                          onClick={() => removeFixed(idx)}
                          aria-label={`Remove ${fv.name}`}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded text-[var(--color-ink-muted)] hover:text-[var(--color-danger)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="block">
                          <span className="text-[11px] text-[var(--color-ink-muted)]">{t(lang, 'inclusionPct')}</span>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            max={20}
                            value={fv.pct}
                            onChange={(e) => updateFixed(idx, { pct: parseFloat(e.target.value) || 0 })}
                            className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] text-[var(--color-ink-muted)]">
                            {t(lang, 'pricePerKg')} (PYG/kg)
                          </span>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={fv.price}
                            onChange={(e) => updateFixed(idx, { price: parseFloat(e.target.value) || 0 })}
                            className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                          />
                        </label>
                        {fv.type === 'fitasa' ? (
                          <label className="block">
                            <span className="text-[11px] text-[var(--color-ink-muted)]">{t(lang, 'doseFtu')}</span>
                            <input
                              type="number"
                              step={100}
                              min={0}
                              max={2000}
                              value={fv.fitasaFtu ?? 500}
                              onChange={(e) => updateFixed(idx, { fitasaFtu: parseFloat(e.target.value) || 0 })}
                              className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                            />
                          </label>
                        ) : fv.type === 'enzima' ? (
                          <label className="block">
                            <span className="text-[11px] text-[var(--color-ink-muted)]">{t(lang, 'typeLabel')}</span>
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
                              className="w-full h-8 px-2 rounded border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs text-[var(--color-ink)]"
                            >
                              <option value="xilanasa">Xylanase</option>
                              <option value="carbohidrasa">Carbohydrase</option>
                              <option value="proteasa">Protease</option>
                            </select>
                          </label>
                        ) : (
                          <div className="flex items-end pb-1 text-[11px] text-[var(--color-ink-muted)]">
                            {t(lang, 'fixedInMix')}
                          </div>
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
              <p className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'kpiCostKg')} ({result.basis})</p>
              <p className="text-lg xl:text-xl font-semibold font-mono tabular-nums text-[var(--color-ink)] mt-1 whitespace-nowrap" data-testid="kpi-cost-kg">
                {result.feasible ? formatMoneyIntl(result.costPerKgBasisPYG, cur, prefs.fxRatesPYG, undefined, lang) : '—'}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'kpiPerUnit')} kg</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'kpiCostTon')}</p>
              <p className="text-lg xl:text-xl font-semibold font-mono tabular-nums text-[var(--color-ink)] mt-1 whitespace-nowrap">
                {result.feasible ? formatMoneyIntl(result.costPerTonBasisPYG, cur, prefs.fxRatesPYG, cur === 'PYG' ? 0 : 2, lang) : '—'}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">{result.basis}</p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[var(--color-ink-muted)]">
                {result.species === 'vacunos' ? t(lang, 'kpiCostMN') : t(lang, 'kpiBalance')}
              </p>
              <p className="text-lg xl:text-xl font-semibold font-mono tabular-nums text-[var(--color-accent)] mt-1 whitespace-nowrap">
                {result.species === 'vacunos'
                  ? result.feasible
                    ? formatMoneyIntl(result.costPerKgMNPYG, cur, prefs.fxRatesPYG, undefined, lang)
                    : '—'
                  : `${result.semaphore.ok}/${result.nutrients.length}`}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">
                {result.species === 'vacunos' ? t(lang, 'kpiBunk') : t(lang, 'kpiTargetsMet')}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'kpiStatus')}</p>
              <p className="text-lg font-semibold text-[var(--color-ink)] mt-1.5">
                {result.feasibilityLevel === 'factible'
                  ? t(lang, 'statusFeasible')
                  : result.feasibilityLevel === 'relajado'
                  ? t(lang, 'statusRelaxed')
                  : t(lang, 'statusInfeasible')}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)] font-mono tabular-nums">
                {result.species === 'vacunos' && result.cmsKgDay
                  ? `DMI ${result.cmsKgDay} kg/d`
                  : `${result.rows.length} ${t(lang, 'componentsCount')}`}
              </p>
            </div>
          </div>

          {result.warnings.length > 0 && (
            <div className="px-4 py-3 rounded-xl bg-[var(--color-surface-muted)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)] space-y-1">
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
                      ? 'bg-[var(--color-danger)]/10 border-[var(--color-danger)]/35 text-[var(--color-danger)]'
                      : a.severity === 'warn'
                      ? 'bg-[var(--color-warn)]/12 border-[var(--color-warn)]/35 text-[var(--color-warn)]'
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
            <div className="relative h-[220px] sm:h-[260px] rounded-2xl overflow-hidden border border-[var(--color-hairline)] bg-[var(--color-studio-bg)]">
              <RationStudio3D
                rows={result.rows}
                viewMode={studioMode}
                selectedId={selected3dId}
                onSelectRow={setSelected3dId}
                theme={prefs.theme}
                compact
              />
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                <div className="flex gap-1 p-1 rounded-lg bg-[var(--color-surface)]/95 border border-[var(--color-hairline)] pointer-events-auto">
                  {(['silos', 'mezcla', 'despiece', 'batida'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setStudioMode(m)}
                      className={`px-2 py-1 text-[11px] sm:text-xs font-medium rounded-md whitespace-nowrap ${
                        studioMode === m
                          ? 'bg-[var(--color-ink)] text-[var(--color-canvas)]'
                          : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {modeLabels[m]}
                    </button>
                  ))}
                </div>
                {selected3dId && (
                  <div className="px-3 py-1.5 rounded-lg bg-[var(--color-surface)]/95 border border-[var(--color-hairline)] text-xs text-[var(--color-ink)] pointer-events-auto truncate max-w-[55%]">
                    {result.rows.find((r) => r.id === selected3dId)?.name} ·{' '}
                    <span className="font-mono tabular-nums">
                      {result.rows.find((r) => r.id === selected3dId)?.pct.toFixed(2)}%
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tabs + resilient native-ready export controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-hairline)] pb-3">
            <div className="flex gap-1 overflow-x-auto max-w-full pb-1" role="tablist">
              {(
                [
                  ['formula', t(lang, 'tabFormula')],
                  ['nutrientes', t(lang, 'tabNutrients')],
                  ['pareto', t(lang, 'tabPareto')],
                  ['sensibilidad', t(lang, 'tabSensitivity')],
                  ['batida', t(lang, 'tabBatch')],
                  ['lab3d', t(lang, 'tabLab3D')],
                  ['campo', t(lang, 'tabField')],
                  ['economia', t(lang, 'tabRoi')],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={rightTab === id}
                  onClick={() => setRightTab(id)}
                  className={`min-h-[38px] px-3 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    rightTab === id
                      ? 'bg-[var(--color-ink)] text-[var(--color-canvas)]'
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
                  disabled={exportBusy !== null}
                  onClick={() => void handleExport('csv')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:border-[var(--color-accent)] disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportBusy === 'csv' ? '...' : 'CSV'}
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => void handleExport('pdf')}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[var(--color-accent)] text-xs font-semibold text-white dark:text-[#04140e] hover:bg-[var(--color-accent-hover)] disabled:opacity-50 whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {exportBusy === 'pdf' ? '...' : 'PDF'}
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => void handleExport('json')}
                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:border-[var(--color-accent)] disabled:opacity-50 whitespace-nowrap"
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
                      <span className="text-[var(--color-ink-muted)] block">
                        {t(lang, 'enEstimated')} ({result.enEstimate.source})
                      </span>
                      <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                        {formatEnergy(result.enEstimate.enKcalKg, prefs.energyUnit)} ({Math.round(result.enEstimate.enRatio * 100)}% EM)
                      </span>
                    </div>
                  )}
                  {result.debActual != null && (
                    <div>
                      <span className="text-[var(--color-ink-muted)] block">{t(lang, 'electrolyteBalance')}</span>
                      <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                        {result.debActual} mEq/kg
                      </span>
                    </div>
                  )}
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">{t(lang, 'idealProtein')}</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {config.idealProteinActive ? t(lang, 'lockedIdeal') : t(lang, 'freeIdeal')}
                    </span>
                  </div>
                </div>
              )}

              {result.rumen && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs py-3 border-b border-[var(--color-hairline)]">
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">NDF / peNDF</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {result.rumen.fdnPct}% / {result.rumen.peFdnPct}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">RDP / RUP</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {result.rumen.pdrPctPb}% / {result.rumen.pndrPctPb}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">Ca:P / N:S</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--color-ink)]">
                      {result.rumen.caPRatio ?? '—'} / {result.rumen.nsRatio != null ? `${result.rumen.nsRatio}:1` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)] block">{t(lang, 'acidosisRisk')}</span>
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
                      <th className="py-2.5 pr-3 font-medium">{t(lang, 'colIngredient')}</th>
                      <th className="py-2.5 px-2 font-medium text-right">% {result.basis}</th>
                      <th className="py-2.5 px-2 font-medium text-right hidden sm:table-cell">
                        % {result.basis === 'MN' ? 'MS' : 'MN'}
                      </th>
                      {result.species === 'vacunos' && (
                        <th className="py-2.5 px-2 font-medium text-right hidden sm:table-cell">kg MN/d</th>
                      )}
                      <th className="py-2.5 px-2 font-medium text-right">{t(lang, 'colPrice')}/kg</th>
                      <th className="py-2.5 pl-2 font-medium text-right">{t(lang, 'colContribution')}</th>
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
                              <span className="text-[11px] text-[var(--color-brass)]">· {t(lang, 'fixedTag')}</span>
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
                          {formatMoneyIntl(r.pricePerKgBasisPYG, cur, prefs.fxRatesPYG, undefined, lang)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-medium text-[var(--color-ink)]">
                          {formatMoneyIntl(r.costPerKgBasisPYG, cur, prefs.fxRatesPYG, undefined, lang)}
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
                <h3 className="text-sm font-semibold text-[var(--color-ink)] mb-4">
                  {t(lang, 'supplyVsReq')}
                </h3>
                <NutrientBalanceChart nutrients={result.nutrients} lang={lang} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-ink)] mb-4">
                  {t(lang, 'costShareHeading')} ({result.basis})
                </h3>
                <CostBreakdownChart rows={result.rows} currency={cur} fxRatesPYG={prefs.fxRatesPYG} lang={lang} />
              </div>
            </div>
          )}

          {rightTab === 'pareto' && (
            <ParetoFrontierChart
              config={config}
              catalog={catalog}
              prefs={prefs}
              onAdoptBudgetPoint={(budgetCapPYGPerKg) => {
                onChangeConfig({
                  ...config,
                  solverStrategy: {
                    ...(config.solverStrategy ?? { mode: 'min_cost' }),
                    mode: 'max_quality',
                    budgetCapPYGPerKg,
                  },
                });
                setRightTab('formula');
                flash(`${t(lang, 'modeMaxQuality')} · ${formatMoneyIntl(budgetCapPYGPerKg, cur, prefs.fxRatesPYG, undefined, lang)}/kg`);
              }}
            />
          )}

          {rightTab === 'sensibilidad' && (
            <SensitivityPanel
              config={config}
              result={result}
              catalog={catalog}
              prefs={prefs}
            />
          )}

          {rightTab === 'batida' && (
            <BatchOrderPanel
              result={result}
              title={`${speciesLabel(config.species)} · ${config.phase}`}
              prefs={prefs}
              stockTons={stockTons}
              onExportOutcome={onExportOutcome}
              onNotify={flash}
            />
          )}

          {rightTab === 'lab3d' && (
            <Lab3DPanel
              config={config}
              result={result}
              catalog={catalog}
              prefs={prefs}
            />
          )}

          {rightTab === 'campo' && (
            <FieldToolsPanel
              prefs={prefs}
              ambientTemp={config.ambientTemp}
              onApplyThermalToFormula={(tempC, debMeq) => {
                onChangeConfig({ ...config, ambientTemp: tempC, debTarget: debMeq });
                flash(`${tempC}°C · dEB ${debMeq} mEq/kg`);
              }}
            />
          )}

          {rightTab === 'economia' && (
            <div className="space-y-6 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className={labelCls}>{t(lang, 'intakeHead')}</span>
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
                    <span className={labelCls}>{t(lang, 'dailyGain')} (kg/d)</span>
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
                    {t(lang, 'salePrice')} (PYG/{econMode === 'huevos' ? 'doz' : econMode === 'leche' ? 'L' : 'kg'})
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
                  <span className={labelCls}>{t(lang, 'headCount')}</span>
                  <input
                    type="number"
                    min={1}
                    value={econHead}
                    onChange={(e) => setEconHead(Number(e.target.value) || 1)}
                    className={`${inputCls} font-mono tabular-nums`}
                  />
                </label>
                <label className="block">
                  <span className={labelCls}>{t(lang, 'cycleDays')}</span>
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
                  <span className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'costPerOutput')}</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-ink)] mt-1">
                    {formatMoneyIntl(econResult.costPerUnitOutputPYG, cur, prefs.fxRatesPYG, undefined, lang)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'conversion')}</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-ink)] mt-1">
                    {econResult.feedConversion != null ? `${econResult.feedConversion}:1` : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'dailyIofc')}</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-ink)] mt-1">
                    {formatMoneyIntl(econResult.iofcPerDayPYG, cur, prefs.fxRatesPYG, undefined, lang)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'cycleProfit')}</span>
                  <p className="text-lg font-mono tabular-nums font-semibold text-[var(--color-accent)] mt-1">
                    {formatMoneyIntl(econResult.totalPeriodProfitPYG, cur, prefs.fxRatesPYG, cur === 'PYG' ? 0 : 2, lang)}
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
