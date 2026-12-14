import {
  BRAND_NAME,
  DEFAULT_HANDOFF_CONTEXT,
  DEFAULT_ROUTER_SETTINGS,
  INITIAL_AI_NODES,
  MASTER_PARTITION_ID,
  STORAGE_SCHEMA_VERSION,
  computeSafeSwitchHours,
  validateAndSanitizeAiUrl,
  type AiNodeConfig,
  type GlobalRouterSettings,
  type HandoffContext,
  type NetworkHealthSnapshot,
  type NodeRuntimeState,
  type NodeTier,
  type RotationMode,
  type RuntimeEnvironment,
} from '../typesAndRegistry';

export const STORAGE_KEY = 'trick_a4if_open_ai_state_v1';
const LEADER_CHANNEL_NAME = 'trick_a4if_leader_v1';
const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;
const MAX_ACTIVE_TICK_GAP_MS = 300_000;

interface ElectronDesktopBridge {
  isElectron?: boolean;
  openNodeInPartition?: (url: string, partitionId: string, nodeId: string) => Promise<boolean> | boolean;
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
}

interface NetworkInformationLike {
  effectiveType?: string;
  rtt?: number;
  downlink?: number;
}

export interface HandoverPendingInfo {
  fromNodeId: string;
  toNodeId: string | null;
  reason: 'PRE_LIMIT' | 'ROUND_ROBIN' | 'EARLY_LIMIT';
  triggeredAtMs: number;
}

export interface PersistedWorkspaceState {
  schemaVersion: number;
  dayKey: string;
  nodes: AiNodeConfig[];
  runtimeMap: Record<string, NodeRuntimeState>;
  settings: GlobalRouterSettings;
  handoff: HandoffContext;
  activeNodeId: string | null;
  handoverPending: HandoverPendingInfo | null;
  roundRobinSegmentStartMs: number | null;
  roundRobinAccumulatedMs: number;
}

export interface LiveWorkspaceMetrics {
  activeElapsedSessionMs: number;
  activeRemainingThresholdMs: number;
  activeThresholdMs: number;
  roundRobinRemainingMs: number;
  totalDailyCodedMs: number;
  dailyTargetMs: number;
  preSwitchCountdownSec: number | null;
  readyNodeCount: number;
  cooldownNodeCount: number;
  totalSafePoolHours: number;
}

export interface LaunchWorkspaceResult {
  launched: boolean;
  environment: RuntimeEnvironment;
  targetName: string;
  normalizedUrl: string;
  error?: string;
}

export function getLocalDayKey(nowMs: number = Date.now()): string {
  const date = new Date(nowMs);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function computeBoundedDeltaMs(startMs: number | null, nowMs: number): number {
  if (startMs === null || !Number.isFinite(startMs)) {
    return 0;
  }
  const rawDelta = Math.max(0, nowMs - startMs);
  return Math.min(rawDelta, MAX_ACTIVE_TICK_GAP_MS);
}

function createInitialNodeRuntime(nodeId: string): NodeRuntimeState {
  return {
    nodeId,
    status: 'READY',
    sessionElapsedMs: 0,
    dailyUsedMs: 0,
    activeSegmentStartMs: null,
    cooldownUntilMs: null,
    totalSessionsToday: 0,
    masterGmailVerified: false,
    lastActivatedAtMs: null,
    earlyLimitCount: 0,
  };
}

export function createFreshWorkspaceState(nowMs: number = Date.now()): PersistedWorkspaceState {
  const runtimeMap: Record<string, NodeRuntimeState> = {};
  const nodes: AiNodeConfig[] = INITIAL_AI_NODES.map((node) => {
    runtimeMap[node.id] = createInitialNodeRuntime(node.id);
    return { ...node };
  });

  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    dayKey: getLocalDayKey(nowMs),
    nodes,
    runtimeMap,
    settings: { ...DEFAULT_ROUTER_SETTINGS },
    handoff: { ...DEFAULT_HANDOFF_CONTEXT, updatedAtMs: nowMs },
    activeNodeId: null,
    handoverPending: null,
    roundRobinSegmentStartMs: null,
    roundRobinAccumulatedMs: 0,
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Number(value.toFixed(2))));
}

function sanitizeString(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  return value.slice(0, maxLen);
}

