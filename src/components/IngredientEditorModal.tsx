import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { CATEGORY_LABELS } from '../data';
import type { Ingredient } from '../domain/types';

interface IngredientEditorModalProps {
  ingredient: Ingredient | null;
  pricePYG: number;
  isEdited: boolean;
  isNew?: boolean;
  onClose: () => void;
  onSave: (ing: Ingredient, pricePYG: number) => void;
  onReset?: (id: string) => void;
}

const AA_AVES = [
  ['lys_dig_aves', 'Lisina dig. aves'],
  ['met_dig_aves', 'Metionina dig. aves'],
  ['met_cis_dig_aves', 'Met+Cis dig. aves'],
  ['thr_dig_aves', 'Treonina dig. aves'],
  ['trp_dig_aves', 'Triptófano dig. aves'],
  ['val_dig_aves', 'Valina dig. aves'],
] as const;

const AA_CERDOS = [
  ['lys_dig_cerdos', 'Lisina dig. cerdos'],
  ['met_dig_cerdos', 'Metionina dig. cerdos'],
  ['met_cis_dig_cerdos', 'Met+Cis dig. cerdos'],
  ['thr_dig_cerdos', 'Treonina dig. cerdos'],
  ['trp_dig_cerdos', 'Triptófano dig. cerdos'],
  ['val_dig_cerdos', 'Valina dig. cerdos'],
] as const;

