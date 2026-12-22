import { Capacitor } from '@capacitor/core';
import type { User } from 'firebase/auth';
import { Download, Globe, Moon, RotateCcw, Scale, Sun, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  CURRENCY_LIST,
  CURRENCY_META,
  DEFAULT_FX_RATES_PYG,
  DEFAULT_PREFERENCES,
  NUTRITION_STANDARDS,
  type AppPreferences,
  type EnergyUnit,
  type Language,
  type ThemeMode,
  type UnitSystem,
} from '../domain/preferences';
import type { Currency } from '../domain/types';
import { t } from '../i18n';
import { buildBackupPayload, restoreFromBackupPayload } from '../core/storage';
import { saveTextExport, type ExportOutcome } from '../io/native-export';
import CloudAccountCard from './CloudAccountCard';

interface SettingsViewProps {
  prefs: AppPreferences;
  onChangePrefs: (next: AppPreferences) => void;
  onBackupRestored: () => void;
  onExportOutcome: (outcome: ExportOutcome) => void;
  cloudUser: User | null;
  authReady: boolean;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncAt: string | null;
  syncError: string | null;
  onSignInCloud: () => void;
  onSignOutCloud: () => void;
  onSyncNow: () => void;
}

export default function SettingsView({
  prefs,
  onChangePrefs,
  onBackupRestored,
  onExportOutcome,
  cloudUser,
  authReady,
  syncStatus,
  lastSyncAt,
  syncError,
  onSignInCloud,
  onSignOutCloud,
  onSyncNow,
}: SettingsViewProps) {
  const lang = prefs.language;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const patch = (partial: Partial<AppPreferences>) => onChangePrefs({ ...prefs, ...partial });

  const setFx = (cur: Currency, value: number) => {
    if (cur === 'PYG') return;
    patch({
      fxRatesPYG: {
        ...prefs.fxRatesPYG,
        [cur]: Math.max(0.01, value),
      },
    });
  };

  const handleImport = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = restoreFromBackupPayload(text);
      setFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) onBackupRestored();
    };
    reader.readAsText(file);
  };

  const platformLabel = Capacitor.isNativePlatform()
    ? `Android Native APK (${Capacitor.getPlatform()})`
    : 'Web / PWA Offline-First';

  const cardCls =
    'rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] p-5 sm:p-6 space-y-4';
  const inputCls =
    'w-full h-10 px-3 rounded-lg bg-[var(--color-canvas)] border border-[var(--color-hairline)] text-sm text-[var(--color-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/30 focus:border-[var(--color-accent)]';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-14 space-y-6">
      {/* Header */}
      <div className="pb-5 border-b border-[var(--color-hairline)] flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--color-ink)]">
            {t(lang, 'settingsTitle')}
          </h1>
          <p className="text-sm text-[var(--color-ink-muted)] mt-1">
            {t(lang, 'settingsSubtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChangePrefs({ ...DEFAULT_PREFERENCES, fxRatesPYG: { ...DEFAULT_FX_RATES_PYG } })}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t(lang, 'restoreDefaults')}
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs font-medium ${
            feedback.ok
              ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)]/35 text-[var(--color-ink)]'
              : 'bg-[var(--color-danger-soft)] border-[var(--color-danger)]/35 text-[var(--color-danger)]'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {/* Cloud Account & Multi-Device Sync */}
      <CloudAccountCard
        lang={lang}
        user={cloudUser}
        authReady={authReady}
        syncStatus={syncStatus}
        lastSyncAt={lastSyncAt}
        syncError={syncError}
        onSignIn={onSignInCloud}
        onSignOut={onSignOutCloud}
        onSyncNow={onSyncNow}
      />

      {/* Language + Theme row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className={cardCls}>
          <div className="flex items-start gap-3">
            <Globe className="w-5 h-5 text-[var(--color-accent)] mt-0.5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'secLanguage')}</h2>
              <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{t(lang, 'secLanguageDesc')}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            {(
              [
                ['es', 'Español', 'Paraguay · LatAm · ES'],
                ['en', 'English', 'International · Global'],
              ] as Array<[Language, string, string]>
            ).map(([code, title, sub]) => {
              const active = prefs.language === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => patch({ language: code })}
                  aria-pressed={active}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-ink)]'
                      : 'bg-[var(--color-canvas)] border-[var(--color-hairline)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <div className="text-sm font-semibold">{title}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">{sub}</div>
                </button>
              );
            })}
          </div>
        </section>

        <section className={cardCls}>
          <div className="flex items-start gap-3">
            {prefs.theme === 'dark' ? (
              <Moon className="w-5 h-5 text-[var(--color-brass)] mt-0.5 shrink-0" />
            ) : (
              <Sun className="w-5 h-5 text-[var(--color-brass)] mt-0.5 shrink-0" />
            )}
            <div>
              <h2 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'secTheme')}</h2>
              <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{t(lang, 'secThemeDesc')}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            {(
              [
                ['dark', t(lang, 'themeDark'), lang === 'en' ? 'Low-glare precision console' : 'Consola de precisión oscura'],
                ['light', t(lang, 'themeLight'), lang === 'en' ? 'High-contrast daylight lab' : 'Laboratorio claro para campo'],
              ] as Array<[ThemeMode, string, string]>
            ).map(([mode, title, sub]) => {
              const active = prefs.theme === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => patch({ theme: mode })}
                  aria-pressed={active}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-ink)]'
                      : 'bg-[var(--color-canvas)] border-[var(--color-hairline)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <div className="text-sm font-semibold">{title}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">{sub}</div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Multi-currency & FX */}
      <section className={cardCls}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'secCurrency')}</h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{t(lang, 'secCurrencyDesc')}</p>
          </div>
          <button
            type="button"
            onClick={() => patch({ fxRatesPYG: { ...DEFAULT_FX_RATES_PYG } })}
            className="text-xs font-medium text-[var(--color-accent)] hover:underline whitespace-nowrap"
          >
            {t(lang, 'resetFx')}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {CURRENCY_LIST.map((code) => {
            const meta = CURRENCY_META[code];
            const active = prefs.currency === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => patch({ currency: code })}
                aria-pressed={active}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  active
                    ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-ink)]'
                    : 'bg-[var(--color-canvas)] border-[var(--color-hairline)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-mono font-semibold text-sm">{code}</span>
                  <span className="text-[11px] font-mono opacity-80">{meta.symbol}</span>
                </div>
                <div className="text-[11px] opacity-80 mt-0.5 truncate">{meta.region}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--color-hairline)]">
          {(['USD', 'BRL', 'EUR', 'ARS'] as Currency[]).map((code) => (
            <label key={code} className="block">
              <span className="text-[11px] text-[var(--color-ink-muted)] block mb-1">
                1 {code} → PYG
              </span>
              <input
                type="number"
                step="any"
                min={0.01}
                value={prefs.fxRatesPYG[code]}
                onChange={(e) => setFx(code, Number(e.target.value) || DEFAULT_FX_RATES_PYG[code])}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </label>
          ))}
        </div>
      </section>

      {/* Units, Energy & International Reference Standards */}
      <section className={cardCls}>
        <div className="flex items-start gap-3">
          <Scale className="w-5 h-5 text-[var(--color-accent)] mt-0.5 shrink-0" />
          <div>
            <h2 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'secUnits')}</h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{t(lang, 'secUnitsDesc')}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block">
            <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1.5">
              {t(lang, 'unitSystemLabel')}
            </span>
            <select
              value={prefs.unitSystem}
              onChange={(e) => patch({ unitSystem: e.target.value as UnitSystem })}
              className={inputCls}
            >
              <option value="metric">{t(lang, 'unitMetric')}</option>
              <option value="imperial">{t(lang, 'unitImperial')}</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1.5">
              {t(lang, 'energyUnitLabel')}
            </span>
            <select
              value={prefs.energyUnit}
              onChange={(e) => patch({ energyUnit: e.target.value as EnergyUnit })}
              className={inputCls}
            >
              <option value="kcal">kcal/kg (LatAm / Rostagno)</option>
              <option value="Mcal">Mcal/kg (NASEM / BR-CORTE)</option>
              <option value="MJ">MJ/kg (Europe / CVB / INRA)</option>
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-[var(--color-ink-muted)] block mb-1.5">
              {t(lang, 'facilityLabel')}
            </span>
            <input
              type="text"
              value={prefs.facilityName}
              onChange={(e) => patch({ facilityName: e.target.value })}
              placeholder="AgroFeed Studio"
              className={inputCls}
            />
          </label>
        </div>

        <div className="space-y-2 pt-2">
          <span className="text-xs font-medium text-[var(--color-ink-muted)] block">
            {t(lang, 'standardLabel')}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {NUTRITION_STANDARDS.map((std) => {
              const active = prefs.standard === std.id;
              return (
                <button
                  key={std.id}
                  type="button"
                  onClick={() => patch({ standard: std.id, energyUnit: std.recommendedEnergy })}
                  aria-pressed={active}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-[var(--color-accent-soft)] border-[var(--color-accent)] text-[var(--color-ink)]'
                      : 'bg-[var(--color-canvas)] border-[var(--color-hairline)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--color-ink)]">{std.shortLabel}</span>
                    <span className="text-[11px] font-mono text-[var(--color-ink-muted)]">{std.recommendedEnergy}/kg</span>
                  </div>
                  <div className="text-[11px] mt-1 leading-relaxed">
                    {lang === 'en' ? std.descriptionEn : std.descriptionEs}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[var(--color-ink-muted)] leading-relaxed pt-1">
            {t(lang, 'standardHonestNote')}
          </p>
        </div>
      </section>

      {/* Offline Backup & Runtime */}
      <section className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'secData')}</h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{t(lang, 'secDataDesc')}</p>
          </div>
          <span className="text-xs font-mono text-[var(--color-ink-muted)]">
            {t(lang, 'platformStatus')}: <strong className="text-[var(--color-ink)]">{platformLabel}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={async () => {
              const out = await saveTextExport(
                `AgroFeed_Backup_${new Date().toISOString().slice(0, 10)}.json`,
                buildBackupPayload(),
                'application/json;charset=utf-8',
                'AgroFeed Backup'
              );
              onExportOutcome(out);
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg bg-[var(--color-accent)] text-white dark:text-[#04140e] text-xs font-semibold hover:bg-[var(--color-accent-hover)]"
          >
            <Download className="w-4 h-4" />
            {t(lang, 'exportAllJson')}
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-muted)]"
          >
            <Upload className="w-4 h-4" />
            {t(lang, 'importBackup')}
          </button>

          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              handleImport(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
        </div>
      </section>
    </div>
  );
}