export function loadWorkspaceState(nowMs: number = Date.now()): PersistedWorkspaceState {
  const fresh = createFreshWorkspaceState(nowMs);
  if (typeof window === 'undefined') {
    return fresh;
  }

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return fresh;
  }

  if (!raw) {
    return fresh;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fresh;
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return fresh;
  }

  const record = parsed as Partial<PersistedWorkspaceState>;
  if (record.schemaVersion !== STORAGE_SCHEMA_VERSION) {
    return fresh;
  }

  const storedNodesById = new Map<string, Partial<AiNodeConfig>>();
  if (Array.isArray(record.nodes)) {
    for (const item of record.nodes) {
      if (typeof item === 'object' && item !== null && typeof item.id === 'string') {
        storedNodesById.set(item.id, item);
      }
    }
  }

  const sanitizedNodes: AiNodeConfig[] = INITIAL_AI_NODES.map((lockedNode) => {
    const saved = storedNodesById.get(lockedNode.id);
    if (!saved) {
      return { ...lockedNode };
    }
    const maxHours = clampNumber(saved.estimatedMaxHours, 0.5, 24, lockedNode.estimatedMaxHours);
    const defaultBuffer = Math.max(0.25, maxHours - lockedNode.safeSwitchHours);
    const rawSafe = clampNumber(
      saved.safeSwitchHours,
      0.25,
      Math.max(0.25, maxHours - 0.25),
      computeSafeSwitchHours(maxHours, defaultBuffer)
    );
    const safeHours = rawSafe < maxHours ? rawSafe : computeSafeSwitchHours(maxHours, 2);
    const cooldownHours = clampNumber(saved.cooldownHours, 0.25, 24, lockedNode.cooldownHours);
    const enabled = typeof saved.enabled === 'boolean' ? saved.enabled : lockedNode.enabled;

    return {
      ...lockedNode,
      estimatedMaxHours: maxHours,
      safeSwitchHours: safeHours,
      cooldownHours,
      enabled,
    };
  });

  const currentDayKey = getLocalDayKey(nowMs);
  const isSameDay = record.dayKey === currentDayKey;

  const storedRuntime =
    typeof record.runtimeMap === 'object' && record.runtimeMap !== null
      ? (record.runtimeMap as Record<string, Partial<NodeRuntimeState>>)
      : {};

  const sanitizedRuntimeMap: Record<string, NodeRuntimeState> = {};
  for (const node of sanitizedNodes) {
    const prev = storedRuntime[node.id];
    const base = createInitialNodeRuntime(node.id);
    if (!prev) {
      sanitizedRuntimeMap[node.id] = base;
      continue;
    }

    const masterGmailVerified = typeof prev.masterGmailVerified === 'boolean' ? prev.masterGmailVerified : false;
    const rawCooldownUntil =
      typeof prev.cooldownUntilMs === 'number' && Number.isFinite(prev.cooldownUntilMs)
        ? prev.cooldownUntilMs
        : null;
    const activeCooldownUntil = rawCooldownUntil !== null && rawCooldownUntil > nowMs ? rawCooldownUntil : null;

    if (!isSameDay) {
      sanitizedRuntimeMap[node.id] = {
        ...base,
        masterGmailVerified,
        status: activeCooldownUntil !== null ? 'COOLDOWN' : 'READY',
        cooldownUntilMs: activeCooldownUntil,
      };
      continue;
    }

    const validStatuses = new Set(['READY', 'ACTIVE_CODING', 'GRACEFUL_HANDOVER', 'COOLDOWN', 'EARLY_LIMITED']);
    const prevStatus =
      typeof prev.status === 'string' && validStatuses.has(prev.status)
        ? (prev.status as NodeRuntimeState['status'])
        : 'READY';

    let resolvedStatus = prevStatus;
    if ((prevStatus === 'COOLDOWN' || prevStatus === 'EARLY_LIMITED') && activeCooldownUntil === null) {
      resolvedStatus = 'READY';
    }

    sanitizedRuntimeMap[node.id] = {
      nodeId: node.id,
      status: resolvedStatus,
      sessionElapsedMs: clampNumber(prev.sessionElapsedMs, 0, MS_PER_HOUR * 24, 0),
      dailyUsedMs: clampNumber(prev.dailyUsedMs, 0, MS_PER_HOUR * 24, 0),
      activeSegmentStartMs:
        resolvedStatus === 'ACTIVE_CODING' &&
        typeof prev.activeSegmentStartMs === 'number' &&
        Number.isFinite(prev.activeSegmentStartMs)
          ? prev.activeSegmentStartMs
          : null,
      cooldownUntilMs: activeCooldownUntil,
      totalSessionsToday: clampNumber(prev.totalSessionsToday, 0, 500, 0),
      masterGmailVerified,
      lastActivatedAtMs:
        typeof prev.lastActivatedAtMs === 'number' && Number.isFinite(prev.lastActivatedAtMs)
          ? prev.lastActivatedAtMs
          : null,
      earlyLimitCount: clampNumber(prev.earlyLimitCount, 0, 100, 0),
    };
  }

  const savedSettings =
    typeof record.settings === 'object' && record.settings !== null
      ? (record.settings as Partial<GlobalRouterSettings>)
      : {};
  const rotationMode: RotationMode =
    savedSettings.rotationMode === 'HOURLY_ROUND_ROBIN' ? 'HOURLY_ROUND_ROBIN' : 'PRE_LIMIT_BUFFER';

  const settings: GlobalRouterSettings = {
    rotationMode,
    roundRobinIntervalMinutes: clampNumber(
      savedSettings.roundRobinIntervalMinutes,
      5,
      180,
      DEFAULT_ROUTER_SETTINGS.roundRobinIntervalMinutes
    ),
    preSwitchAlertSeconds: clampNumber(
      savedSettings.preSwitchAlertSeconds,
      5,
      60,
      DEFAULT_ROUTER_SETTINGS.preSwitchAlertSeconds
    ),
    dailyTargetHours: clampNumber(
      savedSettings.dailyTargetHours,
      4,
      24,
      DEFAULT_ROUTER_SETTINGS.dailyTargetHours
    ),
    soundAlertEnabled:
      typeof savedSettings.soundAlertEnabled === 'boolean'
        ? savedSettings.soundAlertEnabled
        : DEFAULT_ROUTER_SETTINGS.soundAlertEnabled,
    autoCopyHandoffOnSwitch:
      typeof savedSettings.autoCopyHandoffOnSwitch === 'boolean'
        ? savedSettings.autoCopyHandoffOnSwitch
        : DEFAULT_ROUTER_SETTINGS.autoCopyHandoffOnSwitch,
    masterGmailLabel: sanitizeString(
      savedSettings.masterGmailLabel,
      80,
      DEFAULT_ROUTER_SETTINGS.masterGmailLabel
    ),
  };

  const savedHandoff =
    typeof record.handoff === 'object' && record.handoff !== null
      ? (record.handoff as Partial<HandoffContext>)
      : {};
  const handoff: HandoffContext = {
    projectName: sanitizeString(savedHandoff.projectName, 120, DEFAULT_HANDOFF_CONTEXT.projectName),
    activeFiles: sanitizeString(savedHandoff.activeFiles, 500, DEFAULT_HANDOFF_CONTEXT.activeFiles),
    currentTask: sanitizeString(savedHandoff.currentTask, 2000, DEFAULT_HANDOFF_CONTEXT.currentTask),
    errorLog: sanitizeString(savedHandoff.errorLog, 4000, DEFAULT_HANDOFF_CONTEXT.errorLog),
    codeSnippet: sanitizeString(savedHandoff.codeSnippet, 8000, DEFAULT_HANDOFF_CONTEXT.codeSnippet),
    updatedAtMs:
      typeof savedHandoff.updatedAtMs === 'number' && Number.isFinite(savedHandoff.updatedAtMs)
        ? savedHandoff.updatedAtMs
        : nowMs,
  };

  const candidateActiveId =
    isSameDay && typeof record.activeNodeId === 'string' && sanitizedRuntimeMap[record.activeNodeId]?.status === 'ACTIVE_CODING'
      ? record.activeNodeId
      : null;

  let handoverPending: HandoverPendingInfo | null = null;
  if (
    isSameDay &&
    record.handoverPending &&
    typeof record.handoverPending === 'object' &&
    typeof record.handoverPending.fromNodeId === 'string' &&
    sanitizedRuntimeMap[record.handoverPending.fromNodeId]
  ) {
    const reason = record.handoverPending.reason;
    const validReason =
      reason === 'PRE_LIMIT' || reason === 'ROUND_ROBIN' || reason === 'EARLY_LIMIT'
        ? reason
        : 'PRE_LIMIT';
    const toId =
      typeof record.handoverPending.toNodeId === 'string' && sanitizedRuntimeMap[record.handoverPending.toNodeId]
        ? record.handoverPending.toNodeId
        : null;
    handoverPending = {
      fromNodeId: record.handoverPending.fromNodeId,
      toNodeId: toId,
      reason: validReason,
      triggeredAtMs:
        typeof record.handoverPending.triggeredAtMs === 'number'
          ? record.handoverPending.triggeredAtMs
          : nowMs,
    };
  }

  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    dayKey: currentDayKey,
    nodes: sanitizedNodes,
    runtimeMap: sanitizedRuntimeMap,
    settings,
    handoff,
    activeNodeId: candidateActiveId,
    handoverPending,
    roundRobinSegmentStartMs:
      isSameDay &&
      candidateActiveId !== null &&
      typeof record.roundRobinSegmentStartMs === 'number' &&
      Number.isFinite(record.roundRobinSegmentStartMs)
        ? record.roundRobinSegmentStartMs
        : null,
    roundRobinAccumulatedMs:
      isSameDay && candidateActiveId !== null
        ? clampNumber(record.roundRobinAccumulatedMs, 0, MS_PER_HOUR * 24, 0)
        : 0,
  };
}

