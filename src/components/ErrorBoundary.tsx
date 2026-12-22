import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('AgroFeed ErrorBoundary caught error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error && parsed?.operationType) {
          friendly = `Cloud sync (${parsed.operationType}): ${parsed.error}`;
        }
      } catch {
        // plain string message
      }

      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--color-canvas)] text-[var(--color-ink)]">
          <div className="max-w-md w-full rounded-2xl border border-[var(--color-hairline)] bg-[var(--color-surface)] p-6 space-y-4">
            <h1 className="text-lg font-semibold">AgroFeed Studio</h1>
            <p className="text-sm text-[var(--color-ink-muted)] break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="min-h-[40px] px-4 rounded-lg bg-[var(--color-accent)] text-sm font-semibold text-white dark:text-[#04140e]"
            >
              Reintentar / Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
