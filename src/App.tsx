import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Database,
  FolderKanban,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import {
  APP_ICON_URL,
  SPECIES_OPTIONS,
  formatMoney,
} from './data';
import { formulateRation } from './core/lp-engine';
import { buildConfigFromPreset, getDefaultPreset } from './core/presets';
import {
  loadMergedCatalog,
  loadPrices,
  loadScenarios,
  loadStockTons,
  resetIngredientOverride,
  saveIngredientOverride,
  savePrices,
  saveScenarios,
  saveStockTons,
} from './core/storage';
import type {
  AppView,
  FormulationConfig,
  Ingredient,
  RecipePreset,
  SavedScenario,
  Species,
} from './domain/types';
import RationStudio3D, { type StudioViewMode } from './components/RationStudio3D';
import FormulateView from './components/FormulateView';
import IngredientsView from './components/IngredientsView';
import ScenariosView from './components/ScenariosView';
import IngredientEditorModal from './components/IngredientEditorModal';
import OfflineIndicator from './components/OfflineIndicator';
import PWAInstallButton from './components/PWAInstallButton';

function getInitialView(): AppView {
  if (typeof window === 'undefined') return 'studio';
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1') return 'formulate';
  return 'studio';
}

export default function App() {
  const [view, setView] = useState<AppView>(getInitialView);
  const [catalogState, setCatalogState] = useState(() => loadMergedCatalog());
  const [prices, setPrices] = useState<Record<string, number>>(() => loadPrices());
  const [stockTons, setStockTons] = useState<Record<string, number>>(() => loadStockTons());
  const [config, setConfig] = useState<FormulationConfig>(() =>
    buildConfigFromPreset(getDefaultPreset('aves'), loadPrices())
  );
  const [scenarios, setScenarios] = useState<SavedScenario[]>(() => loadScenarios());

  // 3D Studio controls
  const [studioMode, setStudioMode] = useState<StudioViewMode>('silos');
  const [selectedVesselId, setSelectedVesselId] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [resetCamSignal, setResetCamSignal] = useState(0);

  // Ingredient editor modal
  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  // Solve reactively via pure LP engine
  const result = useMemo(
    () => formulateRation(config, catalogState.catalog),
    [config, catalogState.catalog]
  );

  const selectedVessel = useMemo(
    () => result.rows.find((r) => r.id === selectedVesselId) ?? null,
    [result.rows, selectedVesselId]
  );

  // Keyboard shortcut H to collapse/expand bottom dock in Studio view
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view !== 'studio') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'h') setDockCollapsed((c) => !c);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);

  const handlePriceChange = useCallback((id: string, pricePYG: number) => {
    setPrices((prev) => {
      const next = { ...prev, [id]: pricePYG };
      savePrices(next);
      return next;
    });
    setConfig((prev) => ({
      ...prev,
      prices: { ...prev.prices, [id]: pricePYG },
    }));
  }, []);

  const handleStockChange = useCallback((id: string, tons: number) => {
    setStockTons((prev) => {
      const next = { ...prev };
      if (tons <= 0) delete next[id];
      else next[id] = tons;
      saveStockTons(next);
      return next;
    });
  }, []);

  const handleChangeSpecies = useCallback(
    (species: Species) => {
      setSelectedVesselId(null);
      setConfig(buildConfigFromPreset(getDefaultPreset(species), prices));
    },
    [prices]
  );

  const handleLoadPreset = useCallback(
    (preset: RecipePreset) => {
      setSelectedVesselId(null);
      setConfig(buildConfigFromPreset(preset, prices));
      setView('formulate');
    },
    [prices]
  );

  const handleSaveScenario = useCallback(
    (nombre: string) => {
      const sc: SavedScenario = {
        id: `sc_${Date.now()}`,
        nombre,
        fecha: new Date().toISOString(),
        config: structuredClone(config),
        result: structuredClone(result),
      };
      setScenarios((prev) => {
        const next = [sc, ...prev];
        saveScenarios(next);
        return next;
      });
    },
    [config, result]
  );

  const handleLoadScenario = useCallback((sc: SavedScenario) => {
    setConfig(structuredClone(sc.config));
    setPrices((prev) => {
      const next = { ...prev, ...sc.config.prices };
      savePrices(next);
      return next;
    });
    setView('formulate');
  }, []);

  const handleDeleteScenario = useCallback((id: string) => {
    setScenarios((prev) => {
      const next = prev.filter((x) => x.id !== id);
      saveScenarios(next);
      return next;
    });
  }, []);

  const handleSaveIngredient = useCallback((ing: Ingredient, pricePYG: number) => {
    saveIngredientOverride(ing);
    setCatalogState(loadMergedCatalog());
    setPrices((prev) => {
      const next = { ...prev, [ing.id]: pricePYG };
      savePrices(next);
      return next;
    });
    setConfig((prev) => ({
      ...prev,
      prices: { ...prev.prices, [ing.id]: pricePYG },
    }));
  }, []);

  const handleResetIngredient = useCallback((id: string) => {
    resetIngredientOverride(id);
    setCatalogState(loadMergedCatalog());
  }, []);

  const handleCreateIngredient = () => {
    setIsCreatingNew(true);
    setEditingIng({
      id: `custom_${Date.now()}`,
      name: '',
      category: 'energetico',
      source: 'Personalizado',
      isCustom: true,
      composition: { ms: 88, pb: 10, ee: 3, fb: 3, mm: 2 },
      energy: { em_aves: 3000, em_cerdos: 3000, ed_cerdos: 3200, ndt: 80, em_rum_mcal_kg: 2.8 },
      minerals: { ca_total: 0.05, p_total: 0.25, p_disponible: 0.1, na: 0.02, k: 0.3, cl: 0.05 },
      aminoAcids: {
        lys_dig_aves: 0.25,
        met_dig_aves: 0.15,
        met_cis_dig_aves: 0.3,
        thr_dig_aves: 0.25,
        trp_dig_aves: 0.06,
        lys_dig_cerdos: 0.24,
        met_dig_cerdos: 0.14,
        met_cis_dig_cerdos: 0.28,
        thr_dig_cerdos: 0.24,
        trp_dig_cerdos: 0.06,
      },
    });
  };

  const navItems: Array<{ id: AppView; label: string; icon: typeof Box }> = [
    { id: 'studio', label: 'Estudio', icon: Box },
    { id: 'formulate', label: 'Formular', icon: Sliders },
    { id: 'ingredients', label: 'Ingredientes', icon: Database },
    { id: 'scenarios', label: 'Escenarios', icon: FolderKanban },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
      {/* Top Bar Contract: strictly 3 zones, single line, compact for mobile APK */}
      <header className="sticky top-0 z-30 h-[56px] bg-[var(--color-surface)] border-b border-[var(--color-hairline)] flex items-center justify-between gap-6 px-4 sm:px-6 pt-safe">
        <button
          type="button"
          onClick={() => setView('studio')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] rounded-lg"
        >
          <img
            src={APP_ICON_URL}
            alt=""
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-md object-cover shrink-0"
          />
          <span className="text-base font-semibold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0">
            AgroFeed Studio
          </span>
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium" aria-label="Navegación principal">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                view === item.id
                  ? 'border-[var(--color-accent)] text-[var(--color-ink)]'
                  : 'border-transparent text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setView('formulate')}
            className="min-h-[38px] px-4 rounded-lg bg-[var(--color-accent)] text-white text-xs sm:text-sm font-medium hover:bg-[var(--color-accent-hover)] whitespace-nowrap shrink-0 transition-colors"
          >
            {view === 'formulate' ? 'En edición' : 'Formular'}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col">
        {view === 'studio' && (
          <div className="relative flex-1 min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-56px)] bg-[#ECEEE9] overflow-hidden">
            {/* Full unobstructed 3D Studio Canvas */}
            <div className="absolute inset-0">
              <RationStudio3D
                rows={result.rows}
                viewMode={studioMode}
                selectedId={selectedVesselId}
                onSelectRow={setSelectedVesselId}
                resetSignal={resetCamSignal}
              />
            </div>

            {/* Minimal top-left title & live cost readout */}
            <div className="absolute top-5 left-5 sm:top-7 sm:left-8 max-w-sm pointer-events-none select-none z-10">
              <h1 className="text-2xl sm:text-4xl font-semibold tracking-tight text-[var(--color-ink)] leading-tight [text-wrap:balance]">
                Formulación precisa para Paraguay
              </h1>
              <p className="mt-2 text-sm text-[var(--color-ink-muted)] font-mono tabular-nums">
                {SPECIES_OPTIONS.find((s) => s.id === config.species)?.label} · {config.phase} · Base {result.basis} ·{' '}
                {result.feasible ? `${formatMoney(result.costPerKgBasisPYG, config.currency, config.exchangeRate)}/kg` : 'Inviable'}
              </p>
            </div>

            {/* Collapsible bottom dock (solid/translucent fill — NO backdrop-filter over WebGL!) */}
            <div
              className={`fixed md:absolute left-1/2 -translate-x-1/2 bottom-[66px] md:bottom-6 z-20 w-[min(860px,94vw)] transition-transform duration-200 ${
                dockCollapsed ? 'translate-y-[calc(100%-36px)]' : 'translate-y-0'
              }`}
            >
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setDockCollapsed((c) => !c)}
                  aria-expanded={!dockCollapsed}
                  className="inline-flex items-center gap-1.5 h-8 px-4 rounded-t-xl bg-white/95 border border-b-0 border-[var(--color-hairline)] text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                >
                  {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {dockCollapsed ? 'Mostrar controles' : 'Ocultar controles'}
                </button>
              </div>

              <div className="rounded-2xl rounded-t-none sm:rounded-t-2xl bg-white/95 border border-[var(--color-hairline)] p-3 sm:p-4 shadow-sm space-y-3">
                {selectedVessel && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-hairline)] text-xs sm:text-sm">
                    <span className="font-medium text-[var(--color-ink)] truncate">
                      {selectedVessel.name}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--color-ink-muted)]">
                      {selectedVessel.pct.toFixed(2)}% ({result.basis}) ·{' '}
                      {formatMoney(selectedVessel.costPerKgBasisPYG, config.currency, config.exchangeRate)}/kg ·{' '}
                      {selectedVessel.costSharePct.toFixed(1)}% del costo
                    </span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
                    <div className="grid grid-cols-3 sm:flex items-center gap-0.5 p-0.5 sm:p-1 rounded-xl bg-[var(--color-surface-muted)]">
                      {SPECIES_OPTIONS.map((sp) => (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => handleChangeSpecies(sp.id)}
                          className={`min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                            config.species === sp.id
                              ? 'bg-[var(--color-surface)] text-[var(--color-ink)]'
                              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                          }`}
                        >
                          {sp.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-4 sm:flex items-center gap-0.5 p-0.5 sm:p-1 rounded-xl bg-[var(--color-surface-muted)]">
                      {(
                        [
                          ['silos', 'Silos'],
                          ['mezcla', 'Mezcla'],
                          ['despiece', 'Despiece'],
                          ['batida', 'Batida'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setStudioMode(id)}
                          className={`min-h-[34px] sm:min-h-[36px] px-1.5 sm:px-3 text-[11px] sm:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                            studioMode === id
                              ? 'bg-[var(--color-ink)] text-white'
                              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setResetCamSignal((n) => n + 1)}
                      aria-label="Restablecer cámara 3D"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('formulate')}
                      className="flex-1 sm:flex-none min-h-[36px] px-4 rounded-lg bg-[var(--color-accent)] text-white text-xs sm:text-sm font-medium hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
                    >
                      Ajustar fórmula
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {view === 'formulate' && (
          <FormulateView
            config={config}
            result={result}
            catalog={catalogState.catalog}
            stockTons={stockTons}
            onChangeConfig={setConfig}
            onChangeSpecies={handleChangeSpecies}
            onPriceChange={handlePriceChange}
            onFormulateNow={() => setConfig((prev) => ({ ...prev }))}
            onSaveScenario={handleSaveScenario}
            onEditIngredient={(id) => {
              const found = catalogState.catalog.find((x) => x.id === id);
              if (found) {
                setIsCreatingNew(false);
                setEditingIng(found);
              }
            }}
          />
        )}

        {view === 'ingredients' && (
          <IngredientsView
            catalog={catalogState.catalog}
            prices={prices}
            stockTons={stockTons}
            editedIds={catalogState.editedIds}
            onPriceChange={handlePriceChange}
            onStockChange={handleStockChange}
            onEdit={(ing) => {
              setIsCreatingNew(false);
              setEditingIng(ing);
            }}
            onCreateNew={handleCreateIngredient}
          />
        )}

        {view === 'scenarios' && (
          <ScenariosView
            scenarios={scenarios}
            currency={config.currency}
            exchangeRate={config.exchangeRate}
            onLoadPreset={handleLoadPreset}
            onLoadScenario={handleLoadScenario}
            onDeleteScenario={handleDeleteScenario}
            onBackupRestored={() => {
              const nextCatalog = loadMergedCatalog();
              const nextPrices = loadPrices();
              setCatalogState(nextCatalog);
              setPrices(nextPrices);
              setStockTons(loadStockTons());
              setScenarios(loadScenarios());
              setConfig((prev) => ({ ...prev, prices: { ...prev.prices, ...nextPrices } }));
            }}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (56px height -> header 56 + bottom 56 = 112px <= 15% of 844px mobile viewport!) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-[56px] bg-[var(--color-surface)] border-t border-[var(--color-hairline)] grid grid-cols-4 items-center pb-safe"
        aria-label="Navegación móvil"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink-muted)]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Accessible Ingredient Editor Modal */}
      <IngredientEditorModal
        ingredient={editingIng}
        pricePYG={editingIng ? prices[editingIng.id] ?? 0 : 0}
        isEdited={editingIng ? catalogState.editedIds.has(editingIng.id) : false}
        isNew={isCreatingNew}
        onClose={() => {
          setEditingIng(null);
          setIsCreatingNew(false);
        }}
        onSave={handleSaveIngredient}
        onReset={handleResetIngredient}
      />

      <OfflineIndicator />
    </div>
  );
}