export function saveWorkspaceState(state: PersistedWorkspaceState): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota or private mode failure handled silently.
  }
}

const TIER_PRIORITY: Record<NodeTier, number> = {
  TIER_1_CODING_CORE: 0,
  TIER_2_MULTI_MODEL: 1,
  TIER_3_RESEARCH_FALLBACK: 2,
};

export function pickNextReadyNodeId(
  state: PersistedWorkspaceState,
  excludeNodeId: string | null = null
): string | null {
  const candidates = state.nodes.filter((node) => {
    if (!node.enabled || node.id === excludeNodeId) {
      return false;
    }
    const rt = state.runtimeMap[node.id];
    if (!rt || rt.status !== 'READY') {
      return false;
    }
    const thresholdMs = node.safeSwitchHours * MS_PER_HOUR;
    return rt.sessionElapsedMs < thresholdMs;
  });

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => {
    const tierDiff = TIER_PRIORITY[a.tier] - TIER_PRIORITY[b.tier];
    if (tierDiff !== 0) {
      return tierDiff;
    }
    const rtA = state.runtimeMap[a.id];
    const rtB = state.runtimeMap[b.id];
    const usedA = rtA ? rtA.dailyUsedMs : 0;
    const usedB = rtB ? rtB.dailyUsedMs : 0;
    return usedA - usedB;
  });

  const best = candidates[0];
  return best ? best.id : null;
}

