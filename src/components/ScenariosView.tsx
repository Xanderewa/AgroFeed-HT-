import { useMemo, useRef, useState } from 'react';
import { Download, FileText, GitCompare, Layers, Trash2, TrendingDown, Upload } from 'lucide-react';
import { PRESET_RECIPES, SPECIES_IMAGES, formatMoney } from '../data';
import { calculateMultiBlend } from '../core/analytics';
import { compareSavingsAgainstManualCost, compareSavingsAgainstScenario } from '../core/savings';
import { buildBackupPayload, restoreFromBackupPayload } from '../core/storage';
import { buildMultiBlendCSV, downloadTextFile, exportMultiBlendPDF } from '../io/exporters';
import type { Currency, MultiBlendItem, RecipePreset, SavedScenario } from '../domain/types';

interface ScenariosViewProps {
  scenarios: SavedScenario[];
  currency: Currency;
  exchangeRate: number;
  onLoadPreset: (preset: RecipePreset) => void;
  onLoadScenario: (scenario: SavedScenario) => void;
  onDeleteScenario: (id: string) => void;
  onBackupRestored: () => void;
}

export default function ScenariosView({
  scenarios,
  currency,
  exchangeRate,
  onLoadPreset,
  onLoadScenario,
  onDeleteScenario,
  onBackupRestored,
}: ScenariosViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [blendTons, setBlendTons] = useState<Record<string, number>>({});
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [savingsOptId, setSavingsOptId] = useState<string>('');
  const [savingsBaseId, setSavingsBaseId] = useState<string>('manual');
  const [manualBasePriceKg, setManualBasePriceKg] = useState<number>(3850);
  const [monthlyTons, setMonthlyTons] = useState<number>(20);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const savingsResult = useMemo(() => {
    if (scenarios.length === 0) return null;
    const opt = scenarios.find((s) => s.id === savingsOptId) ?? scenarios[0];
    if (!opt) return null;
    if (savingsBaseId !== 'manual') {
      const base = scenarios.find((s) => s.id === savingsBaseId && s.id !== opt.id);
      if (base) return compareSavingsAgainstScenario(base, opt, monthlyTons);
    }
    return compareSavingsAgainstManualCost('Ración comercial actual', manualBasePriceKg, opt, monthlyTons);
  }, [scenarios, savingsOptId, savingsBaseId, manualBasePriceKg, monthlyTons]);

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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12 space-y-12">
      {/* Saved Scenarios */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--color-hairline)]">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
              Escenarios guardados
            </h1>
            <p className="text-sm text-[var(--color-ink-muted)] mt-1">
              Compará lado a lado, armá consolidados multi-ración o respaldá toda tu base para la APK.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                downloadTextFile(
                  `AgroFeed_Respaldo_${new Date().toISOString().slice(0, 10)}.json`,
                  buildBackupPayload(),
                  'application/json'
                );
                setBackupFeedback({ ok: true, msg: 'Respaldo completo descargado en JSON.' });
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar respaldo
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar respaldo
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
                ? 'bg-[var(--color-accent)]/10 border-[var(--color-accent)]/30 text-[var(--color-ink)]'
                : 'bg-[#b43c32]/10 border-[#b43c32]/30 text-[#7d251e]'
            }`}
          >
            {backupFeedback.msg}
          </div>
        )}

        {scenarios.length === 0 ? (
          <p className="text-sm text-[var(--color-ink-muted)] py-8">
            Todavía no guardaste escenarios propios. Formulá una ración y pulsá Guardar para compararla o combinarla en planta.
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
                      aria-label={`Comparar ${sc.nombre}`}
                      className={`mt-1 min-h-[28px] px-2 rounded-md border text-[11px] font-medium shrink-0 transition-colors ${
                        isCmp
                          ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)]'
                          : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] border-[var(--color-hairline)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {isCmp ? 'En comp.' : 'Comparar'}
                    </button>
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--color-ink)] truncate">{sc.nombre}</div>
                      <div className="text-xs text-[var(--color-ink-muted)] mt-0.5">
                        {sc.config.species} · {sc.config.phase} · Base {sc.result.basis} ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatMoney(sc.result.costPerKgBasisPYG, currency, exchangeRate)}/kg
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-[var(--color-ink-muted)]">
                      <span className="hidden sm:inline">Lote (t)</span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        aria-label={`Toneladas de ${sc.nombre} para multi-ración`}
                        value={blendTons[sc.id] ?? ''}
                        placeholder="0"
                        onChange={(e) =>
                          setBlendTons({ ...blendTons, [sc.id]: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-16 h-9 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => onLoadScenario(sc)}
                      className="min-h-[38px] px-3.5 rounded-lg bg-[var(--color-ink)] text-white text-xs font-medium whitespace-nowrap"
                    >
                      Cargar
                    </button>

                    {confirmDeleteId === sc.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteScenario(sc.id);
                          setCompareIds((prev) => prev.filter((x) => x !== sc.id));
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-[#b43c32] text-white text-xs font-medium"
                      >
                        Confirmar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(sc.id)}
                        aria-label={`Eliminar ${sc.nombre}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:text-[#b43c32] hover:bg-[var(--color-surface-muted)]"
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
                  Comparador lado a lado ({compared.length} escenarios)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="text-xs text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                Limpiar
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                    <th className="py-2 pr-3 font-medium">Indicador</th>
                    {compared.map((sc) => (
                      <th key={sc.id} className="py-2 px-3 font-medium text-right">
                        {sc.nombre}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-hairline)] font-mono tabular-nums text-xs">
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">Costo / tonelada</td>
                    {compared.map((sc) => {
                      const best = sc.result.costPerTonBasisPYG === lowestCostPerTon;
                      return (
                        <td
                          key={sc.id}
                          className={`py-2.5 px-3 text-right font-semibold ${best ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink)]'}`}
                        >
                          {formatMoney(sc.result.costPerTonBasisPYG, currency, exchangeRate, 0)}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">Diferencia vs. mejor</td>
                    {compared.map((sc) => {
                      const diff = sc.result.costPerTonBasisPYG - lowestCostPerTon;
                      return (
                        <td key={sc.id} className="py-2.5 px-3 text-right text-[var(--color-ink-muted)]">
                          {diff === 0 ? 'Óptimo' : `+${formatMoney(diff, currency, exchangeRate, 0)}/t`}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">Proteína bruta (%)</td>
                    {compared.map((sc) => (
                      <td key={sc.id} className="py-2.5 px-3 text-right">
                        {sc.result.supply.pb_total_pct ?? '—'}%
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">Energía (EM / Mcal)</td>
                    {compared.map((sc) => (
                      <td key={sc.id} className="py-2.5 px-3 text-right">
                        {sc.result.species === 'vacunos'
                          ? sc.result.supply.em_rum_mcal_kg ?? '—'
                          : sc.result.supply.em_kcal_kg ?? '—'}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">Calcio / Fósforo</td>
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
                    <td className="py-2.5 pr-3 font-sans text-[var(--color-ink-muted)]">Estado</td>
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

        {/* 3-species Multi-Blend Summary + Export */}
        {blendResult.totalTons > 0 && (
          <div className="mt-6 p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--color-accent)]" />
                <h2 className="text-base font-semibold text-[var(--color-ink)]">
                  Consolidado multi-ración ({blendResult.totalTons} t)
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs sm:text-sm font-mono tabular-nums text-[var(--color-ink)] mr-2">
                  Total: {formatMoney(blendResult.totalCostPYG, currency, exchangeRate, 0)} ·{' '}
                  <span className="text-[var(--color-ink-muted)]">
                    Prom. {formatMoney(blendResult.avgCostPerTonPYG, currency, exchangeRate, 0)}/t
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `AgroFeed_Compras_${blendResult.totalTons}t.csv`,
                      buildMultiBlendCSV(blendResult, currency, exchangeRate),
                      'text/csv;charset=utf-8'
                    )
                  }
                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[var(--color-hairline)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => exportMultiBlendPDF(blendResult, currency, exchangeRate)}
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
                    <th className="py-2 pr-3 font-medium">Materia prima</th>
                    <th className="py-2 px-2 font-medium text-right">kg totales</th>
                    <th className="py-2 px-2 font-medium text-right">% lote</th>
                    <th className="py-2 pl-2 font-medium text-right">Costo total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-hairline)]">
                  {blendResult.ingredients.slice(0, 15).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 pr-3 text-[var(--color-ink)]">{row.name}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{row.kg.toLocaleString('es-PY')}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)]">
                        {row.sharePct.toFixed(1)}%
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums">
                        {formatMoney(row.costPYG, currency, exchangeRate, 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Savings Calculator: Current vs Optimized */}
        {savingsResult && (
          <div className="mt-6 p-5 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-4">
            <div className="flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-[var(--color-accent)]" />
              <h2 className="text-base font-semibold text-[var(--color-ink)]">
                Comparador de ahorro (actual vs. optimizada)
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <label className="block">
                <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">Fórmula optimizada</span>
                <select
                  value={savingsOptId || scenarios[0]?.id || ''}
                  onChange={(e) => setSavingsOptId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs"
                >
                  {scenarios.map((sc) => (
                    <option key={sc.id} value={sc.id}>{sc.nombre}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">Comparar contra</span>
                <select
                  value={savingsBaseId}
                  onChange={(e) => setSavingsBaseId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs"
                >
                  <option value="manual">Precio comercial manual (Gs/kg)</option>
                  {scenarios
                    .filter((sc) => sc.id !== (savingsOptId || scenarios[0]?.id))
                    .map((sc) => (
                      <option key={sc.id} value={sc.id}>{sc.nombre}</option>
                    ))}
                </select>
              </label>

              {savingsBaseId === 'manual' ? (
                <label className="block">
                  <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">Precio actual (Gs/kg)</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={manualBasePriceKg}
                    onChange={(e) => setManualBasePriceKg(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums"
                  />
                </label>
              ) : (
                <div className="hidden sm:block" />
              )}

              <label className="block">
                <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">Consumo mensual (t/mes)</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={monthlyTons}
                  onChange={(e) => setMonthlyTons(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">Diferencia / kg</span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.deltaPerKgPYG >= 0 ? 'text-[#1d4d3c]' : 'text-[#b43c32]'}`}>
                  {savingsResult.deltaPerKgPYG >= 0 ? '+' : ''}
                  {formatMoney(savingsResult.deltaPerKgPYG, currency, exchangeRate)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">Ahorro / tonelada</span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.deltaPerTonPYG >= 0 ? 'text-[#1d4d3c]' : 'text-[#b43c32]'}`}>
                  {formatMoney(savingsResult.deltaPerTonPYG, currency, exchangeRate, 0)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">Ahorro mensual</span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.monthlySavingsPYG >= 0 ? 'text-[#1d4d3c]' : 'text-[#b43c32]'}`}>
                  {formatMoney(savingsResult.monthlySavingsPYG, currency, exchangeRate, 0)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)]">
                <span className="text-[11px] text-[var(--color-ink-muted)] block">Ahorro anual ({savingsResult.savingsPct.toFixed(1)}%)</span>
                <span className={`font-mono tabular-nums text-sm font-semibold ${savingsResult.annualSavingsPYG >= 0 ? 'text-[#1d4d3c]' : 'text-[#b43c32]'}`}>
                  {formatMoney(savingsResult.annualSavingsPYG, currency, exchangeRate, 0)}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Preset Recipes Catalog with AI studio photography */}
      <section className="space-y-6">
        <div className="pb-4 border-b border-[var(--color-hairline)]">
          <h2 className="text-xl font-semibold tracking-tight text-[var(--color-ink)]">
            Recetas de referencia ({PRESET_RECIPES.length})
          </h2>
          <p className="text-sm text-[var(--color-ink-muted)] mt-1">
            Plantillas calibradas para Paraguay sobre tablas Rostagno 2024 y BR-CORTE 2023.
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
                <div className="aspect-[4/3] w-full bg-[var(--color-surface-muted)] overflow-hidden">
                  <img
                    src={img}
                    alt={recipe.nombre}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </div>
                <div className="flex flex-col flex-1 p-5">
                  <p className="text-xs text-[var(--color-ink-muted)] capitalize">
                    {recipe.grupo} · {recipe.ingredientes.length} ingredientes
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
                    className="mt-4 w-full min-h-[42px] rounded-lg border border-[var(--color-hairline)] text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-ink)] hover:text-white transition-colors"
                  >
                    Abrir en formulador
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
