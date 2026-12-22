import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Download,
  FileText,
  GitCompare,
  Layers,
  Share2,
  Trash2,
  TrendingDown,
  Upload,
} from 'lucide-react';
import { PRESET_RECIPES, SPECIES_IMAGES } from '../data';
import {
  formatEnergy,
  formatMoneyIntl,
  type AppPreferences,
} from '../domain/preferences';
import { t } from '../i18n';
import { calculateMultiBlend } from '../core/analytics';
import { solveMultiBlendSiloLP } from '../core/solver/multi-blend-lp';
import { compareSavingsAgainstManualCost, compareSavingsAgainstScenario } from '../core/savings';
import { buildBackupPayload, restoreFromBackupPayload } from '../core/storage';
import { buildMultiBlendCSV, exportMultiBlendPDFAsync } from '../io/exporters';
import { saveTextExport, type ExportOutcome } from '../io/native-export';
import type { Ingredient, MultiBlendItem, RecipePreset, SavedScenario } from '../domain/types';

interface ScenariosViewProps {
  scenarios: SavedScenario[];
  catalog: Ingredient[];
  prices: Record<string, number>;
  stockTons: Record<string, number>;
  cloudSignedIn: boolean;
  prefs: AppPreferences;
  onLoadPreset: (preset: RecipePreset) => void;
  onLoadScenario: (scenario: SavedScenario) => void;
  onDeleteScenario: (id: string) => void;
  onShareScenario?: (scenario: SavedScenario) => Promise<string | null>;
  onExportOutcome?: (outcome: ExportOutcome) => void;
  onBackupRestored: () => void;
}