export function evaluateWorkspaceTick(
  state: PersistedWorkspaceState,
  nowMs: number = Date.now()
): { nextState: PersistedWorkspaceState; triggeredHandover: boolean } {
  const currentDay = getLocalDayKey(nowMs);
  if (state.dayKey !== currentDay) {
    const nextRuntimeMap: Record<string, NodeRuntimeState> = {};
    for (const node of state.nodes) {
      const prevRt = state.runtimeMap[node.id];
      const activeCooldown =
        prevRt && prevRt.cooldownUntilMs !== null && prevRt.cooldownUntilMs > nowMs
          ? prevRt.cooldownUntilMs
          : null;
      nextRuntimeMap[node.id] = {
        ...createInitialNodeRuntime(node.id),
        masterGmailVerified: prevRt ? prevRt.masterGmailVerified : false,
        status: activeCooldown !== null ? 'COOLDOWN' : 'READY',
        cooldownUntilMs: activeCooldown,
      };
    }
    return {
      nextState: {
        ...state,
        dayKey: currentDay,
        runtimeMap: nextRuntimeMap,
        activeNodeId: null,
        handoverPending: null,
        roundRobinSegmentStartMs: null,
        roundRobinAccumulatedMs: 0,
      },
      triggeredHandover: false,
    };
  }

  let changed = false;
  let updatedRuntimeMap = state.runtimeMap;

  for (const node of state.nodes) {
    const rt = updatedRuntimeMap[node.id];
    if (!rt) {
      continue;
    }
    if (
      (rt.status === 'COOLDOWN' || rt.status === 'EARLY_LIMITED') &&
      rt.cooldownUntilMs !== null &&
      nowMs >= rt.cooldownUntilMs
    ) {
      if (!changed) {
        updatedRuntimeMap = { ...updatedRuntimeMap };
        changed = true;
      }
      updatedRuntimeMap[node.id] = {
        ...rt,
        status: 'READY',
        sessionElapsedMs: 0,
        activeSegmentStartMs: null,
        cooldownUntilMs: null,
      };
    }
  }

  const activeId = state.activeNodeId;
  if (!activeId) {
    if (!changed) {
      return { nextState: state, triggeredHandover: false };
    }
    return {
      nextState: { ...state, runtimeMap: updatedRuntimeMap },
      triggeredHandover: false,
    };
  }

  const activeConfig = state.nodes.find((n) => n.id === activeId);
  const activeRuntime = updatedRuntimeMap[activeId];
  if (!activeConfig || !activeRuntime || activeRuntime.status !== 'ACTIVE_CODING' || activeRuntime.activeSegmentStartMs === null) {
    return {
      nextState: changed ? { ...state, runtimeMap: updatedRuntimeMap } : state,
      triggeredHandover: false,
    };
  }

  const rawGap = Math.max(0, nowMs - activeRuntime.activeSegmentStartMs);
  const wasSystemAsleep = rawGap > MAX_ACTIVE_TICK_GAP_MS;
  const segmentDeltaMs = computeBoundedDeltaMs(activeRuntime.activeSegmentStartMs, nowMs);
  const totalSessionMs = activeRuntime.sessionElapsedMs + segmentDeltaMs;
  const safeThresholdMs = activeConfig.safeSwitchHours * MS_PER_HOUR;
  const preLimitExceeded = totalSessionMs >= safeThresholdMs;

  const rrStart = state.roundRobinSegmentStartMs ?? activeRuntime.activeSegmentStartMs;
  const rrElapsedMs = state.roundRobinAccumulatedMs + computeBoundedDeltaMs(rrStart, nowMs);
  const rrLimitMs = state.settings.roundRobinIntervalMinutes * MS_PER_MINUTE;
  const roundRobinExceeded =
    state.settings.rotationMode === 'HOURLY_ROUND_ROBIN' && rrElapsedMs >= rrLimitMs;

  if (!preLimitExceeded && !roundRobinExceeded) {
    if (wasSystemAsleep) {
      if (!changed) {
        updatedRuntimeMap = { ...updatedRuntimeMap };
      }
      updatedRuntimeMap[activeId] = {
        ...activeRuntime,
        sessionElapsedMs: totalSessionMs,
        dailyUsedMs: activeRuntime.dailyUsedMs + segmentDeltaMs,
        activeSegmentStartMs: nowMs,
      };
      return {
        nextState: {
          ...state,
          runtimeMap: updatedRuntimeMap,
          roundRobinSegmentStartMs: nowMs,
          roundRobinAccumulatedMs: rrElapsedMs,
        },
        triggeredHandover: false,
      };
    }
    if (!changed) {
      return { nextState: state, triggeredHandover: false };
    }
    return {
      nextState: { ...state, runtimeMap: updatedRuntimeMap },
      triggeredHandover: false,
    };
  }

  if (!changed) {
    updatedRuntimeMap = { ...updatedRuntimeMap };
  }

  const requiresCooldown = preLimitExceeded;
  const cooldownMs = activeConfig.cooldownHours * MS_PER_HOUR;

  updatedRuntimeMap[activeId] = {
    ...activeRuntime,
    status: requiresCooldown ? 'GRACEFUL_HANDOVER' : 'READY',
    sessionElapsedMs: requiresCooldown ? totalSessionMs : totalSessionMs,
    dailyUsedMs: activeRuntime.dailyUsedMs + segmentDeltaMs,
    activeSegmentStartMs: null,
    cooldownUntilMs: requiresCooldown ? nowMs + cooldownMs : null,
  };

  const baseForPick: PersistedWorkspaceState = {
    ...state,
    runtimeMap: updatedRuntimeMap,
  };
  const nextNodeId = pickNextReadyNodeId(baseForPick, activeId);

  return {
    nextState: {
      ...baseForPick,
      activeNodeId: null,
      roundRobinSegmentStartMs: null,
      roundRobinAccumulatedMs: 0,
      handoverPending: {
        fromNodeId: activeId,
        toNodeId: nextNodeId,
        reason: preLimitExceeded ? 'PRE_LIMIT' : 'ROUND_ROBIN',
        triggeredAtMs: nowMs,
      },
    },
    triggeredHandover: true,
  };
}