function parseNum(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export default function IngredientEditorModal({
  ingredient,
  pricePYG,
  isEdited,
  isNew = false,
  onClose,
  onSave,
  onReset,
}: IngredientEditorModalProps) {
  const [draft, setDraft] = useState<Ingredient | null>(ingredient);
  const [priceStr, setPriceStr] = useState(String(pricePYG || ''));
  const [tab, setTab] = useState<'base' | 'energia' | 'minerales' | 'aa'>('base');
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(ingredient ? structuredClone(ingredient) : null);
    setPriceStr(String(pricePYG > 0 ? pricePYG : ''));
    setTab('base');
    setError('');
  }, [ingredient, pricePYG]);

  if (!draft) return null;

  const setGroupVal = (group: 'composition' | 'energy' | 'minerals' | 'aminoAcids', key: string, raw: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [group]: { ...prev[group], [key]: parseNum(raw) },
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      setError('Ingresá un nombre para el ingrediente.');
      return;
    }
    const p = Number(priceStr);
    if (!Number.isFinite(p) || p < 0) {
      setError('Ingresá un precio válido en Gs/kg (0 o mayor).');
      return;
    }
    const pDisp = draft.minerals.p_disponible;
    const pTot = draft.minerals.p_total;
    if (typeof pDisp === 'number' && typeof pTot === 'number' && pDisp > pTot) {
      setError('El P disponible no puede ser mayor que el P total.');
      return;
    }
    onSave({ ...draft, name: draft.name.trim() }, Math.round(p));
    onClose();
  };

  const fieldCls =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm font-mono tabular-nums text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/30 focus:border-[var(--color-accent)]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#11211B]/45 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ing-editor-title"
    >
      <div className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col bg-[var(--color-canvas)] rounded-t-2xl sm:rounded-2xl border border-[var(--color-hairline)] overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--color-hairline)] bg-[var(--color-surface)]">
          <div className="min-w-0">
            <h2 id="ing-editor-title" className="text-lg font-semibold text-[var(--color-ink)] truncate">
              {isNew ? 'Nuevo ingrediente personalizado' : draft.name}
            </h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5 truncate">
              {CATEGORY_LABELS[draft.category] ?? draft.category}
              {draft.source ? ` · ${draft.source}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar editor"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="px-5 pt-4 pb-2 bg-[var(--color-surface)] border-b border-[var(--color-hairline)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 block">
                <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1">Nombre</span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/30"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1">Precio (Gs/kg MN)</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  className={fieldCls}
                />
              </label>
            </div>

            {isNew && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1">Categoría</span>
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)]"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 pt-5 text-sm text-[var(--color-ink)]">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.forRuminants)}
                    onChange={(e) => setDraft({ ...draft, forRuminants: e.target.checked })}
                    className="w-4 h-4 accent-[var(--color-accent)]"
                  />
                  Apto rumiantes (base MS)
                </label>
              </div>
            )}

            <div className="flex gap-1 overflow-x-auto pb-1" role="tablist">
              {(
                [
                  ['base', 'Composición'],
                  ['energia', 'Energía'],
                  ['minerales', 'Minerales'],
                  ['aa', 'Aminoácidos (aves y cerdos)'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    tab === id
                      ? 'bg-[var(--color-ink)] text-white'
                      : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {draft.auditNote && (
              <p className="text-xs text-[var(--color-ink-muted)] mb-4 pb-3 border-b border-[var(--color-hairline)]">
                {draft.auditNote}
                {draft.estimatedFields?.length ? ` Campos referenciales: ${draft.estimatedFields.join(', ')}.` : ''}
              </p>
            )}

            {tab === 'base' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  ['ms', 'Materia seca (%)'],
                  ['pb', 'Proteína bruta (%)'],
                  ['ee', 'Extracto etéreo (%)'],
                  ['fb', 'Fibra bruta (%)'],
                  ['fdn', 'FDN (%)'],
                  ['fda', 'FDA (%)'],
                  ['mm', 'Materia mineral (%)'],
                  ['pdr_pb', 'PDR (% de PB)'],
                  ['pef', 'Factor peF (0-1)'],
                ].map(([k, label]) => (
                  <label key={k} className="block">
                    <span className="text-xs text-[var(--color-ink-muted)] block mb-1">{label}</span>
                    <input
                      type="number"
                      step="any"
                      value={draft.composition[k] ?? ''}
                      onChange={(e) => setGroupVal('composition', k, e.target.value)}
                      className={fieldCls}
                    />
                  </label>
                ))}
              </div>
            )}

            {tab === 'energia' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  ['em_aves', 'EM aves (kcal/kg)'],
                  ['em_gallinas', 'EM gallinas (kcal/kg)'],
                  ['em_cerdos', 'EM cerdos (kcal/kg)'],
                  ['ed_cerdos', 'ED cerdos (kcal/kg)'],
                  ['en_cerdos', 'EN cerdos (kcal/kg)'],
                  ['en_cerdas', 'EN cerdas (kcal/kg)'],
                  ['ndt', 'NDT rumiantes (%)'],
                  ['em_rum_mcal_kg', 'EM rumiantes (Mcal/kg)'],
                  ['eb', 'Energía bruta (kcal/kg)'],
                ].map(([k, label]) => (
                  <label key={k} className="block">
                    <span className="text-xs text-[var(--color-ink-muted)] block mb-1">{label}</span>
                    <input
                      type="number"
                      step="any"
                      value={draft.energy[k] ?? ''}
                      onChange={(e) => setGroupVal('energy', k, e.target.value)}
                      className={fieldCls}
                    />
                  </label>
                ))}
              </div>
            )}

            {tab === 'minerales' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  ['ca_total', 'Calcio total (%)'],
                  ['p_total', 'Fósforo total (%)'],
                  ['p_disponible', 'Fósforo disponible (%)'],
                  ['p_fitico', 'Fósforo fítico (%)'],
                  ['na', 'Sodio (%)'],
                  ['k', 'Potasio (%)'],
                  ['cl', 'Cloro (%)'],
                  ['mg', 'Magnesio (%)'],
                  ['s', 'Azufre (%)'],
                ].map(([k, label]) => (
                  <label key={k} className="block">
                    <span className="text-xs text-[var(--color-ink-muted)] block mb-1">{label}</span>
                    <input
                      type="number"
                      step="any"
                      value={draft.minerals[k] ?? ''}
                      onChange={(e) => setGroupVal('minerals', k, e.target.value)}
                      className={fieldCls}
                    />
                  </label>
                ))}
              </div>
            )}

            {tab === 'aa' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold text-[var(--color-ink)] mb-2">Aves (digestible %)</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {AA_AVES.map(([k, label]) => (
                      <label key={k} className="block">
                        <span className="text-xs text-[var(--color-ink-muted)] block mb-1">{label}</span>
                        <input
                          type="number"
                          step="any"
                          value={draft.aminoAcids[k] ?? ''}
                          onChange={(e) => setGroupVal('aminoAcids', k, e.target.value)}
                          className={fieldCls}
                        />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="pt-3 border-t border-[var(--color-hairline)]">
                  <h3 className="text-xs font-semibold text-[var(--color-ink)] mb-2">Cerdos (digestible %)</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {AA_CERDOS.map(([k, label]) => (
                      <label key={k} className="block">
                        <span className="text-xs text-[var(--color-ink-muted)] block mb-1">{label}</span>
                        <input
                          type="number"
                          step="any"
                          value={draft.aminoAcids[k] ?? ''}
                          onChange={(e) => setGroupVal('aminoAcids', k, e.target.value)}
                          className={fieldCls}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {error && <p className="mt-4 text-sm text-[#b43c32] font-medium">{error}</p>}
          </div>

          <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--color-hairline)] bg-[var(--color-surface)] pb-safe">
            <div>
              {isEdited && !isNew && onReset && (
                <button
                  type="button"
                  onClick={() => {
                    onReset(draft.id);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg text-xs font-medium text-[var(--color-ink-muted)] hover:text-[#b43c32] hover:bg-[var(--color-surface-muted)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar referencia
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-lg text-sm font-medium text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-5 rounded-lg text-sm font-medium bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]"
              >
                Guardar cambios
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