export default function ScenariosView({
  scenarios,
  catalog,
  prices,
  stockTons,
  cloudSignedIn,
  prefs,
  onLoadPreset,
  onLoadScenario,
  onDeleteScenario,
  onShareScenario,
  onExportOutcome,
  onBackupRestored,
}: ScenariosViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [blendTons, setBlendTons] = useState<Record<string, number>>({});
  const [showSiloLp, setShowSiloLp] = useState(false);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [savingsOptId, setSavingsOptId] = useState<string>('');
  const [savingsBaseId, setSavingsBaseId] = useState<string>('manual');
  const [manualBasePriceKg, setManualBasePriceKg] = useState<number>(3850);
  const [monthlyTons, setMonthlyTons] = useState<number>(20);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const lang = prefs.language;
  const en = lang === 'en';
  const currency = prefs.currency;
  const exchangeRate = prefs.fxRatesPYG.USD;

  const savingsResult = useMemo(() => {
    if (scenarios.length === 0) return null;
    const opt = scenarios.find((s) => s.id === savingsOptId) ?? scenarios[0];
    if (!opt) return null;
    if (savingsBaseId !== 'manual') {
      const base = scenarios.find((s) => s.id === savingsBaseId && s.id !== opt.id);
      if (base) return compareSavingsAgainstScenario(base, opt, monthlyTons);
    }
    return compareSavingsAgainstManualCost(
      en ? 'Current commercial feed' : 'Ración comercial actual',
      manualBasePriceKg,
      opt,
      monthlyTons
    );
  }, [scenarios, savingsOptId, savingsBaseId, manualBasePriceKg, monthlyTons, en]);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const compared = useMemo(
    () => compareIds.map((id) => scenarios.find((s) => s.id === id)).filter((s): s is SavedScenario => Boolean(s)),
    [compareIds, scenarios]
  );

  const lowestCostPerTon = useMemo(() => {
    if (compared.length === 0) return 0;
    return Math.min(...compared.map((s) => s.result.costPerTonBasisPYG));
  }, [compared]);

  const blendItems: MultiBlendItem[] = useMemo(
    () =>
      scenarios
        .filter((s) => (blendTons[s.id] ?? 0) > 0)
        .map((s) => ({
          scenarioId: s.id,
          nombre: s.nombre,
          species: s.config.species,
          tons: blendTons[s.id] ?? 0,
        })),
    [scenarios, blendTons]
  );

  const blendResult = useMemo(
    () => calculateMultiBlend(blendItems, scenarios),
    [blendItems, scenarios]
  );

  const siloLpResult = useMemo(() => {
    if (!showSiloLp || blendItems.length === 0) return null;
    return solveMultiBlendSiloLP(
      blendItems.map((b) => ({ scenarioId: b.scenarioId, tons: b.tons })),
      scenarios,
      catalog,
      stockTons,
      prices
    );
  }, [showSiloLp, blendItems, scenarios, catalog, stockTons, prices]);

  const handleImportFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = restoreFromBackupPayload(text);
      setBackupFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) onBackupRestored();
    };
    reader.readAsText(file);
  };

  const formatScenarioEnergy = (sc: SavedScenario) => {
    if (sc.result.species === 'vacunos') {
      const mcal = sc.result.supply.em_rum_mcal_kg;
      return mcal != null ? formatEnergy(mcal * 1000, prefs.energyUnit) : '—';
    }
    const kcal = sc.result.supply.em_kcal_kg;
    return kcal != null ? formatEnergy(kcal, prefs.energyUnit) : '—';
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12 space-y-12">
      {/* Saved Scenarios */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--color-hairline)]">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
              {t(lang, 'scenariosTitle')}
            </h1>
            <p className="text-sm text-[var(--color-ink-muted)] mt-1">
              {t(lang, 'scenariosSubtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const outcome = await saveTextExport(
                  `AgroFeed_Backup_${new Date().toISOString().slice(0, 10)}.json`,
                  buildBackupPayload(),
                  'application/json'
                );
                onExportOutcome?.(outcome);
                setBackupFeedback({ ok: true, msg: t(lang, 'backupDownloaded') });
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
            >
              <Download className="w-3.5 h-3.5" />
              {t(lang, 'exportBackup')}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
            >
              <Upload className="w-3.5 h-3.5" />
              {t(lang, 'importBackup')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                handleImportFile(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {backupFeedback && (
          <div
            role="status"
            className={`mt-4 px-4 py-2.5 rounded-xl text-xs font-medium border ${
              backupFeedback.ok
                ? 'bg-[var(--color-accent)]/10 border-[var(--color-accent)]/35 text-[var(--color-ink)]'
                : 'bg-[var(--color-danger)]/10 border-[var(--color-danger)]/35 text-[var(--color-danger)]'
            }`}
          >
            {backupFeedback.msg}
          </div>
        )}

        {scenarios.length === 0 ? (
          <p className="text-sm text-[var(--color-ink-muted)] py-8">
            {t(lang, 'noScenariosYet')}
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[var(--color-hairline)] border-b border-[var(--color-hairline)]">
            {scenarios.map((sc) => {
              const isCmp = compareIds.includes(sc.id);
              return (
                <div key={sc.id} className="py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleCompare(sc.id)}
                      aria-pressed={isCmp}
                      aria-label={`${t(lang, 'compareBtn')} ${sc.nombre}`}
                      className={`mt-1 min-h-[28px] px-2.5 rounded-md border text-[11px] font-medium shrink-0 transition-colors ${
                        isCmp
                          ? 'bg-[var(--color-accent)] text-white dark:text-[#04140e] border-[var(--color-accent)] font-semibold'
                          : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] border-[var(--color-hairline)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {isCmp ? t(lang, 'comparingBtn') : t(lang, 'compareBtn')}
                    </button>
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--color-ink)] truncate">{sc.nombre}</div>
                      <div className="text-xs text-[var(--color-ink-muted)] mt-0.5">
                        {sc.config.species} · {sc.config.phase} · {sc.result.basis} ·{' '}
                        <span className="font-mono tabular-nums text-[var(--color-ink)]">
                          {formatMoneyIntl(sc.result.costPerKgBasisPYG, currency, prefs.fxRatesPYG, undefined, lang)}/kg
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-[var(--color-ink-muted)]">
                      <span className="hidden sm:inline">{t(lang, 'batchTonLabel')} (t)</span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        aria-label={`${sc.nombre} tons`}
                        value={blendTons[sc.id] ?? ''}
                        placeholder="0"
                        onChange={(e) =>
                          setBlendTons({ ...blendTons, [sc.id]: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-16 h-9 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => onLoadScenario(sc)}
                      className="min-h-[38px] px-3.5 rounded-lg bg-[var(--color-ink)] text-[var(--color-canvas)] text-xs font-semibold whitespace-nowrap"
                    >
                      {t(lang, 'loadBtn')}
                    </button>

                    {onShareScenario && (
                      <button
                        type="button"
                        disabled={sharingId === sc.id}
                        aria-label={`${t(lang, 'shareLinkBtn')} ${sc.nombre}`}
                        title={cloudSignedIn ? t(lang, 'shareLinkBtn') : t(lang, 'shareNeedsCloud')}
                        onClick={async () => {
                          if (!cloudSignedIn) {
                            setBackupFeedback({ ok: false, msg: t(lang, 'shareNeedsCloud') });
                            return;
                          }
                          setSharingId(sc.id);
                          try {
                            const url = await onShareScenario(sc);
                            if (url) {
                              let copied = false;
                              if (navigator.clipboard?.writeText) {
                                try {
                                  await navigator.clipboard.writeText(url);
                                  copied = true;
                                } catch {
                                  copied = false;
                                }
                              }
                              setBackupFeedback({
                                ok: true,
                                msg: copied ? `${t(lang, 'shareLinkCopied')} ${url}` : url,
                              });
                            }
                          } catch (err) {
                            setBackupFeedback({
                              ok: false,
                              msg: err instanceof Error ? err.message : 'Share error',
                            });
                          } finally {
                            setSharingId(null);
                          }
                        }}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-accent)] hover:bg-[var(--color-surface-muted)] disabled:opacity-50"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    )}

                    {confirmDeleteId === sc.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteScenario(sc.id);
                          setCompareIds((prev) => prev.filter((x) => x !== sc.id));
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-[var(--color-danger)] text-white text-xs font-semibold"
                      >
                        {t(lang, 'confirmBtn')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(sc.id)}
                        aria-label={`Delete ${sc.nombre}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Side-by-side Scenario Comparator */}
        {compared.length >= 2 && (
          <div className="mt-6 p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-[var(--color-accent)]" />
                <h2 className="text-base font-semibold text-[var(--color-ink)]">
                  {t(lang, 'comparatorTitle')} ({compared.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                {t(lang, 'clearFilters')}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                    <th className="py-2 pr-3 font-medium">{t(lang, 'metricLabel')}</th>
                    {compared.map((sc) => (
                      <th key={sc.id} className="py-2 px-3 font-medium text-right">
                        {sc.nombre}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-hairline)] font-mono tabular-nums text-xs">
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">{t(lang, 'kpiCostTon')}</td>
                    {compared.map((sc) => {
                      const best = sc.result.costPerTonBasisPYG === lowestCostPerTon;
                      return (
                        <td
                          key={sc.id}
                          className={`py-2.5 px-3 text-right font-semibold ${best ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink)]'}`}
                        >
                          {formatMoneyIntl(sc.result.costPerTonBasisPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">{t(lang, 'diffVsBest')}</td>
                    {compared.map((sc) => {
                      const diff = sc.result.costPerTonBasisPYG - lowestCostPerTon;
                      return (
                        <td key={sc.id} className="py-2.5 px-3 text-right text-[var(--color-ink-muted)]">
                          {diff === 0
                            ? t(lang, 'optimalLabel')
                            : `+${formatMoneyIntl(diff, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}/t`}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">
                      {en ? 'Crude protein (%)' : 'Proteína bruta (%)'}
                    </td>
                    {compared.map((sc) => (
                      <td key={sc.id} className="py-2.5 px-3 text-right">
                        {sc.result.supply.pb_total_pct ?? '—'}%
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">
                      {t(lang, 'colEnergy')} ({prefs.energyUnit}/kg)
                    </td>
                    {compared.map((sc) => (
                      <td key={sc.id} className="py-2.5 px-3 text-right whitespace-nowrap">
                        {formatScenarioEnergy(sc)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">Ca / P %</td>
                    {compared.map((sc) => (
                      <td key={sc.id} className="py-2.5 px-3 text-right">
                        {sc.result.supply.ca_total_pct ?? '—'} /{' '}
                        {sc.result.species === 'vacunos'
                          ? sc.result.supply.p_total_pct ?? '—'
                          : sc.result.supply.p_disp_pct ?? '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">{t(lang, 'kpiStatus')}</td>
                    {compared.map((sc) => (
                      <td key={sc.id} className="py-2.5 px-3 text-right font-sans capitalize">
                        {sc.result.feasibilityLevel}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Multi-Blend Summary + Async Native Exports */}
        {blendResult.totalTons > 0 && (
          <div className="mt-6 p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--color-accent)]" />
                <h2 className="text-base font-semibold text-[var(--color-ink)]">
                  {t(lang, 'multiBlendTitle')} ({blendResult.totalTons} t)
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs sm:text-sm font-mono tabular-nums text-[var(--color-ink)] mr-2">
                  {t(lang, 'totalLabel')}:{' '}
                  {formatMoneyIntl(blendResult.totalCostPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)} ·{' '}
                  <span className="text-[var(--color-ink-muted)]">
                    {t(lang, 'avgLabel')}{' '}
                    {formatMoneyIntl(blendResult.avgCostPerTonPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}/t
                  </span>
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    const outcome = await saveTextExport(
                      `AgroFeed_Purchasing_${blendResult.totalTons}t.csv`,
                      buildMultiBlendCSV(blendResult, currency, exchangeRate, prefs),
                      'text/csv;charset=utf-8'
                    );
                    onExportOutcome?.(outcome);
                  }}
                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[var(--color-hairline)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const outcome = await exportMultiBlendPDFAsync(blendResult, currency, exchangeRate, prefs);
                    onExportOutcome?.(outcome);
                  }}
                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[var(--color-hairline)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
                >
                  <FileText className="w-3.5 h-3.5" /> PDF
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                    <th className="py-2 pr-3 font-medium">{t(lang, 'colIngredient')}</th>
                    <th className="py-2 px-2 font-medium text-right">{en ? 'Total kg' : 'kg totales'}</th>
                    <th className="py-2 px-2 font-medium text-right">%</th>
                    <th className="py-2 pl-2 font-medium text-right">{t(lang, 'totalLabel')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-hairline)]">
                  {blendResult.ingredients.slice(0, 15).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 pr-3 text-[var(--color-ink)]">{row.name}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        {row.kg.toLocaleString(en ? 'en-US' : 'es-PY')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)]">
                        {row.sharePct.toFixed(1)}%
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums">
                        {formatMoneyIntl(row.costPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-3 border-t border-[var(--color-hairline)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--color-ink-muted)]">
                  {t(lang, 'siloLpDesc')}
                </span>
                <button
                  type="button"
                  onClick={() => setShowSiloLp((v) => !v)}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    showSiloLp
                      ? 'bg-[var(--color-accent)] text-white dark:text-[#04140e]'
                      : 'border border-[var(--color-accent)] text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)]'
                  }`}
                >
                  <Boxes className="w-3.5 h-3.5" />
                  {t(lang, 'siloLpBtn')}
                </button>
              </div>

              {siloLpResult && (
                <div className="p-4 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--color-ink)]">
                        {t(lang, 'siloLpTitle')}
                      </h3>
                      {siloLpResult.warnings.map((w, idx) => (
                        <p key={idx} className="text-xs text-[var(--color-warn)] flex items-center gap-1.5 mt-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {w}
                        </p>
                      ))}
                    </div>
                    {siloLpResult.feasible && (
                      <div className="text-right font-mono tabular-nums text-xs">
                        <div className="text-[var(--color-ink)] font-semibold">
                          {formatMoneyIntl(siloLpResult.optimizedTotalCostPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}
                        </div>
                        <div className={siloLpResult.deltaCostPYG <= 0 ? 'text-[var(--color-accent)]' : 'text-[var(--color-brass)]'}>
                          Δ {siloLpResult.deltaCostPYG >= 0 ? '+' : ''}
                          {formatMoneyIntl(siloLpResult.deltaCostPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}
                        </div>
                      </div>
                    )}
                  </div>

                  {siloLpResult.siloUsage.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="text-left text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                            <th className="py-1.5 pr-3 font-medium">{t(lang, 'colIngredient')}</th>
                            <th className="py-1.5 px-2 font-medium text-right">{t(lang, 'siloUsedCol')}</th>
                            <th className="py-1.5 pl-2 font-medium text-right">{t(lang, 'kpiStatus')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--color-hairline)] font-mono tabular-nums">
                          {siloLpResult.siloUsage.slice(0, 10).map((su) => (
                            <tr key={su.id}>
                              <td className="py-1.5 pr-3 font-sans text-[var(--color-ink)]">{su.name}</td>
                              <td className="py-1.5 px-2 text-right">
                                {su.usedTons.toFixed(2)} t / {su.stockTons != null ? `${su.stockTons.toFixed(2)} t` : '∞'}
                              </td>
                              <td className="py-1.5 pl-2 text-right font-sans">
                                {su.shortageTons > 0 ? (
                                  <span className="text-[var(--color-danger)] font-semibold">
                                    +{su.shortageTons.toFixed(2)} t ({t(lang, 'siloShortageBadge')})
                                  </span>
                                ) : su.utilizationPct != null ? (
                                  <span className="text-[var(--color-accent)]">{su.utilizationPct.toFixed(0)}%</span>
                                ) : (
                                  <span className="text-[var(--color-ink-muted)]">{t(lang, 'siloUnconstrained')}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Savings Calculator */}
        {savingsResult && (
          <div className="mt-6 p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-4">
            <div className="flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-[var(--color-accent)]" />
              <h2 className="text-base font-semibold text-[var(--color-ink)]">
                {t(lang, 'savingsTitle')}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <label className="block">
                <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">
                  {t(lang, 'optFormula')}
                </span>
                <select
                  value={savingsOptId || scenarios[0]?.id || ''}
                  onChange={(e) => setSavingsOptId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs text-[var(--color-ink)]"
                >
                  {scenarios.map((sc) => (
                    <option key={sc.id} value={sc.id}>{sc.nombre}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">
                  {t(lang, 'compareAgainst')}
                </span>
                <select
                  value={savingsBaseId}
                  onChange={(e) => setSavingsBaseId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs text-[var(--color-ink)]"
                >
                  <option value="manual">{t(lang, 'manualCommercial')} (PYG/kg)</option>
                  {scenarios
                    .filter((sc) => sc.id !== (savingsOptId || scenarios[0]?.id))
                    .map((sc) => (
                      <option key={sc.id} value={sc.id}>{sc.nombre}</option>
                    ))}
                </select>
              </label>

              {savingsBaseId === 'manual' ? (
                <label className="block">
                  <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">
                    {t(lang, 'currentPriceLabel')} (PYG/kg)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={manualBasePriceKg}
                    onChange={(e) => setManualBasePriceKg(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                  />
                </label>
              ) : (
                <div className="hidden sm:block" />
              )}

              <label className="block">
                <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">
                  {t(lang, 'monthlyTonsLabel')} (t)
                </span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={monthlyTons}
                  onChange={(e) => setMonthlyTons(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">{t(lang, 'diffPerKg')}</span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.deltaPerKgPYG >= 0 ? 'text-[var(--color-accent)]' : 'text-[var(--color-danger)]'}`}>
                  {savingsResult.deltaPerKgPYG >= 0 ? '+' : ''}
                  {formatMoneyIntl(savingsResult.deltaPerKgPYG, currency, prefs.fxRatesPYG, undefined, lang)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">{t(lang, 'savingsPerTon')}</span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.deltaPerTonPYG >= 0 ? 'text-[var(--color-accent)]' : 'text-[var(--color-danger)]'}`}>
                  {formatMoneyIntl(savingsResult.deltaPerTonPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">{t(lang, 'monthlySavings')}</span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.monthlySavingsPYG >= 0 ? 'text-[var(--color-accent)]' : 'text-[var(--color-danger)]'}`}>
                  {formatMoneyIntl(savingsResult.monthlySavingsPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">
                  {t(lang, 'annualSavings')} ({savingsResult.savingsPct.toFixed(1)}%)
                </span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.annualSavingsPYG >= 0 ? 'text-[var(--color-accent)]' : 'text-[var(--color-danger)]'}`}>
                  {formatMoneyIntl(savingsResult.annualSavingsPYG, currency, prefs.fxRatesPYG, currency === 'PYG' ? 0 : 2, lang)}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Preset Recipes Catalog with AI pro renders */}
      <section className="space-y-6">
        <div className="pb-4 border-b border-[var(--color-hairline)]">
          <h2 className="text-xl font-semibold tracking-tight text-[var(--color-ink)]">
            {t(lang, 'presetsTitle')} ({PRESET_RECIPES.length})
          </h2>
          <p className="text-sm text-[var(--color-ink-muted)] mt-1">
            {t(lang, 'presetsSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {(() => {
            const aves = PRESET_RECIPES.filter((r) => r.grupo === 'aves' || r.grupo === 'codornices');
            const cerdos = PRESET_RECIPES.filter((r) => r.grupo === 'cerdos');
            const vacunos = PRESET_RECIPES.filter((r) => r.grupo === 'vacunos');
            const interleaved: RecipePreset[] = [];
            const maxLen = Math.max(aves.length, cerdos.length, vacunos.length);
            for (let i = 0; i < maxLen; i++) {
              if (aves[i]) interleaved.push(aves[i]);
              if (cerdos[i]) interleaved.push(cerdos[i]);
              if (vacunos[i]) interleaved.push(vacunos[i]);
            }
            return interleaved;
          })().map((recipe) => {
            const img = SPECIES_IMAGES[recipe.grupo] ?? SPECIES_IMAGES.aves;
            return (
              <article
                key={recipe.id}
                className="flex flex-col rounded-2xl overflow-hidden bg-[var(--color-surface)] border border-[var(--color-hairline)]"
              >
                <div className="aspect-[4/3] w-full bg-[var(--color-studio-bg)] overflow-hidden">
                  <img
                    src={img}
                    alt={recipe.nombre}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </div>
                <div className="flex flex-col flex-1 p-5">
                  <p className="text-xs text-[var(--color-brass)] font-mono capitalize">
                    {recipe.grupo} · {recipe.ingredientes.length} {t(lang, 'ingredientsCount')}
                  </p>
                  <h3 className="text-base font-semibold text-[var(--color-ink)] mt-1">
                    {recipe.nombre}
                  </h3>
                  <p className="text-sm text-[var(--color-ink-muted)] mt-1 line-clamp-2 flex-1">
                    {recipe.descripcion}
                  </p>
                  <button
                    type="button"
                    onClick={() => onLoadPreset(recipe)}
                    className="mt-4 w-full min-h-[42px] rounded-lg border border-[var(--color-hairline)] text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-accent)] hover:border-[var(--color-accent)] hover:text-white dark:hover:text-[#04140e] transition-colors"
                  >
                    {t(lang, 'openInFormulator')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