export function activateNodeSession(
  state: PersistedWorkspaceState,
  nodeId: string,
  nowMs: number = Date.now()
): PersistedWorkspaceState {
  const targetConfig = state.nodes.find((n) => n.id === nodeId);
  const targetRuntime = state.runtimeMap[nodeId];
  if (!targetConfig || !targetRuntime || !targetConfig.enabled) {
    return state;
  }

  if (
    (targetRuntime.status === 'COOLDOWN' || targetRuntime.status === 'EARLY_LIMITED') &&
    targetRuntime.cooldownUntilMs !== null &&
    nowMs < targetRuntime.cooldownUntilMs
  ) {
    return state;
  }

  const nextRuntimeMap: Record<string, NodeRuntimeState> = { ...state.runtimeMap };

  for (const node of state.nodes) {
    const rt = nextRuntimeMap[node.id];
    if (!rt || node.id === nodeId) {
      continue;
    }
    if (rt.status === 'ACTIVE_CODING') {
      const delta = computeBoundedDeltaMs(rt.activeSegmentStartMs, nowMs);
      nextRuntimeMap[node.id] = {
        ...rt,
        status: 'READY',
        sessionElapsedMs: rt.sessionElapsedMs + delta,
        dailyUsedMs: rt.dailyUsedMs + delta,
        activeSegmentStartMs: null,
      };
    } else if (rt.status === 'GRACEFUL_HANDOVER') {
      nextRuntimeMap[node.id] = {
        ...rt,
        status: 'COOLDOWN',
        cooldownUntilMs: rt.cooldownUntilMs ?? nowMs + node.cooldownHours * MS_PER_HOUR,
        activeSegmentStartMs: null,
      };
    }
  }

  const previousTarget = nextRuntimeMap[nodeId] ?? targetRuntime;
  if (previousTarget.status === 'ACTIVE_CODING') {
    return {
      ...state,
      runtimeMap: nextRuntimeMap,
      activeNodeId: nodeId,
      handoverPending: null,
    };
  }

  const shouldResetSession =
    previousTarget.status === 'COOLDOWN' ||
    previousTarget.status === 'EARLY_LIMITED' ||
    previousTarget.status === 'GRACEFUL_HANDOVER';

  nextRuntimeMap[nodeId] = {
    ...previousTarget,
    status: 'ACTIVE_CODING',
    sessionElapsedMs: shouldResetSession ? 0 : previousTarget.sessionElapsedMs,
    activeSegmentStartMs: nowMs,
    cooldownUntilMs: null,
    totalSessionsToday: previousTarget.totalSessionsToday + 1,
    lastActivatedAtMs: nowMs,
  };

  return {
    ...state,
    runtimeMap: nextRuntimeMap,
    activeNodeId: nodeId,
    handoverPending: null,
    roundRobinSegmentStartMs: nowMs,
    roundRobinAccumulatedMs: 0,
  };
}

export function pauseActiveSession(
  state: PersistedWorkspaceState,
  nowMs: number = Date.now()
): PersistedWorkspaceState {
  const activeId = state.activeNodeId;
  if (!activeId) {
    return state;
  }
  const rt = state.runtimeMap[activeId];
  if (!rt || rt.status !== 'ACTIVE_CODING') {
    return { ...state, activeNodeId: null };
  }

  const delta = computeBoundedDeltaMs(rt.activeSegmentStartMs, nowMs);
  const rrDelta = computeBoundedDeltaMs(state.roundRobinSegmentStartMs, nowMs);

  return {
    ...state,
    runtimeMap: {
      ...state.runtimeMap,
      [activeId]: {
        ...rt,
        status: 'READY',
        sessionElapsedMs: rt.sessionElapsedMs + delta,
        dailyUsedMs: rt.dailyUsedMs + delta,
        activeSegmentStartMs: null,
      },
    },
    activeNodeId: null,
    roundRobinSegmentStartMs: null,
    roundRobinAccumulatedMs: state.roundRobinAccumulatedMs + rrDelta,
  };
}

