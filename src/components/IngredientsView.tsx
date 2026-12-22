import { useMemo, useState } from 'react';
import { Droplets, FileSpreadsheet, Pencil, Plus, Search } from 'lucide-react';
import { CATEGORY_COLORS } from '../data';
import {
  formatEnergy,
  formatMoneyIntl,
  tonUnitLabel,
  type AppPreferences,
} from '../domain/preferences';
import { CATEGORY_LABELS_I18N, t } from '../i18n';
import { adjustLotMoistureAndPrice } from '../core/lot-adjust';
import type { ParsedBromatologyRow } from '../core/bromatology-import';
import type { Ingredient } from '../domain/types';
import BromatologyImportModal from './BromatologyImportModal';

interface IngredientsViewProps {
  catalog: Ingredient[];
  prices: Record<string, number>;
  stockTons: Record<string, number>;
  editedIds: Set<string>;
  prefs: AppPreferences;
  onPriceChange: (id: string, pricePYG: number) => void;
  onStockChange: (id: string, tons: number) => void;
  onEdit: (ing: Ingredient) => void;
  onCreateNew: () => void;
  onImportLabBatch: (rows: ParsedBromatologyRow[]) => void;
}

export default function IngredientsView({
  catalog,
  prices,
  stockTons,
  editedIds,
  prefs,
  onPriceChange,
  onStockChange,
  onEdit,
  onCreateNew,
  onImportLabBatch,
}: IngredientsViewProps) {
  const [showMoistureCalc, setShowMoistureCalc] = useState(false);
  const [showLabImport, setShowLabImport] = useState(false);
  const [moistIngId, setMoistIngId] = useState('maiz_grano_media');
  const [actualMoist, setActualMoist] = useState(15.5);
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const lang = prefs.language;
  const catLabels = CATEGORY_LABELS_I18N[lang];

  const categories = useMemo(
    () => [['all', t(lang, 'catAll')], ...Object.entries(catLabels)],
    [lang, catLabels]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((ing) => {
      if (catFilter !== 'all' && ing.category !== catFilter) return false;
      if (onlyFlagged && !ing.estimatedFields?.length && !editedIds.has(ing.id)) return false;
      if (!q) return true;
      return (
        ing.name.toLowerCase().includes(q) ||
        ing.id.toLowerCase().includes(q) ||
        (ing.source ?? '').toLowerCase().includes(q)
      );
    });
  }, [catalog, query, catFilter, onlyFlagged, editedIds]);

  const formatIngEnergy = (ing: Ingredient): string => {
    if (ing.forRuminants) {
      if (ing.energy.em_rum_mcal_kg == null) return '—';
      return formatEnergy(ing.energy.em_rum_mcal_kg * 1000, prefs.energyUnit);
    }
    if (ing.energy.em_aves == null) return '—';
    return formatEnergy(ing.energy.em_aves, prefs.energyUnit);
  };

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12 overflow-x-hidden">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[var(--color-hairline)]">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
            {t(lang, 'ingredientsTitle')}
          </h1>
          <p className="text-sm text-[var(--color-ink-muted)] mt-1">
            {catalog.length} {t(lang, 'ingredientsSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowLabImport(true)}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs sm:text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap shrink-0 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-[var(--color-accent)]" />
            {t(lang, 'labImportBtn')}
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-[var(--color-accent)] text-white dark:text-[#04140e] text-sm font-semibold hover:bg-[var(--color-accent-hover)] whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t(lang, 'newIngredient')}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-3 min-w-0">
        <div className="relative w-full sm:flex-1 sm:max-w-md min-w-0">
          <Search className="w-4 h-4 text-[var(--color-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, 'searchIngredients')}
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25"
          />
        </div>

        <button
          type="button"
          onClick={() => setShowMoistureCalc((v) => !v)}
          className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
            showMoistureCalc
              ? 'bg-[var(--color-ink)] text-[var(--color-canvas)] border-[var(--color-ink)]'
              : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-hairline)] hover:bg-[var(--color-surface-muted)]'
          }`}
        >
          <Droplets className="w-3.5 h-3.5" />
          {t(lang, 'lotMoisture')}
        </button>

        <label className="inline-flex items-center gap-2 text-sm text-[var(--color-ink-muted)] cursor-pointer select-none shrink-0">
          <input
            type="checkbox"
            checked={onlyFlagged}
            onChange={(e) => setOnlyFlagged(e.target.checked)}
            className="w-4 h-4 accent-[var(--color-accent)]"
          />
          {t(lang, 'onlyEditedOrRef')}
        </label>
      </div>

      {showMoistureCalc && (() => {
        const targetIng = catalog.find((x) => x.id === moistIngId) ?? catalog[0];
        const refDm = targetIng?.composition?.ms ?? 88;
        const rawPrice = prices[targetIng?.id ?? ''] ?? 0;
        const adj = adjustLotMoistureAndPrice(rawPrice, refDm, actualMoist);
        return (
          <div className="mt-4 p-4 rounded-2xl border border-[var(--color-hairline)] bg-[var(--color-surface)] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <label className="block sm:col-span-2">
              <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1">
                {t(lang, 'lotReceived')}
              </span>
              <select
                value={targetIng?.id ?? ''}
                onChange={(e) => setMoistIngId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs text-[var(--color-ink)]"
              >
                {catalog.slice(0, 80).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} (ref. {i.composition.ms ?? 88}% MS)
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1">
                {t(lang, 'realMoisture')}
              </span>
              <input
                type="number"
                min={0}
                max={85}
                step={0.5}
                value={actualMoist}
                onChange={(e) => setActualMoist(Math.max(0, Math.min(85, Number(e.target.value) || 0)))}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
              />
            </label>
            <div className="text-xs space-y-0.5">
              <span className="text-[var(--color-ink-muted)] block">
                {t(lang, 'realDM')}: <strong className="font-mono text-[var(--color-ink)]">{adj.actualDmPct}%</strong> · {t(lang, 'eqRefPrice')}:{' '}
                <strong className="font-mono text-[var(--color-ink)]">
                  {formatMoneyIntl(adj.equivalentPriceAtRefMoisture, prefs.currency, prefs.fxRatesPYG, undefined, lang)}/kg
                </strong>
              </span>
              <span className="text-[11px] text-[var(--color-ink-muted)] block font-mono">
                {t(lang, 'realDMCost')}:{' '}
                {formatMoneyIntl(adj.effectivePricePerKgDM, prefs.currency, prefs.fxRatesPYG, undefined, lang)}/kg
              </span>
            </div>
          </div>
        );
      })()}

      <div className="mt-3 w-full max-w-full flex gap-1.5 overflow-x-auto pb-2" role="tablist">
        {categories.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={catFilter === id}
            onClick={() => setCatFilter(id)}
            className={`min-h-[36px] px-3 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              catFilter === id
                ? 'bg-[var(--color-ink)] text-[var(--color-canvas)]'
                : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Mobile list */}
      <div className="mt-4 sm:hidden divide-y divide-[var(--color-hairline)] border-t border-b border-[var(--color-hairline)]">
        {filtered.map((ing) => {
          const isEdited = editedIds.has(ing.id);
          const isEst = Boolean(ing.estimatedFields?.length);
          return (
            <div key={ing.id} className="py-3 flex flex-col gap-2 min-w-0">
              <div className="flex items-start justify-between gap-2 min-w-0">
                <div className="flex items-start gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                    style={{ backgroundColor: CATEGORY_COLORS[ing.category] ?? '#999' }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-sm text-[var(--color-ink)] leading-snug break-words">
                      {ing.name}
                    </div>
                    <div className="text-xs text-[var(--color-ink-muted)] mt-0.5">
                      {catLabels[ing.category] ?? ing.category}
                      {' · CP '}
                      <span className="font-mono tabular-nums">{ing.composition.pb ?? '—'}%</span>
                      {prefs.currency !== 'PYG' && (
                        <>
                          {' · '}
                          <span className="font-mono tabular-nums text-[var(--color-brass)]">
                            {formatMoneyIntl(prices[ing.id] ?? 0, prefs.currency, prefs.fxRatesPYG, undefined, lang)}
                          </span>
                        </>
                      )}
                      {isEdited ? ` · ${t(lang, 'editedManual')}` : isEst ? ` · ${t(lang, 'intlEditableRef')}` : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEdit(ing)}
                  aria-label={`${t(lang, 'colEdit')} ${ing.name}`}
                  className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] shrink-0"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 pl-4">
                <label className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-[var(--color-ink-muted)]">PYG/kg</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    aria-label={`${t(lang, 'colPrice')} ${ing.name}`}
                    value={prices[ing.id] ?? 0}
                    onChange={(e) => onPriceChange(ing.id, Math.max(0, Number(e.target.value) || 0))}
                    className="w-24 h-8 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                  />
                </label>
                <label className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-[var(--color-ink-muted)]">
                    {t(lang, 'colStock')} ({tonUnitLabel(prefs.unitSystem)})
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    placeholder="—"
                    aria-label={`${t(lang, 'colStock')} ${ing.name}`}
                    value={stockTons[ing.id] ?? ''}
                    onChange={(e) => onStockChange(ing.id, Math.max(0, Number(e.target.value) || 0))}
                    className="w-20 h-8 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop table */}
      <div className="mt-4 hidden sm:block overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left text-xs text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
              <th className="py-2.5 pr-4 font-medium">{t(lang, 'colIngredient')}</th>
              <th className="py-2.5 px-2 font-medium text-right hidden md:table-cell">{lang === 'en' ? 'DM %' : 'MS %'}</th>
              <th className="py-2.5 px-2 font-medium text-right">{lang === 'en' ? 'CP %' : 'PB %'}</th>
              <th className="py-2.5 px-2 font-medium text-right">{t(lang, 'colEnergy')}</th>
              <th className="py-2.5 px-2 font-medium text-right hidden lg:table-cell">Ca / P %</th>
              <th className="py-2.5 px-2 font-medium text-right hidden md:table-cell">
                {t(lang, 'colStock')} (t)
              </th>
              <th className="py-2.5 px-2 font-medium text-right">
                {prefs.currency !== 'PYG' ? `PYG (${prefs.currency})` : 'PYG/kg'}
              </th>
              <th className="py-2.5 pl-2 font-medium text-right">{t(lang, 'colEdit')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-hairline)]">
            {filtered.map((ing) => {
              const isEdited = editedIds.has(ing.id);
              const isEst = Boolean(ing.estimatedFields?.length);

              return (
                <tr key={ing.id} className="hover:bg-[var(--color-surface-muted)]/60">
                  <td className="py-3 pr-4">
                    <div className="flex items-start gap-2.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                        style={{ backgroundColor: CATEGORY_COLORS[ing.category] ?? '#999' }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--color-ink)] truncate max-w-xs">
                          {ing.name}
                        </div>
                        <div className="text-xs text-[var(--color-ink-muted)] mt-0.5 truncate max-w-sm">
                          {catLabels[ing.category] ?? ing.category}
                          {isEdited ? ` · ${t(lang, 'editedManual')}` : isEst ? ` · ${t(lang, 'intlEditableRef')}` : ''}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)] hidden md:table-cell">
                    {ing.composition.ms ?? '—'}
                  </td>
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-[var(--color-ink)]">
                    {ing.composition.pb ?? '—'}
                  </td>
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)] whitespace-nowrap">
                    {formatIngEnergy(ing)}
                  </td>
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)] hidden lg:table-cell whitespace-nowrap">
                    {ing.minerals.ca_total ?? '—'} / {ing.minerals.p_total ?? '—'}
                  </td>
                  <td className="py-3 px-2 text-right hidden md:table-cell">
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      placeholder="—"
                      aria-label={`${t(lang, 'colStock')} ${ing.name}`}
                      value={stockTons[ing.id] ?? ''}
                      onChange={(e) => onStockChange(ing.id, Math.max(0, Number(e.target.value) || 0))}
                      className="w-20 h-9 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                    />
                  </td>
                  <td className="py-3 px-2 text-right">
                    <div className="flex flex-col items-end gap-0.5">
                      <input
                        type="number"
                        min={0}
                        step={50}
                        aria-label={`${t(lang, 'colPrice')} ${ing.name}`}
                        value={prices[ing.id] ?? 0}
                        onChange={(e) => onPriceChange(ing.id, Math.max(0, Number(e.target.value) || 0))}
                        className="w-24 h-9 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                      />
                      {prefs.currency !== 'PYG' && (
                        <span className="text-[10px] font-mono tabular-nums text-[var(--color-brass)]">
                          {formatMoneyIntl(prices[ing.id] ?? 0, prefs.currency, prefs.fxRatesPYG, undefined, lang)}/kg
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => onEdit(ing)}
                      aria-label={`${t(lang, 'colEdit')} ${ing.name}`}
                      className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {filtered.length === 0 && (
        <div className="py-12 text-center">
          <p className="text-sm text-[var(--color-ink-muted)]">{t(lang, 'noIngFound')}</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCatFilter('all');
              setOnlyFlagged(false);
            }}
            className="mt-3 text-sm font-medium text-[var(--color-accent)] hover:underline"
          >
            {t(lang, 'clearFilters')}
          </button>
        </div>
      )}
      {showLabImport && (
        <BromatologyImportModal
          catalog={catalog}
          prefs={prefs}
          onApplyBatch={onImportLabBatch}
          onClose={() => setShowLabImport(false)}
        />
      )}
    </div>
  );
}
