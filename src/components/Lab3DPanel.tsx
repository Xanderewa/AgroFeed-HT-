import { useMemo, useState } from 'react';
import { formatMoneyIntl, type AppPreferences } from '../domain/preferences';
import { t } from '../i18n';
import {
  buildCostValueScatter,
  buildRadar3DMetrics,
  computeSensitivitySurface,
} from '../core/lab3d';
import type {
  FormulationConfig,
  FormulationResult,
  Ingredient,
} from '../domain/types';
import CostValueChart from './CostValueChart';
import Radar3DChart from './Radar3DChart';
import Surface3DChart from './Surface3DChart';

type LabTab = 'surface' | 'radar' | 'cost';

interface Lab3DPanelProps {
  config: FormulationConfig;
  result: FormulationResult;
  catalog: Ingredient[];
  prefs: AppPreferences;
}

export default function Lab3DPanel({
  config,
  result,
  catalog,
  prefs,
}: Lab3DPanelProps) {
  const [labTab, setLabTab] = useState<LabTab>('surface');
  const lang = prefs.language;
  const en = lang === 'en';

  const selectableRows = useMemo(
    () => result.rows.filter((r) => !r.isFixed),
    [result.rows]
  );

  const defaultA = selectableRows[0]?.id ?? config.activeIngredientIds[0] ?? '';
  const defaultB = selectableRows[1]?.id ?? config.activeIngredientIds[1] ?? '';

  const [ingAId, setIngAId] = useState<string>(defaultA);
  const [ingBId, setIngBId] = useState<string>(defaultB);

  const resolvedA = useMemo(() => {
    if (ingAId && config.activeIngredientIds.includes(ingAId) && ingAId !== ingBId) {
      return ingAId;
    }
    return defaultA;
  }, [ingAId, ingBId, config.activeIngredientIds, defaultA]);

  const resolvedB = useMemo(() => {
    if (ingBId && config.activeIngredientIds.includes(ingBId) && ingBId !== resolvedA) {
      return ingBId;
    }
    const fallback = selectableRows.find((r) => r.id !== resolvedA)?.id;
    return fallback ?? config.activeIngredientIds.find((id) => id !== resolvedA) ?? '';
  }, [ingBId, resolvedA, config.activeIngredientIds, selectableRows]);

  const activeIngredients = useMemo(
    () =>
      config.activeIngredientIds
        .map((id) => catalog.find((x) => x.id === id))
        .filter((x): x is Ingredient => Boolean(x)),
    [config.activeIngredientIds, catalog]
  );

  const surfaceData = useMemo(() => {
    if (labTab !== 'surface' || !result.feasible || !resolvedA || !resolvedB) return null;
    return computeSensitivitySurface(config, catalog, resolvedA, resolvedB);
  }, [labTab, result.feasible, config, catalog, resolvedA, resolvedB]);

  const radarMetrics = useMemo(() => buildRadar3DMetrics(result), [result]);

  const costValuePoints = useMemo(() => {
    if (labTab !== 'cost') return [];
    return buildCostValueScatter(catalog, config.prices, config.species, config.activeIngredientIds);
  }, [labTab, catalog, config.prices, config.species, config.activeIngredientIds]);

  const selectCls =
    'w-full h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-xs text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25';

  return (
    <div className="space-y-4 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex gap-1 p-1 rounded-xl bg-[var(--color-surface-muted)] border border-[var(--color-hairline)]"
          role="tablist"
          aria-label={t(lang, 'tabLab3D')}
        >
          {(
            [
              ['surface', t(lang, 'labSurface')],
              ['radar', t(lang, 'labRadar')],
              ['cost', t(lang, 'labCostValue')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={labTab === id}
              onClick={() => setLabTab(id)}
              className={`min-h-[34px] px-3 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                labTab === id
                  ? 'bg-[var(--color-surface)] text-[var(--color-ink)]'
                  : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="text-[11px] text-[var(--color-ink-muted)]">
          {labTab === 'cost' ? t(lang, 'clickPointDetail') : t(lang, 'dragRotate')}
        </span>
      </div>

      {labTab === 'surface' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1">
                {en ? 'X Axis — Ingredient A' : 'Eje X — Ingrediente A'}
              </span>
              <select
                value={resolvedA}
                onChange={(e) => setIngAId(e.target.value)}
                className={selectCls}
              >
                {activeIngredients.map((ing) => (
                  <option key={ing.id} value={ing.id} disabled={ing.id === resolvedB}>
                    {ing.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1">
                {en ? 'Z Axis — Ingredient B' : 'Eje Z — Ingrediente B'}
              </span>
              <select
                value={resolvedB}
                onChange={(e) => setIngBId(e.target.value)}
                className={selectCls}
              >
                {activeIngredients.map((ing) => (
                  <option key={ing.id} value={ing.id} disabled={ing.id === resolvedA}>
                    {ing.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!result.feasible ? (
            <p className="text-xs text-[var(--color-ink-muted)] py-6">
              {en
                ? 'Formulate a feasible ration to compute the 3D price sensitivity surface.'
                : 'Formule una dieta factible para calcular la superficie de sensibilidad de precios.'}
            </p>
          ) : surfaceData ? (
            <>
              <div className="h-[290px] sm:h-[330px] rounded-2xl overflow-hidden border border-[var(--color-hairline)] bg-[var(--color-studio-bg)]">
                <Surface3DChart data={surfaceData} theme={prefs.theme} />
              </div>

              <div className="grid grid-cols-3 gap-3 pt-1">
                <div className="p-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
                  <span className="text-[11px] text-[var(--color-ink-muted)] block">
                    {en ? 'Min (-30%)' : 'Mínimo (-30%)'}
                  </span>
                  <span className="font-mono tabular-nums text-sm font-semibold text-[var(--color-accent)]">
                    {formatMoneyIntl(surfaceData.minCost, prefs.currency, prefs.fxRatesPYG, prefs.currency === 'PYG' ? 0 : 2, lang)}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)] block">/ton</span>
                </div>
                <div className="p-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
                  <span className="text-[11px] text-[var(--color-ink-muted)] block">
                    {en ? 'Base (current)' : 'Actual (base)'}
                  </span>
                  <span className="font-mono tabular-nums text-sm font-semibold text-[var(--color-ink)]">
                    {formatMoneyIntl(surfaceData.baseCost, prefs.currency, prefs.fxRatesPYG, prefs.currency === 'PYG' ? 0 : 2, lang)}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)] block">/ton</span>
                </div>
                <div className="p-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
                  <span className="text-[11px] text-[var(--color-ink-muted)] block">
                    {en ? 'Max (+45%)' : 'Máximo (+45%)'}
                  </span>
                  <span className="font-mono tabular-nums text-sm font-semibold text-[var(--color-danger)]">
                    {formatMoneyIntl(surfaceData.maxCost, prefs.currency, prefs.fxRatesPYG, prefs.currency === 'PYG' ? 0 : 2, lang)}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)] block">/ton</span>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[11px] text-[var(--color-ink-muted)]">
                <span>{t(lang, 'lowerCost')}</span>
                <div
                  className="h-2 flex-1 rounded-full"
                  style={{
                    background: 'linear-gradient(90deg, #10b981 0%, #c9a45c 50%, #e05a4f 100%)',
                  }}
                />
                <span>{t(lang, 'higherCost')}</span>
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--color-ink-muted)] py-6">
              {en
                ? 'Select two distinct ingredients with price greater than zero.'
                : 'Seleccione dos ingredientes distintos con precio mayor a cero para generar la malla 3D.'}
            </p>
          )}
        </div>
      )}

      {labTab === 'radar' && (
        <div className="space-y-4">
          {radarMetrics.length < 3 ? (
            <p className="text-xs text-[var(--color-ink-muted)] py-6">
              {en
                ? 'At least 3 nutrients with minimum targets are needed to draw the 3D radar.'
                : 'Se necesitan al menos 3 nutrientes con requerimiento mínimo para construir el radar 3D.'}
            </p>
          ) : (
            <>
              <div className="h-[290px] sm:h-[330px] rounded-2xl overflow-hidden border border-[var(--color-hairline)] bg-[var(--color-studio-bg)]">
                <Radar3DChart metrics={radarMetrics} theme={prefs.theme} />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="text-left text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                      <th className="py-2 pr-2 font-medium">{en ? 'Nutrient' : 'Nutriente'}</th>
                      <th className="py-2 px-2 font-medium text-right">{en ? 'Supply' : 'Aporte'}</th>
                      <th className="py-2 px-2 font-medium text-right">{t(lang, 'targetMinCol')}</th>
                      <th className="py-2 pl-2 font-medium text-right">{t(lang, 'complianceCol')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-hairline)]">
                    {radarMetrics.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 pr-2 text-[var(--color-ink)]">{m.label}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-[var(--color-ink)]">
                          {m.actual.toFixed(2)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)]">
                          {m.target.toFixed(2)}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold">
                          <span
                            className={
                              m.status === 'bad'
                                ? 'text-[var(--color-danger)]'
                                : m.status === 'warn'
                                ? 'text-[var(--color-warn)]'
                                : 'text-[var(--color-accent)]'
                            }
                          >
                            {Math.round(m.rawRatio * 100)}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {labTab === 'cost' && (
        <div className="p-4 rounded-2xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
          <CostValueChart points={costValuePoints} prefs={prefs} />
        </div>
      )}
    </div>
  );
}