export function triggerEarlyLimitFailover(
  state: PersistedWorkspaceState,
  nodeId: string,
  nowMs: number = Date.now()
): PersistedWorkspaceState {
  const config = state.nodes.find((n) => n.id === nodeId);
  const rt = state.runtimeMap[nodeId];
  if (!config || !rt) {
    return state;
  }

  const delta =
    rt.status === 'ACTIVE_CODING' ? computeBoundedDeltaMs(rt.activeSegmentStartMs, nowMs) : 0;

  const nextRuntimeMap: Record<string, NodeRuntimeState> = {
    ...state.runtimeMap,
    [nodeId]: {
      ...rt,
      status: 'EARLY_LIMITED',
      sessionElapsedMs: rt.sessionElapsedMs + delta,
      dailyUsedMs: rt.dailyUsedMs + delta,
      activeSegmentStartMs: null,
      cooldownUntilMs: nowMs + config.cooldownHours * MS_PER_HOUR,
      earlyLimitCount: rt.earlyLimitCount + 1,
    },
  };

  const tempState: PersistedWorkspaceState = {
    ...state,
    runtimeMap: nextRuntimeMap,
    activeNodeId: state.activeNodeId === nodeId ? null : state.activeNodeId,
  };

  const nextNodeId = pickNextReadyNodeId(tempState, nodeId);

  return {
    ...tempState,
    roundRobinSegmentStartMs: null,
    roundRobinAccumulatedMs: 0,
    handoverPending: {
      fromNodeId: nodeId,
      toNodeId: nextNodeId,
      reason: 'EARLY_LIMIT',
      triggeredAtMs: nowMs,
    },
  };
}

export function releaseNodeFromCooldown(
  state: PersistedWorkspaceState,
  nodeId: string
): PersistedWorkspaceState {
  const rt = state.runtimeMap[nodeId];
  if (!rt) {
    return state;
  }
  return {
    ...state,
    runtimeMap: {
      ...state.runtimeMap,
      [nodeId]: {
        ...rt,
        status: 'READY',
        sessionElapsedMs: 0,
        activeSegmentStartMs: null,
        cooldownUntilMs: null,
      },
    },
    handoverPending:
      state.handoverPending && state.handoverPending.fromNodeId === nodeId
        ? null
        : state.handoverPending,
  };
}

export function dismissHandoverBanner(
  state: PersistedWorkspaceState,
  nowMs: number = Date.now()
): PersistedWorkspaceState {
  if (!state.handoverPending) {
    return state;
  }
  const fromId = state.handoverPending.fromNodeId;
  const fromConfig = state.nodes.find((n) => n.id === fromId);
  const fromRt = state.runtimeMap[fromId];
  if (!fromConfig || !fromRt) {
    return { ...state, handoverPending: null };
  }
  return {
    ...state,
    runtimeMap: {
      ...state.runtimeMap,
      [fromId]: {
        ...fromRt,
        status: fromRt.status === 'GRACEFUL_HANDOVER' ? 'COOLDOWN' : fromRt.status,
        cooldownUntilMs:
          fromRt.status === 'GRACEFUL_HANDOVER'
            ? (fromRt.cooldownUntilMs ?? nowMs + fromConfig.cooldownHours * MS_PER_HOUR)
            : fromRt.cooldownUntilMs,
      },
    },
    handoverPending: null,
  };
}

export function computeLiveMetrics(
  state: PersistedWorkspaceState,
  nowMs: number = Date.now()
): LiveWorkspaceMetrics {
  let totalDailyCodedMs = 0;
  let readyNodeCount = 0;
  let cooldownNodeCount = 0;
  let totalSafePoolHours = 0;

  for (const node of state.nodes) {
    if (node.enabled) {
      totalSafePoolHours += node.safeSwitchHours;
    }
    const rt = state.runtimeMap[node.id];
    if (!rt) {
      continue;
    }
    const liveDelta =
      rt.status === 'ACTIVE_CODING' ? computeBoundedDeltaMs(rt.activeSegmentStartMs, nowMs) : 0;
    totalDailyCodedMs += rt.dailyUsedMs + liveDelta;

    if (node.enabled && rt.status === 'READY') {
      readyNodeCount += 1;
    } else if (
      rt.status === 'COOLDOWN' ||
      rt.status === 'EARLY_LIMITED' ||
      rt.status === 'GRACEFUL_HANDOVER'
    ) {
      cooldownNodeCount += 1;
    }
  }

  let activeElapsedSessionMs = 0;
  let activeThresholdMs = 0;
  let activeRemainingThresholdMs = 0;
  let roundRobinRemainingMs = 0;
  let preSwitchCountdownSec: number | null = null;

  if (state.activeNodeId) {
    const activeNode = state.nodes.find((n) => n.id === state.activeNodeId);
    const activeRt = state.runtimeMap[state.activeNodeId];
    if (activeNode && activeRt && activeRt.status === 'ACTIVE_CODING') {
      const liveDelta = computeBoundedDeltaMs(activeRt.activeSegmentStartMs, nowMs);
      activeElapsedSessionMs = activeRt.sessionElapsedMs + liveDelta;
      activeThresholdMs = activeNode.safeSwitchHours * MS_PER_HOUR;
      activeRemainingThresholdMs = Math.max(0, activeThresholdMs - activeElapsedSessionMs);

      const rrIntervalMs = state.settings.roundRobinIntervalMinutes * MS_PER_MINUTE;
      const rrLive = computeBoundedDeltaMs(state.roundRobinSegmentStartMs, nowMs);
      const rrElapsed = state.roundRobinAccumulatedMs + rrLive;
      roundRobinRemainingMs = Math.max(0, rrIntervalMs - rrElapsed);

      const effectiveRemainingMs =
        state.settings.rotationMode === 'HOURLY_ROUND_ROBIN'
          ? Math.min(activeRemainingThresholdMs, roundRobinRemainingMs)
          : activeRemainingThresholdMs;

      const alertWindowMs = state.settings.preSwitchAlertSeconds * 1000;
      if (effectiveRemainingMs > 0 && effectiveRemainingMs <= alertWindowMs) {
        preSwitchCountdownSec = Math.ceil(effectiveRemainingMs / 1000);
      }
    }
  }

  return {
    activeElapsedSessionMs,
    activeRemainingThresholdMs,
    activeThresholdMs,
    roundRobinRemainingMs,
    totalDailyCodedMs,
    dailyTargetMs: state.settings.dailyTargetHours * MS_PER_HOUR,
    preSwitchCountdownSec,
    readyNodeCount,
    cooldownNodeCount,
    totalSafePoolHours: Number(totalSafePoolHours.toFixed(1)),
  };
}

