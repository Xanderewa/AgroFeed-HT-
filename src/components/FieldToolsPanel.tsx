import { useMemo, useState } from 'react';
import { ThermometerSun, FlaskConical } from 'lucide-react';
import { formatMoney } from '../data';
import { buildMineralSupplement, calculateTHI } from '../core/field-tools';
import type { Currency } from '../domain/types';

interface FieldToolsPanelProps {
  currency: Currency;
  exchangeRate: number;
  ambientTemp: number | null;
  onApplyThermalToFormula: (tempC: number, debMeq: number) => void;
}

export default function FieldToolsPanel({
  currency,
  exchangeRate,
  ambientTemp,
  onApplyThermalToFormula,
}: FieldToolsPanelProps) {
  const [tool, setTool] = useState<'thi' | 'suplemento'>('thi');

  // THI state
  const [tempC, setTempC] = useState<number>(ambientTemp ?? 31);
  const [humidityPct, setHumidityPct] = useState<number>(70);

  // Mineral/protein supplement state (Paraguay pasture standard)
  const [animalWeightKg, setAnimalWeightKg] = useState(320);
  const [dailyIntakeG, setDailyIntakeG] = useState(300);
  const [batchKg, setBatchKg] = useState(1000);
  const [saltPct, setSaltPct] = useState(30);
  const [ureaPct, setUreaPct] = useState(10);
  const [concentratePct, setConcentratePct] = useState(40);
  const [mineralPackPct, setMineralPackPct] = useState(20);
  const [concentratePbPct, setConcentratePbPct] = useState(18);
  const [saltPrice, setSaltPrice] = useState(1500);
  const [ureaPrice, setUreaPrice] = useState(6500);
  const [concPrice, setConcPrice] = useState(2600);
  const [minPrice, setMinPrice] = useState(9500);

  const thiRes = useMemo(() => calculateTHI(tempC, humidityPct), [tempC, humidityPct]);
  const suppRes = useMemo(
    () =>
      buildMineralSupplement({
        animalWeightKg,
        dailyIntakeG,
        saltPct,
        ureaPct,
        concentratePct,
        mineralPackPct,
        saltPricePYG: saltPrice,
        ureaPricePYG: ureaPrice,
        concentratePricePYG: concPrice,
        mineralPackPricePYG: minPrice,
        concentratePbPct,
        batchKg,
      }),
    [
      animalWeightKg,
      dailyIntakeG,
      saltPct,
      ureaPct,
      concentratePct,
      mineralPackPct,
      saltPrice,
      ureaPrice,
      concPrice,
      minPrice,
      concentratePbPct,
      batchKg,
    ]
  );

  const applyPreset = (kind: 'mineral' | 'proteinado' | 'energetico') => {
    if (kind === 'mineral') {
      setDailyIntakeG(100);
      setSaltPct(45);
      setUreaPct(0);
      setConcentratePct(0);
      setMineralPackPct(55);
    } else if (kind === 'proteinado') {
      setDailyIntakeG(300);
      setSaltPct(30);
      setUreaPct(10);
      setConcentratePct(40);
      setMineralPackPct(20);
    } else {
      setDailyIntakeG(900);
      setSaltPct(8);
      setUreaPct(3);
      setConcentratePct(81);
      setMineralPackPct(8);
    }
  };

  const labelCls = 'text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1';
  const inputCls =
    'w-full h-9 px-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)]';

  const thiBadgeCls =
    thiRes.level === 'confort'
      ? 'bg-[#1d4d3c]/12 text-[#1d4d3c]'
      : thiRes.level === 'leve'
      ? 'bg-[#b79049]/15 text-[#7a5a1e]'
      : 'bg-[#b43c32]/12 text-[#8a2820]';

  return (
    <div className="space-y-5 pt-2">
      <div className="flex gap-1 p-1 rounded-xl bg-[var(--color-surface-muted)] w-fit" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tool === 'thi'}
          onClick={() => setTool('thi')}
          className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium rounded-lg ${
            tool === 'thi' ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs' : 'text-[var(--color-ink-muted)]'
          }`}
        >
          <ThermometerSun className="w-3.5 h-3.5" />
          Estrés térmico (THI)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tool === 'suplemento'}
          onClick={() => setTool('suplemento')}
          className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium rounded-lg ${
            tool === 'suplemento' ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs' : 'text-[var(--color-ink-muted)]'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5" />
          Proteinado (g/d)
        </button>
      </div>

      {tool === 'thi' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 max-w-md">
            <label className="block">
              <span className={labelCls}>Temperatura (°C)</span>
              <input
                type="number"
                step={0.5}
                value={tempC}
                onChange={(e) => setTempC(Number(e.target.value) || 0)}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className={labelCls}>Humedad relativa (%)</span>
              <input
                type="number"
                min={5}
                max={100}
                value={humidityPct}
                onChange={(e) => setHumidityPct(Number(e.target.value) || 50)}
                className={inputCls}
              />
            </label>
          </div>

          <div className="p-4 rounded-2xl border border-[var(--color-hairline)] bg-[var(--color-surface)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs text-[var(--color-ink-muted)] block">Índice THI (NRC / Thom)</span>
                <span className="text-3xl font-mono tabular-nums font-semibold text-[var(--color-ink)]">
                  {thiRes.thi}
                </span>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-medium ${thiBadgeCls}`}>
                {thiRes.label}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[var(--color-hairline)] text-xs">
              <div>
                <span className="text-[var(--color-ink-muted)] block">Caída consumo est.</span>
                <span className="font-mono tabular-nums font-semibold text-[var(--color-ink)]">
                  -{thiRes.intakeDropPct}%
                </span>
              </div>
              <div>
                <span className="text-[var(--color-ink-muted)] block">Densidad EM sugerida</span>
                <span className="font-mono tabular-nums font-semibold text-[var(--color-ink)]">
                  +{thiRes.energyBoostPct}%
                </span>
              </div>
              <div>
                <span className="text-[var(--color-ink-muted)] block">dEB sugerido</span>
                <span className="font-mono tabular-nums font-semibold text-[var(--color-ink)]">
                  {thiRes.debSuggestedMeq} mEq/kg
                </span>
              </div>
            </div>

            <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed">{thiRes.guidance}</p>

            <button
              type="button"
              onClick={() => onApplyThermalToFormula(tempC, thiRes.debSuggestedMeq)}
              className="min-h-[38px] px-4 rounded-lg bg-[var(--color-accent)] text-white text-xs font-medium hover:bg-[var(--color-accent-hover)]"
            >
              Aplicar {tempC}°C y dEB {thiRes.debSuggestedMeq} a la fórmula
            </button>
          </div>
        </div>
      )}

      {tool === 'suplemento' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['mineral', 'Sal mineral (100 g/d)'],
                ['proteinado', 'Proteinado seca (300 g/d)'],
                ['energetico', 'Proteico-energético (900 g/d)'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:border-[var(--color-accent)]"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="block">
              <span className={labelCls}>Peso animal (kg PV)</span>
              <input type="number" min={80} value={animalWeightKg} onChange={(e) => setAnimalWeightKg(Number(e.target.value) || 300)} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Consumo (g/cab/día)</span>
              <input type="number" min={20} step={10} value={dailyIntakeG} onChange={(e) => setDailyIntakeG(Number(e.target.value) || 100)} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>PB concentrado (%)</span>
              <input type="number" min={0} max={60} value={concentratePbPct} onChange={(e) => setConcentratePbPct(Number(e.target.value) || 0)} className={inputCls} />
            </label>
            <label className="block">
              <span className={labelCls}>Bolsa / mezcla (kg)</span>
              <input type="number" min={50} step={50} value={batchKg} onChange={(e) => setBatchKg(Number(e.target.value) || 100)} className={inputCls} />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--color-hairline)]">
            {[
              { label: 'Sal blanca %', pct: saltPct, setPct: setSaltPct, price: saltPrice, setPrice: setSaltPrice },
              { label: 'Urea %', pct: ureaPct, setPct: setUreaPct, price: ureaPrice, setPrice: setUreaPrice },
              { label: 'Concentrado %', pct: concentratePct, setPct: setConcentratePct, price: concPrice, setPrice: setConcPrice },
              { label: 'Núcleo mineral %', pct: mineralPackPct, setPct: setMineralPackPct, price: minPrice, setPrice: setMinPrice },
            ].map((row) => (
              <div key={row.label} className="space-y-1.5">
                <label className="block">
                  <span className={labelCls}>{row.label}</span>
                  <input type="number" min={0} max={100} value={row.pct} onChange={(e) => row.setPct(Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
                </label>
                <label className="block">
                  <span className="text-[10px] text-[var(--color-ink-muted)] block">Gs/kg</span>
                  <input type="number" min={0} step={100} value={row.price} onChange={(e) => row.setPrice(Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
                </label>
              </div>
            ))}
          </div>

          {suppRes.warning && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border text-xs ${
                suppRes.ureaSafety === 'alto'
                  ? 'bg-[#b43c32]/10 border-[#b43c32]/35 text-[#7d251e]'
                  : 'bg-[#b79049]/12 border-[#b79049]/35 text-[#5d471f]'
              }`}
            >
              {suppRes.warning}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
              <span className="text-[11px] text-[var(--color-ink-muted)] block">Costo / kg</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-[var(--color-ink)]">
                {formatMoney(suppRes.costPerKgPYG, currency, exchangeRate, 0)}
              </span>
            </div>
            <div className="p-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
              <span className="text-[11px] text-[var(--color-ink-muted)] block">Gs / cab / día</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-[var(--color-accent)]">
                {formatMoney(suppRes.costPerHeadDayPYG, currency, exchangeRate, 0)}
              </span>
            </div>
            <div className="p-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
              <span className="text-[11px] text-[var(--color-ink-muted)] block">PB equiv. est.</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-[var(--color-ink)]">
                {suppRes.estimatedTotalPbPct}%
              </span>
            </div>
            <div className="p-3 rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)]">
              <span className="text-[11px] text-[var(--color-ink-muted)] block">Urea / 100 kg PV</span>
              <span
                className={`font-mono tabular-nums text-sm font-semibold ${
                  suppRes.ureaSafety === 'alto'
                    ? 'text-[#b43c32]'
                    : suppRes.ureaSafety === 'precaucion'
                    ? 'text-[#9c7328]'
                    : 'text-[#1d4d3c]'
                }`}
              >
                {suppRes.ureaGPer100KgBW} g
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="text-left text-[var(--color-ink-muted)] border-b border-[var(--color-hairline)]">
                  <th className="py-2 pr-2 font-medium">Componente</th>
                  <th className="py-2 px-2 font-medium text-right">%</th>
                  <th className="py-2 px-2 font-medium text-right">kg / {batchKg} kg</th>
                  <th className="py-2 pl-2 font-medium text-right">g / cab / día</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-hairline)] font-mono tabular-nums">
                {suppRes.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-2 font-sans text-[var(--color-ink)]">{r.label}</td>
                    <td className="py-2 px-2 text-right">{r.pct.toFixed(1)}%</td>
                    <td className="py-2 px-2 text-right font-semibold">{r.kgPerBatch.toFixed(1)}</td>
                    <td className="py-2 pl-2 text-right text-[var(--color-ink-muted)]">{r.gPerHeadDay.toFixed(1)} g</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
