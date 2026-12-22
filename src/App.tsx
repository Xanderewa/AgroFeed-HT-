import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Database,
  FolderKanban,
  RotateCcw,
  Settings,
  Sliders,
} from 'lucide-react';
import { auth, testConnection } from './services/firebase';
import {
  deleteCloudIngredient,
  deleteCloudScenario,
  ensureUserAccountAndProfile,
  fetchCloudWorkspace,
  fetchSharedFormula,
  publishSharedFormula,
  pushWorkspaceState,
  saveCloudIngredient,
  saveCloudScenario,
  signInWithGoogleCloud,
  signOutCloud,
} from './services/cloud-sync';
import type { ParsedBromatologyRow } from './core/bromatology-import';
import { APP_ICON_URL, HERO_STUDIO_URL } from './data';
import {
  NUTRITION_STANDARDS,
  formatMoneyIntl,
  loadPreferences,
  savePreferences,
  type AppPreferences,
} from './domain/preferences';
import { t } from './i18n';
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
import type { ExportOutcome } from './io/native-export';
import RationStudio3D, { type StudioViewMode } from './components/RationStudio3D';
import FormulateView from './components/FormulateView';
import IngredientsView from './components/IngredientsView';
import ScenariosView from './components/ScenariosView';
import SettingsView from './components/SettingsView';
import IngredientEditorModal from './components/IngredientEditorModal';
import ExportPreviewModal from './components/ExportPreviewModal';
import OfflineIndicator from './components/OfflineIndicator';
import PWAInstallButton from './components/PWAInstallButton';

function getInitialView(): AppView {
  if (typeof window === 'undefined') return 'studio';
  const params = new URLSearchParams(window.location.search);
  const v = params.get('view');
  if (v === 'settings' || v === 'ingredients' || v === 'scenarios' || v === 'formulate') return v;
  if (params.get('autostart') === '1') return 'formulate';
  return 'studio';
}