export function formatDurationHms(ms: number): string {
  const safeSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function detectRuntimeEnvironment(): RuntimeEnvironment {
  if (typeof window === 'undefined') {
    return 'WEB_VERCEL';
  }
  const win = window as unknown as {
    trickA4ifDesktop?: ElectronDesktopBridge;
    Capacitor?: CapacitorBridge;
  };
  if (win.trickA4ifDesktop?.isElectron === true) {
    return 'ELECTRON_DESKTOP';
  }
  if (win.Capacitor?.isNativePlatform?.() === true) {
    return 'CAPACITOR_ANDROID';
  }
  return 'WEB_VERCEL';
}

export function launchAiWorkspace(node: AiNodeConfig): LaunchWorkspaceResult {
  const environment = detectRuntimeEnvironment();
  const validation = validateAndSanitizeAiUrl(node.url);

  if (!validation.valid) {
    return {
      launched: false,
      environment,
      targetName: '',
      normalizedUrl: '',
      error: validation.reason,
    };
  }

  const targetName = `TRICK_A4IF_NODE_${node.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  if (environment === 'ELECTRON_DESKTOP') {
    const win = window as unknown as { trickA4ifDesktop?: ElectronDesktopBridge };
    if (win.trickA4ifDesktop?.openNodeInPartition) {
      void win.trickA4ifDesktop.openNodeInPartition(
        validation.normalizedUrl,
        MASTER_PARTITION_ID,
        node.id
      );
      return {
        launched: true,
        environment,
        targetName,
        normalizedUrl: validation.normalizedUrl,
      };
    }
  }

  if (environment === 'CAPACITOR_ANDROID') {
    try {
      const opened = window.open(validation.normalizedUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        return {
          launched: false,
          environment,
          targetName: '_blank',
          normalizedUrl: validation.normalizedUrl,
          error: 'Native WebView blocked popup. Use direct safe link fallback.',
        };
      }
      return {
        launched: true,
        environment,
        targetName: '_blank',
        normalizedUrl: validation.normalizedUrl,
      };
    } catch {
      return {
        launched: false,
        environment,
        targetName: '_blank',
        normalizedUrl: validation.normalizedUrl,
        error: 'Unable to open native browser view.',
      };
    }
  }

  const availWidth = typeof window.screen?.availWidth === 'number' ? window.screen.availWidth : 1280;
  const availHeight = typeof window.screen?.availHeight === 'number' ? window.screen.availHeight : 800;
  const availLeft = typeof (window.screen as Screen & { availLeft?: number })?.availLeft === 'number'
    ? (window.screen as Screen & { availLeft: number }).availLeft
    : 0;
  const availTop = typeof (window.screen as Screen & { availTop?: number })?.availTop === 'number'
    ? (window.screen as Screen & { availTop: number }).availTop
    : 0;

  const offsetX = Math.round(availWidth * 0.38);
  const companionLeft = availLeft + offsetX;
  const maxAvailableWidth = Math.max(400, availWidth - offsetX);
  const companionWidth = Math.min(maxAvailableWidth, Math.max(540, Math.round(availWidth * 0.62)));
  const companionHeight = Math.max(480, availHeight - 24);

  const features = [
    'noopener',
    'noreferrer',
    'resizable=yes',
    'scrollbars=yes',
    `left=${companionLeft}`,
    `top=${availTop}`,
    `width=${companionWidth}`,
    `height=${companionHeight}`,
  ].join(',');

  try {
    const openedWin = window.open(validation.normalizedUrl, targetName, features);
    if (!openedWin) {
      return {
        launched: false,
        environment,
        targetName,
        normalizedUrl: validation.normalizedUrl,
        error: 'Browser popup blocker prevented window launch. Allow popups for this site or click Open Direct.',
      };
    }
    return {
      launched: true,
      environment,
      targetName,
      normalizedUrl: validation.normalizedUrl,
    };
  } catch {
    return {
      launched: false,
      environment,
      targetName,
      normalizedUrl: validation.normalizedUrl,
      error: 'Browser blocked companion window launch. Use the direct safe link fallback.',
    };
  }
}

export function sampleNetworkHealth(nowMs: number = Date.now()): NetworkHealthSnapshot {
  if (typeof navigator === 'undefined') {
    return {
      online: true,
      effectiveType: 'unknown',
      rttMs: null,
      downlinkMbps: null,
      sampledAtMs: nowMs,
    };
  }

  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  const conn = nav.connection;

  return {
    online: navigator.onLine,
    effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType : 'unknown',
    rttMs: typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : null,
    downlinkMbps: typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : null,
    sampledAtMs: nowMs,
  };
}

function escapeFence(text: string): string {
  return text.replace(/```/g, "'''");
}

