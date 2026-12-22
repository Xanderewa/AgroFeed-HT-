import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { CATEGORY_LABELS_I18N } from '../i18n';
import type { Language } from '../domain/preferences';
import type { Ingredient } from '../domain/types';

interface IngredientEditorModalProps {
  ingredient: Ingredient | null;
  pricePYG: number;
  isEdited: boolean;
  isNew?: boolean;
  lang?: Language;
  onClose: () => void;
  onSave: (ing: Ingredient, pricePYG: number) => void;
  onReset?: (id: string) => void;
}

const AA_AVES = [
  ['lys_dig_aves', { es: 'Lisina dig. aves', en: 'Poultry SID Lys' }],
  ['met_dig_aves', { es: 'Metionina dig. aves', en: 'Poultry SID Met' }],
  ['met_cis_dig_aves', { es: 'Met+Cis dig. aves', en: 'Poultry SID Met+Cys' }],
  ['thr_dig_aves', { es: 'Treonina dig. aves', en: 'Poultry SID Thr' }],
  ['trp_dig_aves', { es: 'Triptófano dig. aves', en: 'Poultry SID Trp' }],
  ['val_dig_aves', { es: 'Valina dig. aves', en: 'Poultry SID Val' }],
] as const;

const AA_CERDOS = [
  ['lys_dig_cerdos', { es: 'Lisina dig. cerdos', en: 'Swine SID Lys' }],
  ['met_dig_cerdos', { es: 'Metionina dig. cerdos', en: 'Swine SID Met' }],
  ['met_cis_dig_cerdos', { es: 'Met+Cis dig. cerdos', en: 'Swine SID Met+Cys' }],
  ['thr_dig_cerdos', { es: 'Treonina dig. cerdos', en: 'Swine SID Thr' }],
  ['trp_dig_cerdos', { es: 'Triptófano dig. cerdos', en: 'Swine SID Trp' }],
  ['val_dig_cerdos', { es: 'Valina dig. cerdos', en: 'Swine SID Val' }],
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
  lang = 'es',
  onClose,
  onSave,
  onReset,
}: IngredientEditorModalProps) {
  const [draft, setDraft] = useState<Ingredient | null>(ingredient);
  const [priceStr, setPriceStr] = useState(String(pricePYG || ''));
  const [tab, setTab] = useState<'base' | 'energia' | 'minerales' | 'aa'>('base');
  const [error, setError] = useState('');
  const en = lang === 'en';
  const catLabels = CATEGORY_LABELS_I18N[lang];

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
      setError(en ? 'Enter an ingredient name.' : 'Ingresá un nombre para el ingrediente.');
      return;
    }
    const p = Number(priceStr);
    if (!Number.isFinite(p) || p < 0) {
      setError(en ? 'Enter a valid price in PYG/kg (0 or higher).' : 'Ingresá un precio válido en Gs/kg (0 o mayor).');
      return;
    }
    const pDisp = draft.minerals.p_disponible;
    const pTot = draft.minerals.p_total;
    if (typeof pDisp === 'number' && typeof pTot === 'number' && pDisp > pTot) {
      setError(
        en
          ? 'Available phosphorus cannot exceed total phosphorus.'
          : 'El P disponible no puede ser mayor que el P total.'
      );
      return;
    }
    onSave({ ...draft, name: draft.name.trim() }, Math.round(p));
    onClose();
  };

  const fieldCls =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm font-mono tabular-nums text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/30 focus:border-[var(--color-accent)]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ing-editor-title"
    >
      <div className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col bg-[var(--color-canvas)] rounded-t-2xl sm:rounded-2xl border border-[var(--color-hairline)] overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--color-hairline)] bg-[var(--color-surface)]">
          <div className="min-w-0">
            <h2 id="ing-editor-title" className="text-lg font-semibold text-[var(--color-ink)] truncate">
              {isNew ? (en ? 'New custom ingredient' : 'Nuevo ingrediente personalizado') : draft.name}
            </h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5 truncate">
              {catLabels[draft.category] ?? draft.category}
              {draft.source ? ` · ${draft.source}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={en ? 'Close editor' : 'Cerrar editor'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="px-5 pt-4 pb-2 bg-[var(--color-surface)] border-b border-[var(--color-hairline)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 block">
                <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1">
                  {en ? 'Name' : 'Nombre'}
                </span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/30"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1">
                  {en ? 'Price (PYG/kg AF)' : 'Precio (Gs/kg MN)'}
                </span>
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
                  <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1">
                    {en ? 'Category' : 'Categoría'}
                  </span>
                  <select
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)]"
                  >
                    {Object.entries(catLabels).map(([k, l]) => (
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
                  {en ? 'Ruminant feed (DM basis)' : 'Apto rumiantes (base MS)'}
                </label>
              </div>
            )}

            <div className="flex gap-1 overflow-x-auto pb-1" role="tablist">
              {(
                [
                  ['base', en ? 'Composition' : 'Composición'],
                  ['energia', en ? 'Energy' : 'Energía'],
                  ['minerales', en ? 'Minerals' : 'Minerales'],
                  ['aa', en ? 'Amino acids (poultry & swine)' : 'Aminoácidos (aves y cerdos)'],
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
                      ? 'bg-[var(--color-ink)] text-[var(--color-canvas)]'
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
                {draft.estimatedFields?.length
                  ? ` ${en ? 'Reference fields' : 'Campos referenciales'}: ${draft.estimatedFields.join(', ')}.`
                  : ''}
              </p>
            )}

            {tab === 'base' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  ['ms', en ? 'Dry matter (%)' : 'Materia seca (%)'],
                  ['pb', en ? 'Crude protein (%)' : 'Proteína bruta (%)'],
                  ['ee', en ? 'Ether extract (%)' : 'Extracto etéreo (%)'],
                  ['fb', en ? 'Crude fiber (%)' : 'Fibra bruta (%)'],
                  ['fdn', en ? 'NDF (%)' : 'FDN (%)'],
                  ['fda', en ? 'ADF (%)' : 'FDA (%)'],
                  ['mm', en ? 'Ash (%)' : 'Materia mineral (%)'],
                  ['pdr_pb', en ? 'RDP (% of CP)' : 'PDR (% de PB)'],
                  ['pef', en ? 'peF factor (0-1)' : 'Factor peF (0-1)'],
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
                  ['em_aves', en ? 'Poultry ME (kcal/kg)' : 'EM aves (kcal/kg)'],
                  ['em_gallinas', en ? 'Layer ME (kcal/kg)' : 'EM gallinas (kcal/kg)'],
                  ['em_cerdos', en ? 'Swine ME (kcal/kg)' : 'EM cerdos (kcal/kg)'],
                  ['ed_cerdos', en ? 'Swine DE (kcal/kg)' : 'ED cerdos (kcal/kg)'],
                  ['en_cerdos', en ? 'Swine NE (kcal/kg)' : 'EN cerdos (kcal/kg)'],
                  ['en_cerdas', en ? 'Sow NE (kcal/kg)' : 'EN cerdas (kcal/kg)'],
                  ['ndt', en ? 'Ruminant TDN (%)' : 'NDT rumiantes (%)'],
                  ['em_rum_mcal_kg', en ? 'Ruminant ME (Mcal/kg)' : 'EM rumiantes (Mcal/kg)'],
                  ['eb', en ? 'Gross energy (kcal/kg)' : 'Energía bruta (kcal/kg)'],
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
                  ['ca_total', en ? 'Total calcium (%)' : 'Calcio total (%)'],
                  ['p_total', en ? 'Total phosphorus (%)' : 'Fósforo total (%)'],
                  ['p_disponible', en ? 'Available phosphorus (%)' : 'Fósforo disponible (%)'],
                  ['p_fitico', en ? 'Phytate phosphorus (%)' : 'Fósforo fítico (%)'],
                  ['na', en ? 'Sodium (%)' : 'Sodio (%)'],
                  ['k', en ? 'Potassium (%)' : 'Potasio (%)'],
                  ['cl', en ? 'Chloride (%)' : 'Cloro (%)'],
                  ['mg', en ? 'Magnesium (%)' : 'Magnesio (%)'],
                  ['s', en ? 'Sulfur (%)' : 'Azufre (%)'],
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
                  <h3 className="text-xs font-semibold text-[var(--color-ink)] mb-2">
                    {en ? 'Poultry (SID %)' : 'Aves (digestible %)'}
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {AA_AVES.map(([k, labels]) => (
                      <label key={k} className="block">
                        <span className="text-xs text-[var(--color-ink-muted)] block mb-1">{labels[lang]}</span>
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
                  <h3 className="text-xs font-semibold text-[var(--color-ink)] mb-2">
                    {en ? 'Swine (SID %)' : 'Cerdos (digestible %)'}
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {AA_CERDOS.map(([k, labels]) => (
                      <label key={k} className="block">
                        <span className="text-xs text-[var(--color-ink-muted)] block mb-1">{labels[lang]}</span>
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

            {error && <p className="mt-4 text-sm text-[var(--color-danger)] font-medium">{error}</p>}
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
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {en ? 'Restore reference' : 'Restaurar referencia'}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-lg text-sm font-medium text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)]"
              >
                {en ? 'Cancel' : 'Cancelar'}
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-5 rounded-lg text-sm font-semibold bg-[var(--color-accent)] text-white dark:text-[#04140e] hover:bg-[var(--color-accent-hover)]"
              >
                {en ? 'Save changes' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
