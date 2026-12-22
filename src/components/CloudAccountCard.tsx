import type { User } from 'firebase/auth';
import { Cloud, CloudOff, LogIn, LogOut, RefreshCw } from 'lucide-react';
import type { Language } from '../domain/preferences';
import { t } from '../i18n';

interface CloudAccountCardProps {
  lang: Language;
  user: User | null;
  authReady: boolean;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncAt: string | null;
  syncError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
}

export default function CloudAccountCard({
  lang,
  user,
  authReady,
  syncStatus,
  lastSyncAt,
  syncError,
  onSignIn,
  onSignOut,
  onSyncNow,
}: CloudAccountCardProps) {
  return (
    <section className="rounded-2xl bg-[var(--color-surface)] border border-[var(--color-hairline)] p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          {user ? (
            <Cloud className="w-5 h-5 text-[var(--color-accent)] mt-0.5 shrink-0" />
          ) : (
            <CloudOff className="w-5 h-5 text-[var(--color-ink-muted)] mt-0.5 shrink-0" />
          )}
          <div>
            <h2 className="text-base font-semibold text-[var(--color-ink)]">{t(lang, 'cloudSyncTitle')}</h2>
            <p className="text-xs text-[var(--color-ink-muted)] mt-0.5">{t(lang, 'cloudSyncDesc')}</p>
          </div>
        </div>

        <span className="text-xs font-mono text-[var(--color-ink-muted)]">
          {!authReady
            ? '...'
            : syncStatus === 'syncing'
            ? t(lang, 'cloudStatusSyncing')
            : user
            ? t(lang, 'cloudStatusConnected')
            : t(lang, 'cloudStatusLocal')}
        </span>
      </div>

      {syncError && (
        <div className="px-3.5 py-2.5 rounded-xl border border-[var(--color-danger)]/35 bg-[var(--color-danger-soft)] text-xs text-[var(--color-danger)]">
          {syncError}
        </div>
      )}

      {user ? (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--color-hairline)]">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--color-ink)] truncate">
              {user.displayName || user.email}
            </p>
            <p className="text-xs font-mono text-[var(--color-ink-muted)] truncate">
              {user.email}
              {lastSyncAt ? ` · ${new Date(lastSyncAt).toLocaleTimeString()}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncStatus === 'syncing'}
              onClick={onSyncNow}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink)] hover:border-[var(--color-accent)] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              {t(lang, 'cloudSyncNow')}
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t(lang, 'cloudSignOut')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--color-hairline)]">
          <p className="text-xs text-[var(--color-ink-muted)]">{t(lang, 'cloudSignInPrompt')}</p>
          <button
            type="button"
            disabled={!authReady}
            onClick={onSignIn}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg bg-[var(--color-accent)] text-white dark:text-[#04140e] text-xs sm:text-sm font-semibold hover:bg-[var(--color-accent-hover)] disabled:opacity-50 whitespace-nowrap"
          >
            <LogIn className="w-4 h-4" />
            {t(lang, 'cloudSignInGoogle')}
          </button>
        </div>
      )}
    </section>
  );
}
