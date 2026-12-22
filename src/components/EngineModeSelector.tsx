import { Cpu, ShieldCheck, Sparkles, TrendingUp, Leaf, DollarSign } from 'lucide-react';
import type { AppPreferences } from '../domain/preferences';
import { formatMoneyIntl } from '../domain/preferences';
import type { ConfidenceLevel, FormulationConfig, OptimizationMeta, OptimizationMode } from '../domain/types';
import { t } from '../i18n';

interface EngineModeSelectorProps {
  config: FormulationConfig;
  meta?: OptimizationMeta;
  prefs: AppPreferences;
  onChangeConfig: (next: FormulationConfig) => void;
}

export default function EngineModeSelector({
  config,
  meta,
  prefs,
  onChangeConfig,
}: EngineModeSelectorProps) {
  const lang = prefs.language;
  const strategy = config.solverStrategy ?? { mode: 'min_cost' as OptimizationMode };
  const activeMode = strategy.mode;

  const setStrategy = (patch: Partial<NonNullable<FormulationConfig['solverStrategy']>>) => {
    onChangeConfig({
      ...config,
      solverStrategy: {
        ...strategy,
        ...patch,
      },
    });
  };

  const modes: Array<{
    id: OptimizationMode;
    label: string;
    desc: string;
    icon: typeof DollarSign;
  }> = [
    { id: 'min_cost', label: t(lang, 'modeMinCost'), desc: t(lang, 'modeMinCostDesc'), icon: DollarSign },
    { id: 'max_quality', label: t(lang, 'modeMaxQuality'), desc: t(lang, 'modeMaxQualityDesc'), icon: Sparkles },
    { id: 'max_roi', label: t(lang, 'modeMaxRoi'), desc: t(lang, 'modeMaxRoiDesc'), icon: TrendingUp },
    { id: 'robust', label: t(lang, 'modeRobust'), desc: t(lang, 'modeRobustDesc'), icon: ShieldCheck },
    { id: 'goal_eco', label: t(lang, 'modeGoalEco'), desc: t(lang, 'modeGoalEcoDesc'), icon: Leaf },
  ];

  const activeDesc = modes.find((m) => m.id === activeMode)?.desc ?? '';

  return (
    <div className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
          <h2 className="text-sm font-semibold text-[var(--color-ink)]">{t(lang, 'solverEngineTitle')}</h2>
        </div>
        {meta && (
          <span className="text-[11px] font-mono tabular-nums text-[var(--color-ink-muted)] whitespace-nowrap shrink-0">
            Q {meta.qualityIndexPct.toFixed(1)}% · P{meta.confidencePct} · {meta.energyBasisUsed}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={t(lang, 'solverEngineTitle')}>
        {modes.map((m, idx) => {
          const Icon = m.icon;
          const active = activeMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setStrategy({ mode: m.id })}
              className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-left flex items-center gap-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                idx === modes.length - 1 ? 'col-span-2 justify-center sm:justify-start' : ''
              } ${
                active
                  ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-ink)]'
                  : 'bg-[var(--color-canvas)] border-[var(--color-hairline)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[var(--color-accent)]' : ''}`} />
              <span>{m.label}</span>
            </button>
          );
        })}
      </div>

      <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed">{activeDesc}</p>

      {(activeMode === 'max_quality' || activeMode === 'max_roi') && (
        <label className="block pt-1">
          <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block mb-1">
            {t(lang, 'budgetCapLabel')} (PYG/kg{strategy.budgetCapPYGPerKg ? ` · ${formatMoneyIntl(strategy.budgetCapPYGPerKg, prefs.currency, prefs.fxRatesPYG, undefined, lang)}` : ''})
          </span>
          <input
            type="number"
            min={0}
            step={50}
            placeholder={t(lang, 'budgetCapAutoPlaceholder')}
            value={strategy.budgetCapPYGPerKg ?? ''}
            onChange={(e) =>
              setStrategy({
                budgetCapPYGPerKg: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0),
              })
            }
            className="w-full h-9 px-3 rounded-lg bg-[var(--color-canvas)] border border-[var(--color-hairline)] font-mono text-xs tabular-nums text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/25"
          />
        </label>
      )}

      {activeMode === 'robust' && (
        <div className="space-y-1.5 pt-1">
          <span className="text-[11px] font-medium text-[var(--color-ink-muted)] block">
            {t(lang, 'confidenceLevelLabel')}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {([0.8, 0.9, 0.95] as ConfidenceLevel[]).map((lvl) => {
              const selected = (strategy.confidenceLevel ?? 0.9) === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setStrategy({ confidenceLevel: lvl })}
                  className={`min-h-[34px] rounded-lg border font-mono text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-ink)]'
                      : 'bg-[var(--color-canvas)] border-[var(--color-hairline)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  P{Math.round(lvl * 100)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-2 pt-2 border-t border-[var(--color-hairline)] text-xs text-[var(--color-ink-muted)]">
        {config.species !== 'vacunos' && (
          <>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.energyBasis === 'EN'}
                onChange={(e) =>
                  onChangeConfig({ ...config, energyBasis: e.target.checked ? 'EN' : 'EM' })
                }
                className="w-4 h-4 accent-[var(--color-accent)]"
              />
              {t(lang, 'useNetEnergyOpt')}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(strategy.advancedAAProfile)}
                onChange={(e) => setStrategy({ advancedAAProfile: e.target.checked })}
                className="w-4 h-4 accent-[var(--color-accent)]"
              />
              {t(lang, 'useAdvancedAA')}
            </label>
          </>
        )}

        {config.species === 'vacunos' && (
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(strategy.strictRumenGuards)}
              onChange={(e) => setStrategy({ strictRumenGuards: e.target.checked })}
              className="w-4 h-4 accent-[var(--color-accent)]"
            />
            {t(lang, 'strictRumenGuardsLabel')}
          </label>
        )}
      </div>
    </div>
  );
}
