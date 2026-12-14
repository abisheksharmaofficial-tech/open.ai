import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  KeyRound,
  Lock,
  OctagonAlert,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  ShieldAlert,
  Terminal,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AiNodeConfig,
  GlobalRouterSettings,
  HandoffContext,
  NetworkHealthSnapshot,
  NodeRuntimeState,
} from '../typesAndRegistry';
import {
  formatDurationHms,
  generateHandoffPrompt,
  type HandoverPendingInfo,
  type LaunchWorkspaceResult,
  type LiveWorkspaceMetrics,
} from '../engine/runtimeAndTimer';

const SECRET_PATTERNS: readonly { label: string; regex: RegExp }[] = [
  { label: 'sk- Secret Key', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}/ },
  { label: 'AIza API Key', regex: /\bAIza[0-9A-Za-z_-]{20,}/ },
  { label: 'GitHub Token (ghp_/github_pat_)', regex: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/ },
  { label: 'GitLab Token (glpat-)', regex: /\bglpat-[A-Za-z0-9_-]{16,}/ },
  { label: 'Slack Token (xoxb-)', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { label: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: 'Bearer Auth Token', regex: /\bBearer\s+[A-Za-z0-9._-]{16,}/ },
];

function detectPotentialSecrets(text: string): string[] {
  if (text.trim().length === 0) {
    return [];
  }
  const findings: string[] = [];
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.regex.test(text)) {
      findings.push(pattern.label);
    }
  }
  return findings;
}

export interface ActiveWorkspaceStageProps {
  nodes: readonly AiNodeConfig[];
  runtimeMap: Record<string, NodeRuntimeState>;
  activeNode: AiNodeConfig | null;
  activeRuntime: NodeRuntimeState | null;
  settings: GlobalRouterSettings;
  metrics: LiveWorkspaceMetrics;
  handoverPending: HandoverPendingInfo | null;
  networkHealth: NetworkHealthSnapshot;
  lastLaunchResult: LaunchWorkspaceResult | null;
  nowMs: number;
  onLaunchNode: (nodeId: string) => void;
  onLaunchRecommended: () => void;
  onPauseSession: () => void;
  onTriggerEarlyLimit: (nodeId: string) => void;
  onExecuteHandover: () => void;
  onDismissHandover: () => void;
  onRefreshNetwork: () => void;
}

function getHandoverReasonText(reason: HandoverPendingInfo['reason']): string {
  switch (reason) {
    case 'PRE_LIMIT':
      return '2h Pre-Limit Safety Buffer Reached';
    case 'ROUND_ROBIN':
      return 'Round-Robin Interval Completed';
    case 'EARLY_LIMIT':
      return 'Early Upstream Limit Reported';
  }
}