export function generateHandoffPrompt(context: HandoffContext, fromNodeName: string | null): string {
  const lines: string[] = [
    `[${BRAND_NAME} â€” SEAMLESS CODING HANDOFF]`,
    `Continue development seamlessly${fromNodeName ? ` from previous session (${fromNodeName})` : ''}.`,
    '',
    `Project: ${context.projectName.trim() || 'Active Software Project'}`,
    `Active Files: ${context.activeFiles.trim() || 'Not specified'}`,
    '',
    'Current Engineering Task:',
    context.currentTask.trim() || 'Continue implementing and debugging current module.',
  ];

  if (context.errorLog.trim().length > 0) {
    lines.push('', 'Recent Error / Compiler Output:', '```', escapeFence(context.errorLog.trim()), '```');
  }

  if (context.codeSnippet.trim().length > 0) {
    lines.push('', 'Current Working Code Context:', '```', escapeFence(context.codeSnippet.trim()), '```');
  }

  lines.push(
    '',
    'Instructions: Preserve existing architecture, fix any remaining bugs, and output complete production-ready code without placeholders or truncation.'
  );

  return lines.join('\n');
}

export function playPreSwitchChime(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(660, now);
    gain1.gain.setValueAtTime(0.06, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.16);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.14);
    gain2.gain.setValueAtTime(0.06, now + 0.14);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.14);
    osc2.stop(now + 0.34);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Web Audio blocked prior to user gesture; ignore gracefully.
  }
}

export function createMonotonicTicker(onTick: (nowMs: number) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let fallbackIntervalId: number | null = null;
  let worker: Worker | null = null;
  let blobUrl: string | null = null;

  const startFallback = (): void => {
    if (fallbackIntervalId !== null) {
      return;
    }
    fallbackIntervalId = window.setInterval(() => {
      onTick(Date.now());
    }, 1000);
  };

  if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const workerCode = [
        'let timerId = null;',
        'self.onmessage = function(ev) {',
        '  if (ev.data === "START") {',
        '    if (timerId !== null) clearInterval(timerId);',
        '    timerId = setInterval(function() { self.postMessage(Date.now()); }, 1000);',
        '  } else if (ev.data === "STOP") {',
        '    if (timerId !== null) { clearInterval(timerId); timerId = null; }',
        '  }',
        '};',
      ].join('\n');

      const blob = new Blob([workerCode], { type: 'application/javascript' });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);
      worker.onmessage = (event: MessageEvent<number>) => {
        const ts = typeof event.data === 'number' && Number.isFinite(event.data) ? event.data : Date.now();
        onTick(ts);
      };
      worker.onerror = () => {
        if (worker) {
          worker.terminate();
          worker = null;
        }
        startFallback();
      };
      worker.postMessage('START');
    } catch {
      startFallback();
    }
  } else {
    startFallback();
  }

  const handleVisibility = (): void => {
    if (document.visibilityState === 'visible') {
      onTick(Date.now());
    }
  };
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibility);
    if (worker) {
      worker.postMessage('STOP');
      worker.terminate();
      worker = null;
    }
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      blobUrl = null;
    }
    if (fallbackIntervalId !== null) {
      window.clearInterval(fallbackIntervalId);
      fallbackIntervalId = null;
    }
  };
}

let sharedBroadcastChannel: BroadcastChannel | null = null;

function getSharedBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedBroadcastChannel) {
    try {
      sharedBroadcastChannel = new BroadcastChannel(LEADER_CHANNEL_NAME);
    } catch {
      sharedBroadcastChannel = null;
    }
  }
  return sharedBroadcastChannel;
}

export function createLeaderTabChannel(
  onRemoteStateSync: () => void,
  onLeaderChange: (isLeader: boolean) => void
): () => void {
  if (typeof window === 'undefined') {
    onLeaderChange(true);
    return () => {};
  }

  const tabId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`;

  const channel = getSharedBroadcastChannel();
  let isLeader = true;
  onLeaderChange(true);

  const handleMessage = (event: MessageEvent<{ type?: string; tabId?: string }>): void => {
    const data = event.data;
    if (!data || data.tabId === tabId) {
      return;
    }
    if (data.type === 'CLAIM_LEADER') {
      isLeader = false;
      onLeaderChange(false);
    } else if (data.type === 'STATE_UPDATED') {
      onRemoteStateSync();
    }
  };

  if (channel) {
    channel.addEventListener('message', handleMessage);
    channel.postMessage({ type: 'CLAIM_LEADER', tabId, ts: Date.now() });
  }

  const handleStorage = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY) {
      onRemoteStateSync();
    }
  };
  window.addEventListener('storage', handleStorage);

  const handleFocus = (): void => {
    if (!isLeader && channel) {
      isLeader = true;
      onLeaderChange(true);
      channel.postMessage({ type: 'CLAIM_LEADER', tabId, ts: Date.now() });
      onRemoteStateSync();
    }
  };
  window.addEventListener('focus', handleFocus);

  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener('focus', handleFocus);
    if (channel) {
      channel.removeEventListener('message', handleMessage);
    }
  };
}

export function notifyRemoteTabsOfSave(): void {
  const channel = getSharedBroadcastChannel();
  if (!channel) {
    return;
  }
  try {
    channel.postMessage({ type: 'STATE_UPDATED', ts: Date.now() });
  } catch {
    // Channel unavailable; storage event still syncs across tabs.
  }
}
