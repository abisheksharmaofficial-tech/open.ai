import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { BRAND_NAME } from './typesAndRegistry';
import { STORAGE_KEY } from './engine/runtimeAndTimer';

const RELOAD_ATTEMPT_SESSION_KEY = 'trick_a4if_recovery_reloads_v1';
const APP_CACHE_PREFIX = 'trick-a4if-open-ai-';
const MAX_CONSECUTIVE_RELOADS = 2;

export function clearRecoveryReloadCounter(): void {
  try {
    window.sessionStorage.removeItem(RELOAD_ATTEMPT_SESSION_KEY);
  } catch {
    // Ignore sessionStorage restrictions.
  }
}

function getConsecutiveReloadCount(): number {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_ATTEMPT_SESSION_KEY);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function incrementReloadCount(): number {
  const next = getConsecutiveReloadCount() + 1;
  try {
    window.sessionStorage.setItem(RELOAD_ATTEMPT_SESSION_KEY, String(next));
  } catch {
    // Ignore sessionStorage restrictions.
  }
  return next;
}

function resolveServiceWorkerPaths(): { swUrl: string; scope: string } {
  const baseUrl = import.meta.env.BASE_URL || '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return {
    swUrl: `${normalizedBase}sw.js`,
    scope: normalizedBase,
  };
}

