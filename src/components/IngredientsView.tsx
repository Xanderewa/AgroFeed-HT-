import { useMemo, useState } from 'react';
import { Droplets, Pencil, Plus, Search } from 'lucide-react';
import { CATEGORY_COLORS, CATEGORY_LABELS } from '../data';
import { adjustLotMoistureAndPrice } from '../core/lot-adjust';
import type { Ingredient } from '../domain/types';

interface IngredientsViewProps {
  catalog: Ingredient[];
  prices: Record<string, number>;
  stockTons: Record<string, number>;
  editedIds: Set<string>;
  onPriceChange: (id: string, pricePYG: number) => void;
  onStockChange: (id: string, tons: number) => void;
  onEdit: (ing: Ingredient) => void;
  onCreateNew: () => void;
}

export default function IngredientsView({
  catalog,
  prices,
  stockTons,
  editedIds,
  onPriceChange,
  onStockChange,
  onEdit,
  onCreateNew,
}: IngredientsViewProps) {
  const [showMoistureCalc, setShowMoistureCalc] = useState(false);
  const [moistIngId, setMoistIngId] = useState('maiz_grano_media');
  const [actualMoist, setActualMoist] = useState(15.5);
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const categories = useMemo(
    () => [
      ['all', 'Todos'],
      ...Object.entries(CATEGORY_LABELS),
    ],
    []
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

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-12 overflow-x-hidden">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-[var(--color-hairline)]">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--color-ink)]">
            Base de ingredientes
          </h1>
          <p className="text-sm text-[var(--color-ink-muted)] mt-1">
            {catalog.length} materias primas · Tocá cualquier fila para editar nutrientes y precio.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-lg bg-[var(--color-accent)] text-white text-sm font-medium hover:bg-[var(--color-accent-hover)] whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nuevo ingrediente
        </button>
      </div>

      {/* Filters */}
      <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-3 min-w-0">
        <div className="relative w-full sm:flex-1 sm:max-w-md min-w-0">
          <Search className="w-4 h-4 text-[var(--color-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nombre o fuente..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25"
          />
        </div>

        <button
          type="button"
          onClick={() => setShowMoistureCalc((v) => !v)}
          className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 ${
            showMoistureCalc
              ? 'bg-[var(--color-ink)] text-white border-[var(--color-ink)]'
              : 'bg-[var(--color-surface)] text-[var(--color-ink)] border-[var(--color-hairline)] hover:bg-[var(--color-surface-muted)]'
          }`}
        >
          <Droplets className="w-3.5 h-3.5" />
          Humedad de lote
        </button>

        <label className="inline-flex items-center gap-2 text-sm text-[var(--color-ink-muted)] cursor-pointer select-none shrink-0">
          <input
            type="checkbox"
            checked={onlyFlagged}
            onChange={(e) => setOnlyFlagged(e.target.checked)}
            className="w-4 h-4 accent-[var(--color-accent)]"
          />
          Solo editados / ref. int.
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
              <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1">Ingrediente recibido en silo / camión</span>
              <select
                value={targetIng?.id ?? ''}
                onChange={(e) => setMoistIngId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs"
              >
                {catalog.slice(0, 60).map((i) => (
                  <option key={i.id} value={i.id}>{i.name} (ref. {i.composition.ms ?? 88}% MS)</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1">Humedad real (%)</span>
              <input
                type="number"
                min={0}
                max={85}
                step={0.5}
                value={actualMoist}
                onChange={(e) => setActualMoist(Math.max(0, Math.min(85, Number(e.target.value) || 0)))}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] font-mono text-xs tabular-nums"
              />
            </label>
            <div className="text-xs space-y-0.5">
              <span className="text-[var(--color-ink-muted)] block">
                MS real: <strong className="font-mono">{adj.actualDmPct}%</strong> · Eq. ref.:{' '}
                <strong className="font-mono text-[var(--color-ink)]">Gs {adj.equivalentPriceAtRefMoisture.toLocaleString('es-PY')}/kg</strong>
              </span>
              <span className="text-[11px] text-[var(--color-ink-muted)] block">
                Costo real MS: Gs {adj.effectivePricePerKgDM.toLocaleString('es-PY')}/kg
              </span>
            </div>
          </div>
        );
      })()}

      <div className="mt-3 w-full max-w-full flex gap-1.5 overflow-x-auto pb-2" role="tablist" aria-label="Filtrar categoría">
        {categories.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={catFilter === id}
            onClick={() => setCatFilter(id)}
            className={`min-h-[36px] px-3 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              catFilter === id
                ? 'bg-[var(--color-ink)] text-white'
                : 'bg-[var(--color-surface-muted)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Mobile list (zero horizontal overflow on 390px) */}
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
                      {CATEGORY_LABELS[ing.category] ?? ing.category}
                      {' · PB '}
                      <span className="font-mono tabular-nums">{ing.composition.pb ?? '—'}%</span>
                      {isEdited ? ' · Editado' : isEst ? ' · Ref. int.' : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEdit(ing)}
                  aria-label={`Editar ${ing.name}`}
                  className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] shrink-0"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 pl-4">
                <label className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-[var(--color-ink-muted)]">Gs/kg</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    aria-label={`Precio de ${ing.name} en guaraníes por kg`}
                    value={prices[ing.id] ?? 0}
                    onChange={(e) => onPriceChange(ing.id, Math.max(0, Number(e.target.value) || 0))}
                    className="w-24 h-8 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                  />
                </label>
                <label className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-[var(--color-ink-muted)]">Stock t</span>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    placeholder="—"
                    aria-label={`Stock de ${ing.name} en toneladas`}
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
              <th className="py-2.5 pr-4 font-medium">Ingrediente</th>
              <th className="py-2.5 px-2 font-medium text-right hidden md:table-cell">MS %</th>
              <th className="py-2.5 px-2 font-medium text-right">PB %</th>
              <th className="py-2.5 px-2 font-medium text-right">Energía</th>
              <th className="py-2.5 px-2 font-medium text-right hidden lg:table-cell">Ca / P %</th>
              <th className="py-2.5 px-2 font-medium text-right hidden md:table-cell">Stock (t)</th>
              <th className="py-2.5 px-2 font-medium text-right">Gs/kg</th>
              <th className="py-2.5 pl-2 font-medium text-right">Editar</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-hairline)]">
            {filtered.map((ing) => {
              const isEdited = editedIds.has(ing.id);
              const isEst = Boolean(ing.estimatedFields?.length);
              const energyLabel = ing.forRuminants
                ? ing.energy.em_rum_mcal_kg != null
                  ? `${ing.energy.em_rum_mcal_kg} Mcal`
                  : '—'
                : ing.energy.em_aves != null
                ? `${ing.energy.em_aves} kcal`
                : '—';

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
                          {CATEGORY_LABELS[ing.category] ?? ing.category}
                          {isEdited ? ' · Editado manualmente' : isEst ? ' · Ref. internacional editable' : ''}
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
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)]">
                    {energyLabel}
                  </td>
                  <td className="py-3 px-2 text-right font-mono tabular-nums text-[var(--color-ink-muted)] hidden lg:table-cell">
                    {ing.minerals.ca_total ?? '—'} / {ing.minerals.p_total ?? '—'}
                  </td>
                  <td className="py-3 px-2 text-right hidden md:table-cell">
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      placeholder="—"
                      aria-label={`Stock de ${ing.name} en toneladas`}
                      value={stockTons[ing.id] ?? ''}
                      onChange={(e) => onStockChange(ing.id, Math.max(0, Number(e.target.value) || 0))}
                      className="w-20 h-9 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                    />
                  </td>
                  <td className="py-3 px-2 text-right">
                    <input
                      type="number"
                      min={0}
                      step={50}
                      aria-label={`Precio de ${ing.name} en guaraníes por kg`}
                      value={prices[ing.id] ?? 0}
                      onChange={(e) => onPriceChange(ing.id, Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 h-9 px-2 text-right rounded-md bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]"
                    />
                  </td>
                  <td className="py-3 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => onEdit(ing)}
                      aria-label={`Editar ${ing.name}`}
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

      <div>

        {filtered.length === 0 && (
          <div className="py-12 text-center">
            <p className="text-sm text-[var(--color-ink-muted)]">
              No se encontraron ingredientes con esos filtros.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCatFilter('all');
                setOnlyFlagged(false);
              }}
              className="mt-3 text-sm font-medium text-[var(--color-accent)] hover:underline"
            >
              Limpiar filtros
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