export function ActiveWorkspaceStage({
  nodes,
  runtimeMap,
  activeNode,
  activeRuntime,
  settings,
  metrics,
  handoverPending,
  networkHealth,
  lastLaunchResult,
  nowMs,
  onLaunchNode,
  onLaunchRecommended,
  onPauseSession,
  onTriggerEarlyLimit,
  onExecuteHandover,
  onDismissHandover,
  onRefreshNetwork,
}: ActiveWorkspaceStageProps) {
  const handoverFromNode = useMemo(() => {
    if (!handoverPending) {
      return null;
    }
    return nodes.find((n) => n.id === handoverPending.fromNodeId) ?? null;
  }, [nodes, handoverPending]);

  const handoverToNode = useMemo(() => {
    if (!handoverPending || !handoverPending.toNodeId) {
      return null;
    }
    return nodes.find((n) => n.id === handoverPending.toNodeId) ?? null;
  }, [nodes, handoverPending]);

  const nextRecoveryRemainingMs = useMemo(() => {
    let earliest: number | null = null;
    for (const node of nodes) {
      if (!node.enabled) {
        continue;
      }
      const rt = runtimeMap[node.id];
      if (!rt || rt.cooldownUntilMs === null || rt.cooldownUntilMs <= nowMs) {
        continue;
      }
      if (earliest === null || rt.cooldownUntilMs < earliest) {
        earliest = rt.cooldownUntilMs;
      }
    }
    return earliest !== null ? Math.max(0, earliest - nowMs) : null;
  }, [nodes, runtimeMap, nowMs]);

  const thresholdPct =
    metrics.activeThresholdMs > 0
      ? Math.min(100, Math.round((metrics.activeElapsedSessionMs / metrics.activeThresholdMs) * 100))
      : 0;

  const fromName = handoverFromNode?.name ?? handoverPending?.fromNodeId ?? 'Previous node';
  const fromCooldownHours = handoverFromNode?.cooldownHours ?? 2;

  return (
    <section className="bg-workstation-grid flex flex-col gap-4 border-b border-slate-800/90 p-4 lg:p-5">
      {metrics.preSwitchCountdownSec !== null && activeNode && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/60 bg-amber-950/40 px-4 py-3 text-amber-100 shadow-lg"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <p className="text-xs font-bold tracking-wide text-amber-200 uppercase">
                Pre-Switch Alert Â· {metrics.preSwitchCountdownSec}s Remaining
              </p>
              <p className="text-xs text-amber-100/90">
                {activeNode.name} will transition to Graceful Handover shortly. Your active chat window will stay open so no code is lost.
              </p>
            </div>
          </div>
          <span className="tabular-nums-mono rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1 text-sm font-bold text-amber-200">
            {metrics.preSwitchCountdownSec}s
          </span>
        </div>
      )}

      {handoverPending && (
        <div className="animate-handover-glow rounded-2xl border border-amber-500/50 bg-slate-950/95 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg border border-amber-500/40 bg-amber-500/15 p-2 text-amber-300">
                <ArrowRightLeft className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold tracking-wider text-amber-300 uppercase">
                    Graceful Handover Active
                  </span>
                  <span className="text-xs font-medium text-slate-300">
                    {getHandoverReasonText(handoverPending.reason)}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-semibold text-slate-100">
                  {fromName} <span className="text-slate-500">&rarr;</span>{' '}
                  {handoverToNode ? (
                    <span className="text-emerald-300">{handoverToNode.name}</span>
                  ) : (
                    <span className="text-rose-300">No Ready Node Available</span>
                  )}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {handoverPending.reason === 'ROUND_ROBIN'
                    ? `${fromName} is paused in READY state (no cooldown) for the next rotation round. Its AI window stays open so you can finish copying code before switching.`
                    : `${fromName} has entered ${fromCooldownHours}h cooldown rest. Its AI window remains open safely so you can finish copying streaming code before continuing.`}
                </p>
                {!handoverToNode && (
                  <p className="mt-1 text-xs text-rose-300/90">
                    All enabled nodes are currently cooling down. Release a cooled node from the sidebar or wait for recovery.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {handoverToNode && (
                <button
                  type="button"
                  onClick={onExecuteHandover}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                >
                  <Rocket className="h-3.5 w-3.5" />
                  <span>Copy Handoff &amp; Launch {handoverToNode.name}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onDismissHandover}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                <span>Dismiss</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {activeNode && activeRuntime ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex h-2.5 w-2.5 rounded-full ${
                    activeNode.enabled
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                      : 'bg-rose-400'
                  }`}
                />
                <h2 className="text-base font-bold text-slate-100 sm:text-lg">
                  {activeNode.name}
                </h2>
                <span className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300">
                  {activeNode.category}
                </span>
                {!activeNode.enabled && (
                  <span className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300 uppercase">
                    Node Disabled
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                {activeNode.enabled ? (
                  <a
                    href={activeNode.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-cyan-300 hover:text-cyan-200 hover:underline"
                  >
                    <span>{activeNode.url}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                    <Lock className="h-3 w-3 text-rose-400" />
                    <span>{activeNode.hostname} (Locked / Disabled)</span>
                  </span>
                )}
                <span>Â·</span>
                <span>Sessions Today: {activeRuntime.totalSessionsToday}</span>
                <span>Â·</span>
                <span>
                  Max Est: {activeNode.estimatedMaxHours}h / Safe: {activeNode.safeSwitchHours}h
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!activeNode.enabled}
                onClick={() => onLaunchNode(activeNode.id)}
                className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Re-Open Split Window</span>
              </button>
              <button
                type="button"
                onClick={onPauseSession}
                className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={() => onTriggerEarlyLimit(activeNode.id)}
                className="flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/25"
              >
                <OctagonAlert className="h-3.5 w-3.5" />
                <span>Limit Reached â€” Switch Now</span>
              </button>
            </div>
          </div>

          {!activeNode.enabled && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
              <Lock className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                This AI node was disabled in Limits &amp; Tuning. Re-enable it or switch to another healthy node.
              </span>
            </div>
          )}

          {lastLaunchResult && !lastLaunchResult.launched && activeNode.enabled && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{lastLaunchResult.error ?? 'Popup blocked by browser.'}</span>
              </div>
              <a
                href={activeNode.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded border border-rose-400/50 bg-rose-500/20 px-2.5 py-1 font-semibold text-rose-100 hover:bg-rose-500/30"
              >
                Open Safe Direct Tab
              </a>
            </div>
          )}

          {lastLaunchResult &&
            lastLaunchResult.launched &&
            lastLaunchResult.normalizedUrl === activeNode.url &&
            activeNode.enabled && (
              <p className="mt-2.5 text-[11px] text-emerald-400/90">
                Companion target <span className="font-mono">{lastLaunchResult.targetName}</span> active (
                {lastLaunchResult.environment}).
              </p>
            )}

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <p className="text-[11px] text-slate-400">Active Session Elapsed</p>
              <p className="tabular-nums-mono mt-1 text-xl font-bold text-slate-100">
                {formatDurationHms(metrics.activeElapsedSessionMs)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <p className="text-[11px] text-slate-400">Time Until 2h Pre-Limit Switch</p>
              <p className="tabular-nums-mono mt-1 text-xl font-bold text-emerald-300">
                {formatDurationHms(metrics.activeRemainingThresholdMs)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
              <p className="text-[11px] text-slate-400">
                {settings.rotationMode === 'HOURLY_ROUND_ROBIN'
                  ? 'Round-Robin Switch In'
                  : 'Mode (Pre-Limit Threshold)'}
              </p>
              <p className="tabular-nums-mono mt-1 text-xl font-bold text-sky-300">
                {settings.rotationMode === 'HOURLY_ROUND_ROBIN'
                  ? formatDurationHms(metrics.roundRobinRemainingMs)
                  : `${activeNode.safeSwitchHours}h Cap`}
              </p>
            </div>
          </div>

          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
              <span>Safe Window Utilization</span>
              <span className="tabular-nums-mono text-slate-200">{thresholdPct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  thresholdPct >= 95
                    ? 'bg-rose-500'
                    : thresholdPct >= 80
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
                style={{ width: `${thresholdPct}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-100">
                Workstation Standby â€” Ready to Route Coding Session
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {metrics.readyNodeCount} healthy nodes ready Â· {metrics.cooldownNodeCount} cooling Â·{' '}
                {metrics.totalSafePoolHours}h safe daily capacity pool configured.
              </p>
              {metrics.readyNodeCount === 0 && nextRecoveryRemainingMs !== null && (
                <p className="tabular-nums-mono mt-1.5 text-xs font-medium text-sky-300">
                  Next node recovers from cooldown in {formatDurationHms(nextRecoveryRemainingMs)}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={metrics.readyNodeCount === 0}
              onClick={onLaunchRecommended}
              className="flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="h-4 w-4" />
              <span>Auto-Launch Next Ready AI</span>
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/70 px-3.5 py-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 font-medium ${
              networkHealth.online ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {networkHealth.online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span>{networkHealth.online ? 'Browser Online' : 'Browser Offline'}</span>
          </span>
          <span>Link: {networkHealth.effectiveType.toUpperCase()}</span>
          <span className="tabular-nums-mono">
            RTT: {networkHealth.rttMs !== null ? `${networkHealth.rttMs} ms` : 'N/A'}
          </span>
          <span className="tabular-nums-mono">
            Downlink: {networkHealth.downlinkMbps !== null ? `${networkHealth.downlinkMbps} Mbps` : 'N/A'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-slate-500 sm:inline">
            Browser Telemetry (Zero Fake Probes)
          </span>
          <button
            type="button"
            onClick={onRefreshNetwork}
            className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Refresh</span>
          </button>
        </div>
      </div>
    </section>
  );
}

export interface ContextHandoffDockProps {
  handoff: HandoffContext;
  activeNodeName: string | null;
  onUpdateHandoff: (patch: Partial<HandoffContext>) => void;
  onClearHandoff: () => void;
}

export function ContextHandoffDock({
  handoff,
  activeNodeName,
  onUpdateHandoff,
  onClearHandoff,
}: ContextHandoffDockProps) {
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmSecretCopy, setConfirmSecretCopy] = useState(false);
  const [copyWarning, setCopyWarning] = useState<string | null>(null);
  const previewTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const compiledPrompt = useMemo(
    () => generateHandoffPrompt(handoff, activeNodeName),
    [handoff, activeNodeName]
  );

  const secretFindings = useMemo(
    () =>
      detectPotentialSecrets(
        `${handoff.currentTask}\n${handoff.errorLog}\n${handoff.codeSnippet}`
      ),
    [handoff.currentTask, handoff.errorLog, handoff.codeSnippet]
  );

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!confirmClear) {
      return;
    }
    const timer = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  const handleCopyPrompt = async (): Promise<void> => {
    setCopyWarning(null);
    if (secretFindings.length > 0 && !confirmSecretCopy) {
      setConfirmSecretCopy(true);
      setShowPreview(true);
      setCopyWarning('API key or secret detected! Remove it first, or click again to confirm copying.');
      return;
    }
    setConfirmSecretCopy(false);
    let success = false;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(compiledPrompt);
        success = true;
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      return;
    }

    setShowPreview(true);
    setCopyWarning(
      'Clipboard API blocked by browser permissions. Compiled prompt opened below for manual Ctrl+C copy.'
    );
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        previewTextareaRef.current?.focus();
        previewTextareaRef.current?.select();
      });
    });
  };

  const handleClearAction = (): void => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    onClearHandoff();
    setConfirmClear(false);
  };

  return (
    <section className="flex flex-1 flex-col gap-3 p-4 lg:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-slate-100">
            Developer Code Dock &amp; Handoff Context Bar
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((prev) => !prev)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{showPreview ? 'Hide Prompt' : 'Preview Prompt'}</span>
          </button>

          <button
            type="button"
            onClick={handleClearAction}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              confirmClear
                ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-rose-500/40 hover:text-rose-300'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{confirmClear ? 'Confirm Clear' : 'Clear Dock'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void handleCopyPrompt();
            }}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
              secretFindings.length > 0
                ? 'border border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            }`}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>
              {copied
                ? 'Copied!'
                : secretFindings.length > 0
                  ? 'Copy Handoff (Secret Warning!)'
                  : 'Copy Handoff Prompt'}
            </span>
          </button>
        </div>
      </div>

      {secretFindings.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-500/60 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-100"
        >
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div>
            <p className="font-bold text-rose-200">
              Potential API Key / Secret Detected in Context
            </p>
            <p className="mt-0.5 text-rose-200/90">
              Matched patterns: <span className="font-mono">{secretFindings.join(', ')}</span>.
              Remove credentials before pasting into public free AI web chats.
            </p>
          </div>
        </div>
      )}

      {copyWarning && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
          {copyWarning}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="block">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <Terminal className="h-3 w-3 text-emerald-400" />
            Project Name
          </span>
          <input
            type="text"
            maxLength={120}
            value={handoff.projectName}
            onChange={(e) => onUpdateHandoff({ projectName: e.target.value })}
            placeholder="e.g., TRICK A4IF OPEN AI"
            className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500/50"
          />
        </label>

        <label className="block">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <FileCode2 className="h-3 w-3 text-cyan-400" />
            Active Files / Modules
          </span>
          <input
            type="text"
            maxLength={500}
            value={handoff.activeFiles}
            onChange={(e) => onUpdateHandoff({ activeFiles: e.target.value })}
            placeholder="e.g., src/App.tsx, src/engine/runtimeAndTimer.ts"
            className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500/50"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[11px] font-medium text-slate-400">
          Current Engineering Task &amp; Notes
        </span>
        <textarea
          rows={3}
          maxLength={2000}
          value={handoff.currentTask}
          onChange={(e) => onUpdateHandoff({ currentTask: e.target.value })}
          placeholder="Describe what you are currently building or debugging..."
          className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500/50"
        />
      </label>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <label className="block">
          <span className="text-[11px] font-medium text-slate-400">
            Compiler / Runtime Error Log (Optional)
          </span>
          <textarea
            rows={5}
            maxLength={4000}
            value={handoff.errorLog}
            onChange={(e) => onUpdateHandoff({ errorLog: e.target.value })}
            placeholder="Paste TypeScript or console stack trace..."
            className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 font-mono text-xs text-rose-200 placeholder-slate-500 outline-none focus:border-emerald-500/50"
          />
        </label>

        <label className="block">
          <span className="text-[11px] font-medium text-slate-400">
            Working Code Snippet Context (Optional)
          </span>
          <textarea
            rows={5}
            maxLength={8000}
            value={handoff.codeSnippet}
            onChange={(e) => onUpdateHandoff({ codeSnippet: e.target.value })}
            placeholder="Paste active function or component snippet to preserve across switches..."
            className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 font-mono text-xs text-emerald-200 placeholder-slate-500 outline-none focus:border-emerald-500/50"
          />
        </label>
      </div>

      {showPreview && (
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>Compiled Continue-Coding Handoff Prompt</span>
            <span className="tabular-nums-mono">{compiledPrompt.length} chars</span>
          </div>
          <textarea
            ref={previewTextareaRef}
            readOnly
            rows={7}
            value={compiledPrompt}
            className="w-full rounded-lg border border-slate-800 bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200 outline-none"
          />
        </div>
      )}
    </section>
  );
}
