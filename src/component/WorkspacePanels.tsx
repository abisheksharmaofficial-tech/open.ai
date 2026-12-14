import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  Lock,
  MailCheck,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BRAND_NAME,
  MASTER_PARTITION_ID,
  computeSafeSwitchHours,
  type AiNodeConfig,
  type GlobalRouterSettings,
  type NodeRuntimeState,
  type NodeTier,
  type RotationMode,
  type RuntimeEnvironment,
} from '../typesAndRegistry';
import {
  formatDurationHms,
  type LiveWorkspaceMetrics,
} from '../engine/runtimeAndTimer';

export interface HeaderBarProps {
  settings: GlobalRouterSettings;
  metrics: LiveWorkspaceMetrics;
  runtimeEnvironment: RuntimeEnvironment;
  isLeaderTab: boolean;
  onChangeRotationMode: (mode: RotationMode) => void;
  onToggleSound: () => void;
  onOpenLimitModal: () => void;
  onResetDay: () => void;
}

export function HeaderBar({
  settings,
  metrics,
  runtimeEnvironment,
  isLeaderTab,
  onChangeRotationMode,
  onToggleSound,
  onOpenLimitModal,
  onResetDay,
}: HeaderBarProps) {
  const progressPct =
    metrics.dailyTargetMs > 0
      ? Math.min(100, Math.round((metrics.totalDailyCodedMs / metrics.dailyTargetMs) * 100))
      : 0;

  return (
    <header className="border-b border-slate-800/90 bg-slate-950/90 px-4 py-3 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-wider text-slate-100 sm:text-base">
                  {BRAND_NAME}
                </h1>
                <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-cyan-300">
                  {runtimeEnvironment}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Direct URL Router · Partition:{' '}
                <span className="tabular-nums-mono text-slate-300">{MASTER_PARTITION_ID}</span>
              </p>
            </div>
          </div>

          <div
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              isLeaderTab
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
            }`}
            title="BroadcastChannel Multi-Tab Timer Lock"
          >
            <Lock className="h-3 w-3" />
            <span>{isLeaderTab ? 'Leader Tab Active' : 'Standby Sync Tab'}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900/90 p-0.5">
            <button
              type="button"
              onClick={() => onChangeRotationMode('PRE_LIMIT_BUFFER')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                settings.rotationMode === 'PRE_LIMIT_BUFFER'
                  ? 'bg-emerald-500/20 text-emerald-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              2h Safety Buffer
            </button>
            <button
              type="button"
              onClick={() => onChangeRotationMode('HOURLY_ROUND_ROBIN')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                settings.rotationMode === 'HOURLY_ROUND_ROBIN'
                  ? 'bg-sky-500/20 text-sky-300 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {settings.roundRobinIntervalMinutes}m Round-Robin
            </button>
          </div>

          <div className="min-w-[205px] rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 text-slate-400">
                <Activity className="h-3 w-3 text-emerald-400" />
                Daily Coding
              </span>
              <span className="tabular-nums-mono font-semibold text-slate-200">
                {formatDurationHms(metrics.totalDailyCodedMs)} / {settings.dailyTargetHours}h
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="tabular-nums-mono text-[10px] text-emerald-300">
                {metrics.readyNodeCount} Ready
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleSound}
              title={settings.soundAlertEnabled ? 'Mute 10s Switch Alert' : 'Unmute 10s Switch Alert'}
              className="rounded-lg border border-slate-800 bg-slate-900/90 p-2 text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
            >
              {settings.soundAlertEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-500" />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenLimitModal}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Limits &amp; Tuning</span>
            </button>
            <button
              type="button"
              onClick={onResetDay}
              title="Reset Daily Timers & Cooldowns"
              className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:border-rose-500/40 hover:text-rose-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset Day</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

export interface NodeSidebarProps {
  nodes: readonly AiNodeConfig[];
  runtimeMap: Record<string, NodeRuntimeState>;
  activeNodeId: string | null;
  nowMs: number;
  onSelectAndLaunchNode: (nodeId: string) => void;
  onPauseSession: () => void;
  onToggleGmailVerified: (nodeId: string) => void;
  onReleaseCooldown: (nodeId: string) => void;
}

type TierFilter = 'ALL' | NodeTier;

const TIER_FILTERS: readonly { id: TierFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'TIER_1_CODING_CORE', label: 'T1 Core' },
  { id: 'TIER_2_MULTI_MODEL', label: 'T2 Multi' },
  { id: 'TIER_3_RESEARCH_FALLBACK', label: 'T3 Pool' },
];

function getTierBadgeLabel(tier: NodeTier): string {
  switch (tier) {
    case 'TIER_1_CODING_CORE':
      return 'T1';
    case 'TIER_2_MULTI_MODEL':
      return 'T2';
    case 'TIER_3_RESEARCH_FALLBACK':
      return 'T3';
  }
}

function getStatusClasses(status: NodeRuntimeState['status']): string {
  switch (status) {
    case 'ACTIVE_CODING':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'GRACEFUL_HANDOVER':
      return 'border-amber-500/50 bg-amber-500/15 text-amber-300';
    case 'COOLDOWN':
      return 'border-sky-500/40 bg-sky-500/10 text-sky-300';
    case 'EARLY_LIMITED':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
    case 'READY':
      return 'border-slate-700 bg-slate-800/80 text-slate-300';
  }
}

export function NodeSidebar({
  nodes,
  runtimeMap,
  activeNodeId,
  nowMs,
  onSelectAndLaunchNode,
  onPauseSession,
  onToggleGmailVerified,
  onReleaseCooldown,
}: NodeSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<TierFilter>('ALL');

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nodes.filter((node) => {
      if (tierFilter !== 'ALL' && node.tier !== tierFilter) {
        return false;
      }
      if (q.length === 0) {
        return true;
      }
      return (
        node.name.toLowerCase().includes(q) ||
        node.hostname.toLowerCase().includes(q) ||
        node.category.toLowerCase().includes(q)
      );
    });
  }, [nodes, searchQuery, tierFilter]);

  return (
    <aside className="flex h-full flex-col border-r border-slate-800/90 bg-slate-950/75">
      <div className="border-b border-slate-800/80 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search AI nodes or domains..."
            className="w-full rounded-lg border border-slate-800 bg-slate-900/90 py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500/50"
          />
        </div>

        <div className="mt-2.5 grid grid-cols-4 gap-1">
          {TIER_FILTERS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTierFilter(tab.id)}
              className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                tierFilter === tab.id
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-slate-900/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {filteredNodes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            No matching verified AI nodes found.
          </div>
        ) : (
          filteredNodes.map((node) => {
            const rt = runtimeMap[node.id];
            if (!rt) {
              return null;
            }
            const isActive = activeNodeId === node.id && rt.status === 'ACTIVE_CODING';
            const liveDelta =
              isActive && rt.activeSegmentStartMs !== null
                ? Math.max(0, nowMs - rt.activeSegmentStartMs)
                : 0;
            const sessionElapsedMs = rt.sessionElapsedMs + liveDelta;
            const safeThresholdMs = node.safeSwitchHours * 3_600_000;
            const pctUsed =
              safeThresholdMs > 0
                ? Math.min(100, Math.round((sessionElapsedMs / safeThresholdMs) * 100))
                : 0;

            const isHandover = rt.status === 'GRACEFUL_HANDOVER';
            const isCooling =
              rt.status === 'COOLDOWN' ||
              rt.status === 'EARLY_LIMITED' ||
              isHandover;
            const cooldownRemainingMs =
              isCooling && rt.cooldownUntilMs !== null
                ? Math.max(0, rt.cooldownUntilMs - nowMs)
                : 0;
            const isLockedInCooldown =
              (rt.status === 'COOLDOWN' || rt.status === 'EARLY_LIMITED') &&
              cooldownRemainingMs > 0;

            const barColorClass = isHandover
              ? 'bg-amber-400'
              : isCooling
                ? 'bg-sky-400'
                : pctUsed >= 85
                  ? 'bg-amber-400'
                  : 'bg-emerald-400';

            return (
              <div
                key={node.id}
                className={`rounded-xl border p-2.5 transition-all ${
                  isActive
                    ? 'border-emerald-500/60 bg-emerald-950/20 shadow-sm'
                    : isHandover
                      ? 'border-amber-500/50 bg-amber-950/15'
                      : 'border-slate-800/90 bg-slate-900/60 hover:border-slate-700'
                } ${!node.enabled ? 'opacity-55' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                        {getTierBadgeLabel(node.tier)}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-100">
                        {node.name}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">
                      {node.hostname}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold tracking-wide ${getStatusClasses(rt.status)}`}
                  >
                    {rt.status}
                  </span>
                </div>

                <div className="mt-2">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {isCooling ? 'Rest Left' : 'Session'}
                    </span>
                    <span className="tabular-nums-mono text-slate-200">
                      {isCooling
                        ? formatDurationHms(cooldownRemainingMs)
                        : `${formatDurationHms(sessionElapsedMs)} / ${node.safeSwitchHours}h`}
                    </span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${barColorClass}`}
                      style={{ width: `${isCooling ? 100 : pctUsed}%` }}
                    />
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleGmailVerified(node.id)}
                    title="Confirm Master Gmail Profile Signed-In"
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors ${
                      rt.masterGmailVerified
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <MailCheck className="h-3 w-3" />
                    <span>{rt.masterGmailVerified ? '1-Mail OK' : 'Verify Mail'}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    {isCooling && (
                      <button
                        type="button"
                        onClick={() => onReleaseCooldown(node.id)}
                        title="Release Cooldown & Mark Ready"
                        className="flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-medium text-sky-300 hover:bg-sky-500/20"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Ready</span>
                      </button>
                    )}

                    {isActive ? (
                      <button
                        type="button"
                        onClick={onPauseSession}
                        className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                      >
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!node.enabled || isLockedInCooldown}
                        onClick={() => onSelectAndLaunchNode(node.id)}
                        title={
                          isLockedInCooldown
                            ? 'Node is resting in cooldown. Click Ready to override.'
                            : 'Activate and Launch AI Workspace'
                        }
                        className="flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Play className="h-3 w-3" />
                        <span>{isLockedInCooldown ? 'Cooling' : 'Launch'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}

export interface LimitManagerModalProps {
  isOpen: boolean;
  nodes: readonly AiNodeConfig[];
  settings: GlobalRouterSettings;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<GlobalRouterSettings>) => void;
  onUpdateNodeConfig: (
    nodeId: string,
    patch: Partial<Pick<AiNodeConfig, 'enabled' | 'estimatedMaxHours' | 'safeSwitchHours' | 'cooldownHours'>>
  ) => void;
}

export function LimitManagerModal({
  isOpen,
  nodes,
  settings,
  onClose,
  onUpdateSettings,
  onUpdateNodeConfig,
}: LimitManagerModalProps) {
  const [filterText, setFilterText] = useState('');

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filteredNodes = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (q.length === 0) {
      return nodes;
    }
    return nodes.filter(
      (n) => n.name.toLowerCase().includes(q) || n.hostname.toLowerCase().includes(q)
    );
  }, [nodes, filterText]);

  const poolSummary = useMemo(() => {
    let enabledCount = 0;
    let totalSafeHours = 0;
    for (const node of nodes) {
      if (node.enabled) {
        enabledCount += 1;
        totalSafeHours += node.safeSwitchHours;
      }
    }
    return {
      enabledCount,
      totalSafeHours: Number(totalSafeHours.toFixed(1)),
    };
  }, [nodes]);

  if (!isOpen) {
    return null;
  }

  const handleNumericSetting = (
    rawValue: string,
    min: number,
    max: number,
    key: 'roundRobinIntervalMinutes' | 'preSwitchAlertSeconds' | 'dailyTargetHours'
  ): void => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const clamped = Math.min(max, Math.max(min, Math.round(parsed)));
    onUpdateSettings({ [key]: clamped });
  };

  const handleNodeNumeric = (
    node: AiNodeConfig,
    field: 'estimatedMaxHours' | 'safeSwitchHours' | 'cooldownHours',
    rawValue: string
  ): void => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) {
      return;
    }
    if (field === 'estimatedMaxHours') {
      const nextMax = Math.min(24, Math.max(0.5, Number(parsed.toFixed(2))));
      const adjustedSafe =
        node.safeSwitchHours >= nextMax
          ? computeSafeSwitchHours(nextMax, 2)
          : node.safeSwitchHours;
      onUpdateNodeConfig(node.id, {
        estimatedMaxHours: nextMax,
        safeSwitchHours: adjustedSafe,
      });
      return;
    }
    if (field === 'safeSwitchHours') {
      const upper = Math.max(0.25, Number((node.estimatedMaxHours - 0.25).toFixed(2)));
      const nextSafe = Math.min(upper, Math.max(0.25, Number(parsed.toFixed(2))));
      onUpdateNodeConfig(node.id, { safeSwitchHours: nextSafe });
      return;
    }
    const nextCooldown = Math.min(24, Math.max(0.25, Number(parsed.toFixed(2))));
    onUpdateNodeConfig(node.id, { cooldownHours: nextCooldown });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Limit & Timer Control Panel"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Settings2 className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-100 sm:text-base">
                Custom Limit &amp; Timer Control Panel
              </h2>
              <p className="text-xs text-slate-400">
                Tune safety buffers, cooldowns, and round-robin schedules across locked verified nodes.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:border-slate-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold tracking-wide text-emerald-300 uppercase">
              <Flame className="h-3.5 w-3.5" />
              <span>Global Workstation &amp; Rotation Settings</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block">
                <span className="text-[11px] text-slate-400">Master Gmail Profile Label</span>
                <input
                  type="text"
                  maxLength={80}
                  value={settings.masterGmailLabel}
                  onChange={(e) => onUpdateSettings({ masterGmailLabel: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-slate-400">Daily Coding Target (Hours)</span>
                <input
                  type="number"
                  min={4}
                  max={24}
                  step={1}
                  value={settings.dailyTargetHours}
                  onChange={(e) => handleNumericSetting(e.target.value, 4, 24, 'dailyTargetHours')}
                  className="tabular-nums-mono mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-slate-400">Round-Robin Interval (Min)</span>
                <input
                  type="number"
                  min={5}
                  max={180}
                  step={5}
                  value={settings.roundRobinIntervalMinutes}
                  onChange={(e) =>
                    handleNumericSetting(e.target.value, 5, 180, 'roundRobinIntervalMinutes')
                  }
                  className="tabular-nums-mono mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-slate-400">Pre-Switch Alert (Sec)</span>
                <input
                  type="number"
                  min={5}
                  max={60}
                  step={1}
                  value={settings.preSwitchAlertSeconds}
                  onChange={(e) =>
                    handleNumericSetting(e.target.value, 5, 60, 'preSwitchAlertSeconds')
                  }
                  className="tabular-nums-mono mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={settings.soundAlertEnabled}
                  onChange={(e) => onUpdateSettings({ soundAlertEnabled: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-slate-600 accent-emerald-500"
                />
                <span>Play chime on pre-switch countdown</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={settings.autoCopyHandoffOnSwitch}
                  onChange={(e) =>
                    onUpdateSettings({ autoCopyHandoffOnSwitch: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded border-slate-600 accent-emerald-500"
                />
                <span>Auto-prepare Handoff Prompt on Graceful Handover</span>
              </label>
            </div>
          </section>

          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>
                  Verified AI Node Thresholds ({poolSummary.enabledCount}/{nodes.length} Active ·{' '}
                  {poolSummary.totalSafeHours}h Safe Capacity)
                </span>
              </div>
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter nodes..."
                className="w-56 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500/50"
              />
            </div>

            {poolSummary.enabledCount < 3 && (
              <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Low active node count ({poolSummary.enabledCount}). Enable at least 4–6 coding nodes to sustain 14–16h daily rotation.
                </span>
              </div>
            )}

            <div className="space-y-2">
              {filteredNodes.map((node) => (
                <div
                  key={node.id}
                  className="grid grid-cols-1 items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3 md:grid-cols-12"
                >
                  <div className="flex items-center gap-2.5 md:col-span-4">
                    <input
                      type="checkbox"
                      checked={node.enabled}
                      onChange={(e) =>
                        onUpdateNodeConfig(node.id, { enabled: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-600 accent-emerald-500"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-100">
                        {node.name}
                      </p>
                      <p className="truncate text-[10px] text-slate-400">{node.hostname}</p>
                    </div>
                  </div>

                  <label className="md:col-span-2">
                    <span className="block text-[10px] text-slate-400">Est. Max (h)</span>
                    <input
                      type="number"
                      min={0.5}
                      max={24}
                      step={0.5}
                      value={node.estimatedMaxHours}
                      onChange={(e) =>
                        handleNodeNumeric(node, 'estimatedMaxHours', e.target.value)
                      }
                      className="tabular-nums-mono mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100 outline-none focus:border-emerald-500/50"
                    />
                  </label>

                  <label className="md:col-span-2">
                    <span className="block text-[10px] text-slate-400">Safe Switch (h)</span>
                    <input
                      type="number"
                      min={0.25}
                      max={Math.max(0.25, node.estimatedMaxHours - 0.25)}
                      step={0.25}
                      value={node.safeSwitchHours}
                      onChange={(e) =>
                        handleNodeNumeric(node, 'safeSwitchHours', e.target.value)
                      }
                      className="tabular-nums-mono mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-emerald-300 outline-none focus:border-emerald-500/50"
                    />
                  </label>

                  <label className="md:col-span-2">
                    <span className="block text-[10px] text-slate-400">Cooldown (h)</span>
                    <input
                      type="number"
                      min={0.25}
                      max={24}
                      step={0.25}
                      value={node.cooldownHours}
                      onChange={(e) =>
                        handleNodeNumeric(node, 'cooldownHours', e.target.value)
                      }
                      className="tabular-nums-mono mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-sky-300 outline-none focus:border-emerald-500/50"
                    />
                  </label>

                  <div className="flex justify-end md:col-span-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateNodeConfig(node.id, {
                          safeSwitchHours: computeSafeSwitchHours(node.estimatedMaxHours, 2),
                        })
                      }
                      className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
                    >
                      Apply 2h Buffer
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950 px-5 py-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>Custom URL injection disabled · Strict Official Catalog Locked</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
          >
            Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
}