function sanitizeDiagnosticText(raw: string, maxLen = 500): string {
  return raw
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[REDACTED_JWT]')
    .replace(/\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis):\/\/[^\s"'`]+/gi, '[REDACTED_DB_URI]')
    .replace(/(https?:\/\/[^\s?#"'`]+)\?[^\s"'`]+/gi, '$1?[REDACTED_QUERY]')
    .replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/\b(?:ghp_|github_pat_|glpat-|xox[baprs]-)[A-Za-z0-9_-]{10,}/g, '[REDACTED_TOKEN]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:password|passwd|secret|token|api_?key)\s*[:=]\s*[^\s,;]+/gi, '[REDACTED_CREDENTIAL]')
    .slice(0, maxLen);
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorName: string;
  errorMessage: string;
  componentStack: string;
  confirmReset: boolean;
  isResetting: boolean;
  reloadCount: number;
  clipboardStatus: 'IDLE' | 'COPIED' | 'BLOCKED';
}

class RootErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorName: 'Error',
    errorMessage: '',
    componentStack: '',
    confirmReset: false,
    isResetting: false,
    reloadCount: getConsecutiveReloadCount(),
    clipboardStatus: 'IDLE',
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorName: sanitizeDiagnosticText(error.name || 'Error', 60),
      errorMessage: sanitizeDiagnosticText(
        error.message || 'Unexpected workstation rendering error.',
        400
      ),
      reloadCount: getConsecutiveReloadCount(),
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    const safeStack = sanitizeDiagnosticText(errorInfo.componentStack ?? '', 2500);
    this.setState({ componentStack: safeStack });

    if (import.meta.env.DEV) {
      console.error(`[${BRAND_NAME}] Uncaught UI Render Error:`, error, errorInfo);
    }
  }

  private buildAllowlistedDiagnosticPayload(): string {
    return [
      `[${BRAND_NAME} — ALLOWLISTED DIAGNOSTIC REPORT]`,
      `Timestamp: ${new Date().toISOString()}`,
      `Environment: ${import.meta.env.PROD ? 'production' : 'development'}`,
      `Pathname: ${window.location.pathname}`,
      `ReloadAttempts: ${this.state.reloadCount}/${MAX_CONSECUTIVE_RELOADS}`,
      `ErrorType: ${this.state.errorName}`,
      `ErrorMessage: ${this.state.errorMessage}`,
      `ComponentStack:\n${this.state.componentStack || 'Unavailable'}`,
    ].join('\n');
  }

  private handleSafeReload = (): void => {
    if (this.state.isResetting) {
      return;
    }
    const count = incrementReloadCount();
    this.setState({ reloadCount: count });
    window.location.reload();
  };

  private handleCopyDiagnostics = async (): Promise<void> => {
    const payload = this.buildAllowlistedDiagnosticPayload();
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(payload);
        this.setState({ clipboardStatus: 'COPIED' });
        return;
      } catch {
        // Fallback to visible selectable textarea.
      }
    }
    this.setState({ clipboardStatus: 'BLOCKED' });
  };

  private handleRequestReset = (): void => {
    if (this.state.isResetting) {
      return;
    }
    this.setState({ confirmReset: true });
  };

  private handleCancelReset = (): void => {
    if (this.state.isResetting) {
      return;
    }
    this.setState({ confirmReset: false });
  };

  private handleExecuteScopedReset = async (): Promise<void> => {
    if (this.state.isResetting) {
      return;
    }
    this.setState({ isResetting: true });

    try {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage access errors during recovery.
      }

      if ('serviceWorker' in navigator) {
        try {
          const { swUrl } = resolveServiceWorkerPaths();
          const expectedSwUrl = new URL(swUrl, window.location.origin).href;
          const registrations = await navigator.serviceWorker.getRegistrations();
          const ownRegistrations = registrations.filter((reg) =>
            [
              reg.active?.scriptURL,
              reg.waiting?.scriptURL,
              reg.installing?.scriptURL,
            ].some((url) => url === expectedSwUrl)
          );
          await Promise.all(ownRegistrations.map((reg) => reg.unregister()));
        } catch {
          // Ignore SW unregistration errors.
        }
      }

      if ('caches' in window) {
        try {
          const keys = await window.caches.keys();
          const ownCacheKeys = keys.filter((key) => key.startsWith(APP_CACHE_PREFIX));
          await Promise.all(ownCacheKeys.map((key) => window.caches.delete(key)));
        } catch {
          // Ignore Cache API errors.
        }
      }

      clearRecoveryReloadCounter();
      window.location.reload();
    } finally {
      this.setState({ isResetting: false });
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isReloadLoopDetected = this.state.reloadCount >= MAX_CONSECUTIVE_RELOADS;
    const diagnosticPayload = this.buildAllowlistedDiagnosticPayload();

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070b12] p-6 text-slate-100">
        <div className="w-full max-w-lg rounded-2xl border border-rose-500/40 bg-slate-950 p-6 shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold tracking-wider text-emerald-400 uppercase">
              {BRAND_NAME}
            </p>
            <span className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
              {import.meta.env.PROD ? 'PRODUCTION GUARD' : 'DEV DIAGNOSTIC'}
            </span>
          </div>

          <h1 className="mt-2 text-lg font-bold text-slate-100">
            Workstation Recovery Mode
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            A rendering fault was isolated. Only this workstation&apos;s scoped storage key ({STORAGE_KEY}) and cache prefix ({APP_CACHE_PREFIX}*) will be cleared if you confirm a reset.
          </p>

          <div className="mt-3 rounded-lg border border-slate-800 bg-slate-900 p-3 font-mono text-xs text-rose-300">
            <span className="font-bold">{this.state.errorName}:</span> {this.state.errorMessage}
          </div>

          {this.state.clipboardStatus === 'BLOCKED' && (
            <div className="mt-3 space-y-1.5">
              <p className="text-xs text-amber-300">
                Clipboard access blocked by browser. Copy the sanitized diagnostic log manually below:
              </p>
              <textarea
                readOnly
                rows={6}
                value={diagnosticPayload}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-lg border border-amber-500/40 bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200 outline-none"
              />
            </div>
          )}

          {this.state.componentStack && this.state.clipboardStatus !== 'BLOCKED' && (
            <details className="mt-2 rounded-lg border border-slate-800/80 bg-slate-900/60 p-2.5 text-xs text-slate-400">
              <summary className="cursor-pointer font-medium text-slate-300">
                View Sanitized Component Stack
              </summary>
              <pre className="mt-2 max-h-36 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-slate-400">
                {this.state.componentStack}
              </pre>
            </details>
          )}

          {isReloadLoopDetected && (
            <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200">
              Repeated crash detected across reloads. Safe Reload is locked to prevent an infinite loop—copy the diagnostic log or perform a scoped state reset.
            </div>
          )}

          {!this.state.confirmReset ? (
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={isReloadLoopDetected || this.state.isResetting}
                onClick={this.handleSafeReload}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Safe Reload ({this.state.reloadCount}/{MAX_CONSECUTIVE_RELOADS})
              </button>

              <button
                type="button"
                disabled={this.state.isResetting}
                onClick={() => {
                  void this.handleCopyDiagnostics();
                }}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
              >
                {this.state.clipboardStatus === 'COPIED'
                  ? 'Diagnostics Copied'
                  : 'Copy Error Log'}
              </button>

              <button
                type="button"
                disabled={this.state.isResetting}
                onClick={this.handleRequestReset}
                className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
              >
                Reset App State...
              </button>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-rose-500/50 bg-rose-950/30 p-3.5">
              <p className="text-xs font-semibold text-rose-200">
                Confirm scoped reset? This will erase saved timers, cooldowns, and Code Dock notes for {BRAND_NAME} only, and clear its offline cache.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={this.state.isResetting}
                  onClick={() => {
                    void this.handleExecuteScopedReset();
                  }}
                  className="rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {this.state.isResetting ? 'Cleaning & Reloading...' : 'Yes, Wipe & Recover'}
                </button>
                <button
                  type="button"
                  disabled={this.state.isResetting}
                  onClick={this.handleCancelReset}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-40"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
}

function installGlobalRuntimeGuards(): void {
  window.addEventListener('error', (event: ErrorEvent) => {
    const rawMsg =
      event.error instanceof Error ? event.error.message : String(event.message || 'Runtime error');
    const safeMsg = sanitizeDiagnosticText(rawMsg);
    if (import.meta.env.DEV) {
      console.error(`[${BRAND_NAME}] Global Runtime Error:`, safeMsg);
    }
  });

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const rawReason =
      event.reason instanceof Error
        ? event.reason.message
        : typeof event.reason === 'string'
          ? event.reason
          : 'Unhandled promise rejection';
    const safeReason = sanitizeDiagnosticText(rawReason);
    if (import.meta.env.DEV) {
      console.error(`[${BRAND_NAME}] Unhandled Promise Rejection:`, safeReason);
    }
  });
}

installGlobalRuntimeGuards();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root mount element "#root" was not found in index.html.');
}

createRoot(rootElement).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>
);

if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  window.location.protocol === 'https:'
) {
  window.addEventListener('load', () => {
    const { swUrl, scope } = resolveServiceWorkerPaths();
    void navigator.serviceWorker
      .register(swUrl, { scope })
      .catch((err: unknown) => {
        if (import.meta.env.DEV) {
          console.warn(`[${BRAND_NAME}] Service Worker registration failed:`, err);
        }
      });
  });
}