export default function App() {
  const [prefs, setPrefs] = useState<AppPreferences>(() => loadPreferences());
  const [view, setView] = useState<AppView>(getInitialView);
  const [catalogState, setCatalogState] = useState(() => loadMergedCatalog());
  const [prices, setPrices] = useState<Record<string, number>>(() => loadPrices());
  const [stockTons, setStockTons] = useState<Record<string, number>>(() => loadStockTons());
  const [config, setConfig] = useState<FormulationConfig>(() => {
    const initialPrefs = loadPreferences();
    const base = buildConfigFromPreset(getDefaultPreset('aves'), loadPrices());
    return {
      ...base,
      currency: initialPrefs.currency,
      exchangeRate: initialPrefs.fxRatesPYG.USD,
    };
  });
  const [scenarios, setScenarios] = useState<SavedScenario[]>(() => loadScenarios());

  // 3D Studio controls
  const [studioMode, setStudioMode] = useState<StudioViewMode>('silos');
  const [selectedVesselId, setSelectedVesselId] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [resetCamSignal, setResetCamSignal] = useState(0);

  // Ingredient editor & Export modal
  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [exportOutcome, setExportOutcome] = useState<ExportOutcome | null>(null);

  // Cloud sync & Auth state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sharedBanner, setSharedBanner] = useState<{
    nombre: string;
    facilityName?: string;
    notFound?: boolean;
  } | null>(null);
  const initialCloudSyncedRef = useRef(false);
  const suppressCloudPushRef = useRef(false);

  const lang = prefs.language;
  const activeStandard = useMemo(
    () => NUTRITION_STANDARDS.find((s) => s.id === prefs.standard) ?? NUTRITION_STANDARDS[0],
    [prefs.standard]
  );

  // Apply .dark class to <html> cleanly whenever theme changes
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    root.lang = prefs.language;
    savePreferences(prefs);
  }, [prefs]);

  // Keep config currency & USD FX synced with global preferences
  const handlePrefsChange = useCallback((next: AppPreferences) => {
    setPrefs(next);
    setConfig((prev) => ({
      ...prev,
      currency: next.currency,
      exchangeRate: next.fxRatesPYG.USD,
    }));
  }, []);

  const syncWithCloud = useCallback(
    async (user: User) => {
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        await ensureUserAccountAndProfile(user, prefs.facilityName);
        const cloud = await fetchCloudWorkspace(user.uid);

        suppressCloudPushRef.current = true;

        let mergedPrefs = prefs;
        if (cloud.preferences && typeof cloud.preferences === 'object') {
          mergedPrefs = {
            ...prefs,
            ...cloud.preferences,
            fxRatesPYG: {
              ...prefs.fxRatesPYG,
              ...((cloud.preferences.fxRatesPYG as Record<string, number>) ?? {}),
            },
          };
          handlePrefsChange(mergedPrefs);
        }

        const mergedPrices = { ...prices, ...(cloud.prices ?? {}) };
        if (cloud.prices) {
          savePrices(mergedPrices);
          setPrices(mergedPrices);
          setConfig((prev) => ({ ...prev, prices: { ...prev.prices, ...mergedPrices } }));
        }

        const mergedStock = { ...stockTons, ...(cloud.stockTons ?? {}) };
        if (cloud.stockTons) {
          saveStockTons(mergedStock);
          setStockTons(mergedStock);
        }

        // Merge ingredients (cloud overrides + local-only overrides uploaded)
        const cloudIngMap = new Map(cloud.ingredients.map((i) => [i.id, i]));
        for (const cIng of cloud.ingredients) {
          saveIngredientOverride(cIng);
        }
        const localEditedIds = Array.from(catalogState.editedIds);
        for (const editedId of localEditedIds) {
          if (!cloudIngMap.has(editedId)) {
            const localIng = catalogState.catalog.find((x) => x.id === editedId);
            if (localIng) await saveCloudIngredient(user.uid, localIng);
          }
        }
        if (cloud.ingredients.length > 0) {
          setCatalogState(loadMergedCatalog());
        }

        // Merge scenarios (dedup by ID; upload local-only scenarios)
        const cloudScIds = new Set(cloud.scenarios.map((s) => s.id));
        const localOnlySc = scenarios.filter((s) => !cloudScIds.has(s.id));
        for (const sc of localOnlySc) {
          await saveCloudScenario(user.uid, sc);
        }
        const mergedScenarios = [...cloud.scenarios, ...localOnlySc].sort((a, b) =>
          (b.fecha || '').localeCompare(a.fecha || '')
        );
        saveScenarios(mergedScenarios);
        setScenarios(mergedScenarios);

        // Push merged workspace state if cloud workspace had not been initialized yet
        if (!cloud.prices || !cloud.preferences) {
          await pushWorkspaceState(user.uid, {
            preferences: mergedPrefs,
            prices: mergedPrices,
            stockTons: mergedStock,
          });
        }

        initialCloudSyncedRef.current = true;
        setLastSyncAt(new Date().toISOString());
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus('error');
        setSyncError(err instanceof Error ? err.message : 'Cloud sync error');
      } finally {
        window.setTimeout(() => {
          suppressCloudPushRef.current = false;
        }, 400);
      }
    },
    [catalogState.catalog, catalogState.editedIds, handlePrefsChange, prefs, prices, scenarios, stockTons]
  );

  // Boot Firestore connectivity check, Firebase Auth gate, and ?share= deep link
  useEffect(() => {
    void testConnection();
    const shareParam = new URLSearchParams(window.location.search).get('share');
    if (shareParam) {
      void fetchSharedFormula(shareParam)
        .then((rec) => {
          if (rec) {
            setConfig(rec.config);
            setView('formulate');
            setSharedBanner({ nombre: rec.nombre, facilityName: rec.facilityName });
          } else {
            setSharedBanner({ nombre: '', notFound: true });
          }
        })
        .catch(() => {
          setSharedBanner({ nombre: '', notFound: true });
        });
    }
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (!user) {
        initialCloudSyncedRef.current = false;
        setSyncStatus('idle');
      }
    });
    return unsub;
  }, []);

  // Run initial cloud workspace sync once user is authenticated
  useEffect(() => {
    if (authReady && cloudUser && !initialCloudSyncedRef.current) {
      void syncWithCloud(cloudUser);
    }
  }, [authReady, cloudUser, syncWithCloud]);

  // Debounced workspace push (never writes on keystrokes)
  useEffect(() => {
    if (!authReady || !cloudUser || !initialCloudSyncedRef.current || suppressCloudPushRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      setSyncStatus('syncing');
      pushWorkspaceState(cloudUser.uid, { preferences: prefs, prices, stockTons })
        .then(() => {
          setLastSyncAt(new Date().toISOString());
          setSyncStatus('synced');
        })
        .catch((err) => {
          setSyncStatus('error');
          setSyncError(err instanceof Error ? err.message : 'Cloud push failed');
        });
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [authReady, cloudUser, prefs, prices, stockTons]);

  const handleSignInCloud = useCallback(async () => {
    setSyncError(null);
    try {
      await signInWithGoogleCloud();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Google Sign-In failed');
    }
  }, []);

  const handleSignOutCloud = useCallback(async () => {
    setSyncError(null);
    await signOutCloud();
    initialCloudSyncedRef.current = false;
    setSyncStatus('idle');
    setLastSyncAt(null);
  }, []);

  // Solve reactively via pure LP engine
  const result = useMemo(
    () => formulateRation(config, catalogState.catalog),
    [config, catalogState.catalog]
  );

  const selectedVessel = useMemo(
    () => result.rows.find((r) => r.id === selectedVesselId) ?? null,
    [result.rows, selectedVesselId]
  );

  const speciesLabel = useCallback(
    (sp: Species) =>
      sp === 'aves'
        ? t(lang, 'speciesAves')
        : sp === 'cerdos'
        ? t(lang, 'speciesCerdos')
        : t(lang, 'speciesVacunos'),
    [lang]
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
      const next = buildConfigFromPreset(getDefaultPreset(species), prices);
      setConfig({ ...next, currency: prefs.currency, exchangeRate: prefs.fxRatesPYG.USD });
    },
    [prices, prefs.currency, prefs.fxRatesPYG.USD]
  );

  const handleLoadPreset = useCallback(
    (preset: RecipePreset) => {
      setSelectedVesselId(null);
      const next = buildConfigFromPreset(preset, prices);
      setConfig({ ...next, currency: prefs.currency, exchangeRate: prefs.fxRatesPYG.USD });
      setView('formulate');
    },
    [prices, prefs.currency, prefs.fxRatesPYG.USD]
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
      if (authReady && cloudUser) {
        void saveCloudScenario(cloudUser.uid, sc)
          .then(() => setLastSyncAt(new Date().toISOString()))
          .catch((err) => setSyncError(err instanceof Error ? err.message : 'Sync error'));
      }
    },
    [authReady, cloudUser, config, result]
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

  const handleDeleteScenario = useCallback(
    (id: string) => {
      setScenarios((prev) => {
        const next = prev.filter((x) => x.id !== id);
        saveScenarios(next);
        return next;
      });
      if (authReady && cloudUser) {
        void deleteCloudScenario(cloudUser.uid, id)
          .then(() => setLastSyncAt(new Date().toISOString()))
          .catch((err) => setSyncError(err instanceof Error ? err.message : 'Delete sync error'));
      }
    },
    [authReady, cloudUser]
  );

  const handleSaveIngredient = useCallback(
    (ing: Ingredient, pricePYG: number) => {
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
      if (authReady && cloudUser) {
        void saveCloudIngredient(cloudUser.uid, ing)
          .then(() => setLastSyncAt(new Date().toISOString()))
          .catch((err) => setSyncError(err instanceof Error ? err.message : 'Ingredient sync error'));
      }
    },
    [authReady, cloudUser]
  );

  const handleResetIngredient = useCallback(
    (id: string) => {
      resetIngredientOverride(id);
      setCatalogState(loadMergedCatalog());
      if (authReady && cloudUser) {
        void deleteCloudIngredient(cloudUser.uid, id)
          .then(() => setLastSyncAt(new Date().toISOString()))
          .catch((err) => setSyncError(err instanceof Error ? err.message : 'Ingredient reset sync error'));
      }
    },
    [authReady, cloudUser]
  );

  const handleImportLabBatch = useCallback(
    (rows: ParsedBromatologyRow[]) => {
      if (rows.length === 0) return;
      const pricePatch: Record<string, number> = {};
      const stockPatch: Record<string, number> = {};

      for (const r of rows) {
        saveIngredientOverride(r.ingredient);
        if (r.pricePYG != null) pricePatch[r.ingredient.id] = r.pricePYG;
        if (r.stockTons != null) stockPatch[r.ingredient.id] = r.stockTons;
      }
      setCatalogState(loadMergedCatalog());

      if (Object.keys(pricePatch).length > 0) {
        setPrices((prev) => {
          const next = { ...prev, ...pricePatch };
          savePrices(next);
          return next;
        });
        setConfig((prev) => ({
          ...prev,
          prices: { ...prev.prices, ...pricePatch },
        }));
      }

      if (Object.keys(stockPatch).length > 0) {
        setStockTons((prev) => {
          const next = { ...prev, ...stockPatch };
          saveStockTons(next);
          return next;
        });
      }

      if (authReady && cloudUser) {
        void Promise.all(rows.map((r) => saveCloudIngredient(cloudUser.uid, r.ingredient)))
          .then(() => setLastSyncAt(new Date().toISOString()))
          .catch((err) => setSyncError(err instanceof Error ? err.message : 'Lab batch sync error'));
      }
    },
    [authReady, cloudUser]
  );

  const handleShareScenario = useCallback(
    async (sc: SavedScenario): Promise<string | null> => {
      if (!authReady || !cloudUser) return null;
      const shareId = await publishSharedFormula(cloudUser.uid, sc, prefs.facilityName);
      setLastSyncAt(new Date().toISOString());
      return `${window.location.origin}/?share=${encodeURIComponent(shareId)}`;
    },
    [authReady, cloudUser, prefs.facilityName]
  );

  const handleCreateIngredient = () => {
    setIsCreatingNew(true);
    setEditingIng({
      id: `custom_${Date.now()}`,
      name: '',
      category: 'energetico',
      source: 'Custom',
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
    { id: 'studio', label: t(lang, 'navStudio'), icon: Box },
    { id: 'formulate', label: t(lang, 'navFormulate'), icon: Sliders },
    { id: 'ingredients', label: t(lang, 'navIngredients'), icon: Database },
    { id: 'scenarios', label: t(lang, 'navScenarios'), icon: FolderKanban },
    { id: 'settings', label: t(lang, 'navSettings'), icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
      {/* Top Bar Contract: strictly 3 zones, single line, zero clutter */}
      <header className="sticky top-0 z-30 h-[56px] bg-[var(--color-surface)]/95 border-b border-[var(--color-hairline)] flex items-center justify-between gap-8 px-4 sm:px-6 pt-safe">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => setView('studio')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] rounded-lg"
        >
          <img
            src={APP_ICON_URL}
            alt=""
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-md object-cover shrink-0 border border-[var(--color-hairline)]"
          />
          <span className="text-base font-semibold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0">
            AgroFeed Studio
          </span>
        </button>

        {/* Zone 2: 5 concise single-line text nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium" aria-label="Main navigation">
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

        {/* Zone 3: Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton lang={lang} />
          <button
            type="button"
            onClick={() => setView('formulate')}
            className="min-h-[38px] px-4 rounded-lg bg-[var(--color-accent)] text-[#04140e] dark:text-[#04140e] text-xs sm:text-sm font-semibold hover:bg-[var(--color-accent-hover)] whitespace-nowrap shrink-0 transition-colors"
            style={prefs.theme === 'light' ? { color: '#ffffff' } : undefined}
          >
            {view === 'formulate' ? t(lang, 'ctaEditing') : t(lang, 'ctaFormulate')}
          </button>
        </div>
      </header>

      {/* Shared Formula Snapshot Banner (?share=...) */}
      {sharedBanner && (
        <div
          role="status"
          className={`px-4 sm:px-6 py-2.5 border-b border-[var(--color-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs ${
            sharedBanner.notFound
              ? 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]'
              : 'bg-[var(--color-accent-soft)] text-[var(--color-ink)]'
          }`}
        >
          <span>
            {sharedBanner.notFound
              ? t(lang, 'sharedNotFound')
              : `${t(lang, 'sharedBannerTitle')}: ${sharedBanner.nombre}${sharedBanner.facilityName ? ` · ${sharedBanner.facilityName}` : ''}`}
          </span>
          <div className="flex items-center gap-2">
            {!sharedBanner.notFound && (
              <button
                type="button"
                onClick={() => {
                  handleSaveScenario(sharedBanner.nombre || 'Shared Formula');
                  setSharedBanner(null);
                  window.history.replaceState({}, '', window.location.pathname);
                }}
                className="min-h-[30px] px-3 rounded-md bg-[var(--color-accent)] text-white dark:text-[#04140e] font-semibold whitespace-nowrap"
              >
                {t(lang, 'sharedCloneBtn')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSharedBanner(null);
                window.history.replaceState({}, '', window.location.pathname);
              }}
              className="min-h-[30px] px-2.5 rounded-md border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink)] whitespace-nowrap"
            >
              {t(lang, 'btnClose')}
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col">
        {view === 'studio' && (
          <div className="relative flex-1 min-h-[calc(100vh-56px)] bg-[var(--color-studio-bg)] overflow-hidden">
            {/* Subtle atmospheric studio backdrop behind 3D canvas */}
            <img
              src={HERO_STUDIO_URL}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-[0.06] dark:opacity-[0.14] pointer-events-none select-none"
            />

            {/* Full unobstructed 3D Studio Canvas */}
            <div className="absolute inset-0">
              <RationStudio3D
                rows={result.rows}
                viewMode={studioMode}
                selectedId={selectedVesselId}
                onSelectRow={setSelectedVesselId}
                resetSignal={resetCamSignal}
                theme={prefs.theme}
              />
            </div>

            {/* Minimal top-left precision title & live cost readout */}
            <div className="absolute top-5 left-5 right-5 sm:right-auto sm:top-8 sm:left-9 max-w-md pointer-events-none select-none z-10">
              <p className="text-xs font-mono text-[var(--color-brass)] tracking-wide">
                {activeStandard.shortLabel} · {prefs.currency} · {prefs.energyUnit}/kg
              </p>
              <h1 className="mt-1.5 text-[22px] sm:text-4xl font-semibold tracking-tight text-[var(--color-ink)] leading-[1.14] [text-wrap:balance]">
                {t(lang, 'studioTitle')}
              </h1>
              <p className="mt-2 text-xs sm:text-sm text-[var(--color-ink-muted)] font-mono tabular-nums">
                {speciesLabel(config.species)} · {config.phase} · {result.basis} ·{' '}
                {result.feasible
                  ? `${formatMoneyIntl(result.costPerKgBasisPYG, prefs.currency, prefs.fxRatesPYG, undefined, lang)}/kg`
                  : t(lang, 'studioInfeasible')}
              </p>
            </div>

            {/* Compact top-right telemetry readout on desktop */}
            {result.feasible && (
              <div className="hidden lg:flex absolute top-8 right-9 z-10 items-center gap-6 px-5 py-3.5 rounded-2xl bg-[var(--color-surface)]/92 border border-[var(--color-hairline)] pointer-events-none select-none">
                <div>
                  <span className="text-[11px] text-[var(--color-ink-muted)] block">{t(lang, 'kpiCostTon')}</span>
                  <span className="text-base font-mono tabular-nums font-semibold text-[var(--color-ink)]">
                    {formatMoneyIntl(result.costPerTonBasisPYG, prefs.currency, prefs.fxRatesPYG, prefs.currency === 'PYG' ? 0 : 2, lang)}
                  </span>
                </div>
                <div className="w-px h-8 bg-[var(--color-hairline)]" />
                <div>
                  <span className="text-[11px] text-[var(--color-ink-muted)] block">{t(lang, 'kpiBalance')}</span>
                  <span className="text-base font-mono tabular-nums font-semibold text-[var(--color-accent)]">
                    {result.semaphore.ok}/{result.nutrients.length}
                  </span>
                </div>
                <div className="w-px h-8 bg-[var(--color-hairline)]" />
                <div>
                  <span className="text-[11px] text-[var(--color-ink-muted)] block">{t(lang, 'kpiStatus')}</span>
                  <span className="text-sm font-semibold text-[var(--color-ink)]">
                    {result.feasibilityLevel === 'factible'
                      ? t(lang, 'statusFeasible')
                      : result.feasibilityLevel === 'relajado'
                      ? t(lang, 'statusRelaxed')
                      : t(lang, 'statusInfeasible')}
                  </span>
                </div>
              </div>
            )}

            {/* Collapsible bottom dock (solid/translucent fill — no backdrop blur over WebGL) */}
            <div
              className={`fixed md:absolute left-1/2 -translate-x-1/2 bottom-[66px] md:bottom-6 z-20 w-[min(880px,94vw)] transition-transform duration-200 ${
                dockCollapsed ? 'translate-y-[calc(100%-36px)]' : 'translate-y-0'
              }`}
            >
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setDockCollapsed((c) => !c)}
                  aria-expanded={!dockCollapsed}
                  className="inline-flex items-center gap-1.5 h-8 px-4 rounded-t-xl bg-[var(--color-surface)]/95 border border-b-0 border-[var(--color-hairline)] text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                >
                  {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {dockCollapsed ? t(lang, 'studioShowControls') : t(lang, 'studioHideControls')}
                </button>
              </div>

              <div className="rounded-2xl rounded-t-none sm:rounded-t-2xl bg-[var(--color-surface)]/95 border border-[var(--color-hairline)] p-3 sm:p-4 shadow-lg space-y-3">
                {selectedVessel && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-hairline)] text-xs sm:text-sm">
                    <span className="font-medium text-[var(--color-ink)] truncate">
                      {selectedVessel.name}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--color-ink-muted)]">
                      {selectedVessel.pct.toFixed(2)}% ({result.basis}) ·{' '}
                      {formatMoneyIntl(selectedVessel.costPerKgBasisPYG, prefs.currency, prefs.fxRatesPYG, undefined, lang)}/kg ·{' '}
                      {selectedVessel.costSharePct.toFixed(1)}% {t(lang, 'studioCostShare')}
                    </span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
                    <div className="grid grid-cols-3 sm:flex items-center gap-0.5 p-0.5 sm:p-1 rounded-xl bg-[var(--color-surface-muted)]">
                      {(['aves', 'cerdos', 'vacunos'] as const).map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => handleChangeSpecies(sp)}
                          className={`min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                            config.species === sp
                              ? 'bg-[var(--color-surface)] text-[var(--color-ink)]'
                              : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                          }`}
                        >
                          {speciesLabel(sp)}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-4 sm:flex items-center gap-0.5 p-0.5 sm:p-1 rounded-xl bg-[var(--color-surface-muted)]">
                      {(
                        [
                          ['silos', t(lang, 'studioModeSilos')],
                          ['mezcla', t(lang, 'studioModeMezcla')],
                          ['despiece', t(lang, 'studioModeDespiece')],
                          ['batida', t(lang, 'studioModeBatida')],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setStudioMode(id)}
                          className={`min-h-[34px] sm:min-h-[36px] px-1.5 sm:px-3 text-[11px] sm:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                            studioMode === id
                              ? 'bg-[var(--color-ink)] text-[var(--color-canvas)]'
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
                      aria-label={t(lang, 'studioResetCamera')}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('formulate')}
                      className="flex-1 sm:flex-none min-h-[36px] px-4 rounded-lg bg-[var(--color-accent)] text-[#04140e] text-xs sm:text-sm font-semibold hover:bg-[var(--color-accent-hover)] whitespace-nowrap"
                      style={prefs.theme === 'light' ? { color: '#ffffff' } : undefined}
                    >
                      {t(lang, 'studioAdjustFormula')}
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
            prefs={prefs}
            onChangePrefs={handlePrefsChange}
            onChangeConfig={setConfig}
            onChangeSpecies={handleChangeSpecies}
            onPriceChange={handlePriceChange}
            onFormulateNow={() => setConfig((prev) => ({ ...prev }))}
            onSaveScenario={handleSaveScenario}
            onExportOutcome={setExportOutcome}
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
            prefs={prefs}
            onPriceChange={handlePriceChange}
            onStockChange={handleStockChange}
            onEdit={(ing) => {
              setIsCreatingNew(false);
              setEditingIng(ing);
            }}
            onCreateNew={handleCreateIngredient}
            onImportLabBatch={handleImportLabBatch}
          />
        )}

        {view === 'scenarios' && (
          <ScenariosView
            scenarios={scenarios}
            catalog={catalogState.catalog}
            prices={prices}
            stockTons={stockTons}
            cloudSignedIn={Boolean(authReady && cloudUser)}
            prefs={prefs}
            onLoadPreset={handleLoadPreset}
            onLoadScenario={handleLoadScenario}
            onDeleteScenario={handleDeleteScenario}
            onShareScenario={handleShareScenario}
            onExportOutcome={setExportOutcome}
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

        {view === 'settings' && (
          <SettingsView
            prefs={prefs}
            onChangePrefs={handlePrefsChange}
            onExportOutcome={setExportOutcome}
            cloudUser={cloudUser}
            authReady={authReady}
            syncStatus={syncStatus}
            lastSyncAt={lastSyncAt}
            syncError={syncError}
            onSignInCloud={() => void handleSignInCloud()}
            onSignOutCloud={() => void handleSignOutCloud()}
            onSyncNow={() => {
              if (cloudUser) void syncWithCloud(cloudUser);
            }}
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

      {/* Mobile Bottom Tab Bar (56px height -> header 56 + bottom 56 = 112px <= 15% of mobile viewport) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-[56px] bg-[var(--color-surface)] border-t border-[var(--color-hairline)] grid grid-cols-5 items-center pb-safe"
        aria-label="Mobile navigation"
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
              <Icon className="w-[18px] h-[18px]" />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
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
        lang={lang}
        onClose={() => {
          setEditingIng(null);
          setIsCreatingNew(false);
        }}
        onSave={handleSaveIngredient}
        onReset={handleResetIngredient}
      />

      {/* Export Preview / Copy / Share Modal */}
      <ExportPreviewModal
        outcome={exportOutcome}
        lang={lang}
        onClose={() => setExportOutcome(null)}
      />

      <OfflineIndicator lang={lang} />
    </div>
  );
}
