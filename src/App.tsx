import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  OctagonAlert,
  PanelLeftClose,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  BRAND_NAME,
  INITIAL_AI_NODES,
  type AiNodeConfig,
} from './typesAndRegistry';
import {
  activateNodeSession,
  computeLiveMetrics,
  createLeaderTabChannel,
  createMonotonicTicker,
  dismissHandoverBanner,
  evaluateWorkspaceTick,
  formatDurationHms,
  generateHandoffPrompt,
  launchAiWorkspace,
  loadWorkspaceState,
  notifyRemoteTabsOfSave,
  playPreSwitchChime,
  saveWorkspaceState,
  triggerEarlyLimitFailover,
  type PersistedWorkspaceState,
} from './engine/runtimeAndTimer';
import {
  checkLocalBridgeHealth,
  loadSavedConnectedNodes,
  subscribeToExternalPluginEvents,
  isFirebaseConfigured,
  provisionSingleNode,
  runBackgroundProvisionQueue,
  signInWithRealGoogle,
  signOutRealGoogle,
  subscribeToFirebaseAuth,
  type NodeProvisionState,
  type VerifiedGoogleUser,
} from './engine/firebaseAuthAndProvision';
import { clearRecoveryReloadCounter } from './main';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelName: string;
  modelUrl: string;
  timestamp: string;
}

interface ChatSession {
  id: string;
  title: string;
  nodeId: string;
  messages: ChatMessage[];
  updatedAt: number;
}

const CHAT_STORAGE_KEY = 'trick_a4if_gemini_ui_chats_v1';

function loadSessions(): ChatSession[] {
  try {
    const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<VerifiedGoogleUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState<boolean>(false);

  const [bridgeOnline, setBridgeOnline] = useState<boolean | null>(null);
  const [provisionMap, setProvisionMap] = useState<
    Record<string, NodeProvisionState>
  >(() => loadSavedConnectedNodes());
  const [isProvisioning, setIsProvisioning] = useState<boolean>(false);
  const [provisionDrawerOpen, setProvisionDrawerOpen] = useState<boolean>(false);

  const [workspace, setWorkspace] = useState<PersistedWorkspaceState>(() =>
    loadWorkspaceState()
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    () => loadWorkspaceState().activeNodeId ?? INITIAL_AI_NODES[0]?.id ?? 'deepseek'
  );
  const [inputText, setInputText] = useState('');
  const [codeContextOpen, setCodeContextOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const isLeaderTabRef = useRef<boolean>(true);
  const chimeKeyRef = useRef<string | null>(null);
  const provisionAbortRef = useRef<AbortController | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const commitWorkspace = useCallback(
    (updater: (prev: PersistedWorkspaceState) => PersistedWorkspaceState) => {
      setWorkspace((prev) => {
        const next = updater(prev);
        if (next !== prev) {
          saveWorkspaceState(next);
          notifyRemoteTabsOfSave();
        }
        return next;
      });
    },
    []
  );

  // Real Firebase Auth Listener
  useEffect(() => {
    clearRecoveryReloadCounter();
    const unsubscribe = subscribeToFirebaseAuth(
      (user) => {
        setFirebaseUser(user);
        setAuthLoading(false);
        setAuthError(null);
      },
      (err) => {
        setAuthError(err);
        setAuthLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  // Check real local bridge health when user opens Connect drawer
  useEffect(() => {
    const unsub = subscribeToExternalPluginEvents((connectedState) => {
      setProvisionMap((prev) => ({
        ...prev,
        [connectedState.nodeId]: connectedState,
      }));
      setStatusToast(`Connected & running in background: ${connectedState.nodeId}`);
    });
    return () => unsub();
  }, []);

  const refreshBridgeHealth = useCallback(async () => {
    const ok = await checkLocalBridgeHealth();
    setBridgeOnline(ok);
    return ok;
  }, []);

  useEffect(() => {
    if (firebaseUser) {
      void refreshBridgeHealth();
    }
  }, [firebaseUser, refreshBridgeHealth]);

  // Background Pre-Limit & Auto-Switch Ticker
  useEffect(() => {
    const stopTicker = createMonotonicTicker((tickNowMs) => {
      setNowMs(tickNowMs);
      if (!isLeaderTabRef.current) return;
      setWorkspace((prev) => {
        const { nextState, triggeredHandover } = evaluateWorkspaceTick(
          prev,
          tickNowMs
        );
        if (nextState !== prev) {
          saveWorkspaceState(nextState);
          notifyRemoteTabsOfSave();
        }
        if (triggeredHandover && nextState.settings.soundAlertEnabled) {
          playPreSwitchChime();
        }
        return nextState;
      });
    });
    return () => stopTicker();
  }, []);

  // Multi-Tab Leader Sync
  useEffect(() => {
    const closeChannel = createLeaderTabChannel(
      () => setWorkspace(loadWorkspaceState(Date.now())),
      (leader) => {
        isLeaderTabRef.current = leader;
      }
    );
    return () => closeChannel();
  }, []);

  const metrics = useMemo(
    () => computeLiveMetrics(workspace, nowMs),
    [workspace, nowMs]
  );

  useEffect(() => {
    if (metrics.preSwitchCountdownSec !== null && workspace.activeNodeId) {
      const key = `${workspace.activeNodeId}:${workspace.settings.rotationMode}`;
      if (chimeKeyRef.current !== key && workspace.settings.soundAlertEnabled) {
        chimeKeyRef.current = key;
        playPreSwitchChime();
      }
    } else if (!workspace.activeNodeId) {
      chimeKeyRef.current = null;
    }
  }, [
    metrics.preSwitchCountdownSec,
    workspace.activeNodeId,
    workspace.settings.rotationMode,
    workspace.settings.soundAlertEnabled,
  ]);

  const activeNode: AiNodeConfig = useMemo(() => {
    return (
      workspace.nodes.find((n) => n.id === selectedNodeId) ??
      workspace.nodes[0] ??
      INITIAL_AI_NODES[0]!
    );
  }, [workspace.nodes, selectedNodeId]);

  const activeSession = useMemo(() => {
    if (!activeSessionId) return null;
    return sessions.find((s) => s.id === activeSessionId) ?? null;
  }, [sessions, activeSessionId]);

  const handoverToNode = useMemo(() => {
    if (!workspace.handoverPending?.toNodeId) return null;
    return (
      workspace.nodes.find((n) => n.id === workspace.handoverPending?.toNodeId) ??
      null
    );
  }, [workspace.nodes, workspace.handoverPending]);

  const provisionSummary = useMemo(() => {
    let authenticated = 0;
    let completed = 0;
    for (const node of workspace.nodes) {
      const st = provisionMap[node.id]?.status;
      if (st === 'AUTHENTICATED') {
        authenticated += 1;
        completed += 1;
      } else if (st === 'FAILED' || st === 'BRIDGE_OFFLINE') {
        completed += 1;
      }
    }
    return {
      authenticated,
      completed,
      total: workspace.nodes.length,
    };
  }, [workspace.nodes, provisionMap]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // Ignore storage error
    }
  }, [sessions]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setModelDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!statusToast) return;
    const t = window.setTimeout(() => setStatusToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [statusToast]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithRealGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In popup failed.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleAutoRefreshSetup = async () => {
    try {
      setStatusToast('Updating & setting up latest build...');
      provisionAbortRef.current?.abort();
      setIsProvisioning(false);

      try {
        window.localStorage.removeItem('trick_a4if_workspace_v1');
      } catch {}

      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }

      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }

      const url = new URL(window.location.href);
      url.searchParams.set('v', String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  };

  const handleGoogleSignOut = async () => {
    provisionAbortRef.current?.abort();
    await signOutRealGoogle();
    setFirebaseUser(null);
    setProvisionMap({});
    setProvisionDrawerOpen(false);
  };

  // Real User-Triggered Connect All 36 AI via Bridge
  const handleConnectAllNodes = async () => {
    if (!firebaseUser) return;
    const ok = await refreshBridgeHealth();
    if (!ok) {
      setStatusToast('Local bridge offline! Run "node server/bridge.mjs" first.');
      return;
    }

    provisionAbortRef.current?.abort();
    const controller = new AbortController();
    provisionAbortRef.current = controller;

    const queuedMap: Record<string, NodeProvisionState> = {};
    for (const node of workspace.nodes) {
      if (provisionMap[node.id]?.status !== 'AUTHENTICATED') {
        queuedMap[node.id] = {
          nodeId: node.id,
          status: 'QUEUED',
          message: 'Queued...',
          updatedAtMs: Date.now(),
        };
      } else {
        queuedMap[node.id] = provisionMap[node.id]!;
      }
    }
    setProvisionMap(queuedMap);
    setIsProvisioning(true);

    const remainingNodes = workspace.nodes.filter(
      (n) => provisionMap[n.id]?.status !== 'AUTHENTICATED'
    );

    await runBackgroundProvisionQueue(
      remainingNodes,
      firebaseUser,
      (update) => {
        setProvisionMap((prev) => ({ ...prev, [update.nodeId]: update }));
      },
      controller.signal
    );

    if (!controller.signal.aborted) {
      setIsProvisioning(false);
      setStatusToast('Background session connection cycle finished.');
    }
  };

  // Real User-Triggered Single AI Node Connect
  const handleConnectSingleNode = async (node: AiNodeConfig) => {
    if (!firebaseUser) return;
    const ok = await refreshBridgeHealth();
    if (!ok) {
      setStatusToast('Local bridge offline! Run "node server/bridge.mjs" first.');
      return;
    }
    await provisionSingleNode(node, firebaseUser, (update) => {
      setProvisionMap((prev) => ({ ...prev, [update.nodeId]: update }));
    });
  };

  const handleStopProvisioning = () => {
    provisionAbortRef.current?.abort();
    setIsProvisioning(false);
    setStatusToast('Stopped background queue.');
  };

  const handleNewChat = () => {
    setActiveSessionId(null);
    setInputText('');
    textareaRef.current?.focus();
  };

  const handleDeleteSession = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSessionId === id) {
      setActiveSessionId(null);
    }
  };

  const handleSelectModel = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setModelDropdownOpen(false);
    if (activeSessionId) {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? { ...s, nodeId } : s))
      );
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setStatusToast('Clipboard blocked. Copy manually.');
    }
  };

  const handleCompleteHandoverSwitch = async () => {
    const pending = workspace.handoverPending;
    if (!pending) return;

    const fromNode =
      workspace.nodes.find((n) => n.id === pending.fromNodeId) ?? null;
    const handoffPrompt = generateHandoffPrompt(
      workspace.handoff,
      fromNode ? fromNode.name : pending.fromNodeId
    );

    let copied = false;
    try {
      await navigator.clipboard.writeText(handoffPrompt);
      copied = true;
    } catch {
      copied = false;
    }

    if (handoverToNode) {
      const ts = Date.now();
      setSelectedNodeId(handoverToNode.id);
      commitWorkspace((prev) =>
        activateNodeSession(prev, handoverToNode.id, ts)
      );
      launchAiWorkspace(handoverToNode);
      setNowMs(ts);
      setStatusToast(
        copied
          ? `Switched to ${handoverToNode.name} & copied full code context!`
          : `Switched to ${handoverToNode.name}`
      );
    } else {
      commitWorkspace((prev) => dismissHandoverBanner(prev, Date.now()));
    }
  };

  const handleManualLimitFailover = () => {
    const ts = Date.now();
    commitWorkspace((prev) =>
      triggerEarlyLimitFailover(prev, activeNode.id, ts)
    );
    setNowMs(ts);
    setStatusToast(`${activeNode.name} marked cooling — ready to switch!`);
  };

  const handleSendMessage = async () => {
    const trimmed = inputText.trim();
    if (!trimmed) return;

    const ts = Date.now();
    const timeLabel = new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    commitWorkspace((prev) => {
      const updated = activateNodeSession(prev, activeNode.id, ts);
      return {
        ...updated,
        handoff: {
          ...updated.handoff,
          currentTask: trimmed,
          updatedAtMs: ts,
        },
      };
    });
    setNowMs(ts);

    const hasCodeSnippet = workspace.handoff.codeSnippet.trim().length > 0;
    const textToCopy = hasCodeSnippet
      ? `${trimmed}\n\n\`\`\`\n${workspace.handoff.codeSnippet.trim()}\n\`\`\``
      : trimmed;

    let copied = false;
    try {
      await navigator.clipboard.writeText(textToCopy);
      copied = true;
    } catch {
      copied = false;
    }

    const userMsg: ChatMessage = {
      id: `u_${ts}`,
      role: 'user',
      content: trimmed,
      modelName: activeNode.name,
      modelUrl: activeNode.url,
      timestamp: timeLabel,
    };

    const assistantMsg: ChatMessage = {
      id: `a_${ts + 1}`,
      role: 'assistant',
      content: `${activeNode.name} সিলেক্ট করা আছে${copied ? ' এবং প্রম্পটটি ক্লিপবোর্ডে কপি করা হয়েছে।' : '।'} নিচের Open বাটনে চাপলে সরাসরি ওই AI ওয়েবসাইটে যেতে পারবে — কোনো লগইন পেজে জোর করে নেওয়া হবে না।`,
      modelName: activeNode.name,
      modelUrl: activeNode.url,
      timestamp: timeLabel,
    };

    if (!activeSessionId) {
      const newSessionId = `chat_${ts}`;
      const newSession: ChatSession = {
        id: newSessionId,
        title: trimmed.slice(0, 42) + (trimmed.length > 42 ? '...' : ''),
        nodeId: activeNode.id,
        messages: [userMsg, assistantMsg],
        updatedAt: ts,
      };
      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(newSessionId);
    } else {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSessionId
            ? {
                ...s,
                nodeId: activeNode.id,
                messages: [...s.messages, userMsg, assistantMsg],
                updatedAt: ts,
              }
            : s
        )
      );
    }

    setInputText('');
    if (copied) {
      setStatusToast(`Prompt copied for ${activeNode.name}`);
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#131314] text-slate-200">
        <div className="flex items-center gap-3 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
          <span>Loading Master Google Session...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    const configured = isFirebaseConfigured();
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-[#131314] p-4 text-[#e3e3e3]">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#1e1f20] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-sky-500/20 to-emerald-500/20 text-sky-300">
            <Sparkles className="h-7 w-7" />
          </div>

          <h1 className="text-xl font-semibold text-slate-100">{BRAND_NAME}</h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            তোমার মাস্টার Gmail দিয়ে Google Sign-In করো। লগইন করার পর ইন্টারফেসের ভেতর থেকে যেকোনো AI অ্যাকাউন্ট ব্যাকগ্রাউন্ডে কানেক্ট করতে পারবে।
          </p>

          {!configured && (
            <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-950/40 p-3 text-left text-xs text-amber-200">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                <span>Firebase .env Configuration Required</span>
              </div>
              <p className="mt-1 text-[11px] text-amber-200/80">
                প্রজেক্ট রুটে <code>.env</code> ফাইলে <code>VITE_FIREBASE_API_KEY</code> ও অন্যান্য কী বসাও।
              </p>
            </div>
          )}

          {authError && (
            <div className="mt-4 rounded-2xl border border-rose-500/40 bg-rose-950/40 p-3 text-left text-xs text-rose-200">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={!configured || signingIn}
            onClick={() => {
              void handleGoogleSignIn();
            }}
            className="mt-6 flex w-full items-center justify-center gap-3 rounded-full bg-white px-5 py-3 text-sm font-semibold text-slate-900 shadow transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {signingIn ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <svg className="h-4 w-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.2 7.24 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01C.37 7.45 0 8.88 0 10.37s.37 2.92 1.01 4.2l4.01-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.79 0 3.41.62 4.68 1.82l3.51-3.51C18.07 1.19 15.3 0 12 0 7.24 0 3.05 2.8 1.01 6.83l4.01 3.14c.98-2.95 3.73-5.22 6.98-5.22Z"
                />
              </svg>
            )}
            <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#131314] text-[#e3e3e3]">
      {/* Left Sidebar */}
      <aside
        className={`${
          sidebarOpen ? 'w-64' : 'w-0'
        } flex shrink-0 flex-col overflow-hidden border-r border-white/5 bg-[#1e1f20] transition-all duration-200`}
      >
        <div className="flex items-center justify-between p-3">
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            title="Close sidebar"
            className="rounded-full p-2 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <PanelLeftClose className="h-5 w-5" />
          </button>
          <span className="text-xs font-semibold tracking-wider text-slate-400">
            CHATS
          </span>
        </div>

        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center gap-2.5 rounded-full bg-[#282a2c] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-[#333537]"
          >
            <Plus className="h-4 w-4 text-emerald-400" />
            <span>New chat</span>
          </button>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto px-2">
          {sessions.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-slate-500">
              No recent chats yet
            </p>
          ) : (
            sessions.map((session) => {
              const isSelected = session.id === activeSessionId;
              return (
                <div
                  key={session.id}
                  onClick={() => {
                    setActiveSessionId(session.id);
                    setSelectedNodeId(session.nodeId);
                  }}
                  className={`group flex cursor-pointer items-center justify-between rounded-full px-3.5 py-2 text-xs transition ${
                    isSelected
                      ? 'bg-[#004a77]/60 font-medium text-sky-200'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{session.title}</span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteSession(session.id, e)}
                    title="Delete chat"
                    className="hidden rounded-full p-1 text-slate-400 group-hover:block hover:bg-white/10 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-white/5 p-3 text-[11px] text-slate-400">
          <div className="flex items-center justify-between">
            <span className="truncate">{firebaseUser.email}</span>
            <button
              type="button"
              onClick={() => {
                void handleGoogleSignOut();
              }}
              title="Sign Out"
              className="ml-2 rounded p-1 text-slate-400 hover:bg-white/10 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Open sidebar"
                className="rounded-full p-2 text-slate-300 hover:bg-white/10"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}

            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setModelDropdownOpen((prev) => !prev)}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left transition hover:bg-white/10"
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-base font-semibold text-slate-100">
                      {activeNode.name}
                    </span>
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {activeNode.category}
                  </p>
                </div>
              </button>

              {modelDropdownOpen && (
                <div className="absolute top-full left-0 z-50 mt-1.5 max-h-96 w-80 overflow-y-auto rounded-2xl border border-white/10 bg-[#1e1f20] p-1.5 shadow-2xl">
                  <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold text-slate-400">
                    <span>Select AI Model</span>
                    <span className="text-emerald-400">
                      {metrics.readyNodeCount} Ready
                    </span>
                  </div>
                  {workspace.nodes.map((node) => {
                    const selected = node.id === activeNode.id;
                    const prov = provisionMap[node.id];
                    const rt = workspace.runtimeMap[node.id];
                    const isCooling =
                      rt?.status === 'COOLDOWN' ||
                      rt?.status === 'EARLY_LIMITED';
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => handleSelectModel(node.id)}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition ${
                          selected
                            ? 'bg-[#004a77]/50 text-sky-200'
                            : 'text-slate-200 hover:bg-white/5'
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-semibold">
                              {node.name}
                            </p>
                            {isCooling ? (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-medium text-amber-300">
                                Cooling
                              </span>
                            ) : prov?.status === 'AUTHENTICATED' ? (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
                                Connected
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-[10px] text-slate-400">
                            {node.category}
                          </p>
                        </div>
                        {selected && (
                          <Check className="h-4 w-4 shrink-0 text-sky-300" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {workspace.activeNodeId && (
              <div className="hidden items-center gap-2 rounded-full border border-white/10 bg-[#1e1f20] px-3 py-1 text-[11px] text-slate-300 lg:flex">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span className="font-mono">
                  Safe: {formatDurationHms(metrics.activeRemainingThresholdMs)}
                </span>
                <button
                  type="button"
                  onClick={handleManualLimitFailover}
                  title="Hit limit early? Switch to next AI without losing code"
                  className="ml-1 inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/30"
                >
                  <OctagonAlert className="h-3 w-3" />
                  <span>Limit Hit</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                void handleAutoRefreshSetup();
              }}
              title="Refresh & Auto-Setup Latest Update"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#1e1f20] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10"
            >
              <RefreshCw className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void handleGoogleSignOut();
              }}
              title="Logout from Master Account"
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-950/40 px-2.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void refreshBridgeHealth();
                setProvisionDrawerOpen((prev) => !prev);
              }}
              className="flex items-center gap-2 rounded-full border border-white/10 bg-[#1e1f20] py-1 pr-3 pl-1.5 text-xs text-slate-200 transition hover:bg-white/10"
            >
              {firebaseUser.photoURL ? (
                <img
                  src={firebaseUser.photoURL}
                  alt={firebaseUser.displayName}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 font-bold text-slate-950">
                  {firebaseUser.displayName.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="flex items-center gap-1.5">
                {isProvisioning ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                    <span>
                      Connecting ({provisionSummary.completed}/{provisionSummary.total})
                    </span>
                  </>
                ) : (
                  <span>
                    Connect AI ({provisionSummary.authenticated}/{provisionSummary.total})
                  </span>
                )}
              </span>
            </button>
          </div>
        </header>

        {/* User-Controlled Real Connect AI Accounts Drawer */}
        {provisionDrawerOpen && (
          <div className="mx-auto mb-2 w-full max-w-3xl rounded-2xl border border-white/10 bg-[#1e1f20] p-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-slate-100">
                    Connect AI Accounts · {firebaseUser.email}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      bridgeOnline
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {bridgeOnline ? 'Bridge Connected (4789)' : 'Bridge Offline'}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {bridgeOnline
                    ? 'লোকাল ব্রিজ চালু আছে — নিচে ক্লিক করলে ব্যাকগ্রাউন্ড Chrome প্রোফাইলে স্বয়ংক্রিয়ভাবে অ্যাকাউন্ট কানেক্ট হবে।'
                    : 'অটো কানেক্ট চালাতে টার্মিনালে "node server/bridge.mjs" চালু রাখো।'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {isProvisioning ? (
                  <button
                    type="button"
                    onClick={handleStopProvisioning}
                    className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-3.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    <Square className="h-3 w-3" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void handleConnectAllNodes();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    <Play className="h-3 w-3" />
                    <span>Connect All 36 AI</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setProvisionDrawerOpen(false)}
                  className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-2.5 grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {workspace.nodes.map((node) => {
                const st = provisionMap[node.id];
                const isNodeBusy = st?.status === 'PROVISIONING';
                const isDone = st?.status === 'AUTHENTICATED';
                return (
                  <div
                    key={node.id}
                    className="flex items-center justify-between rounded-xl bg-[#131314]/80 px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-medium text-slate-200">
                        {node.name}
                      </p>
                      <p className="truncate text-[10px] text-slate-500">
                        {st?.message ?? 'Ready to connect'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isNodeBusy}
                      onClick={() => {
                        void handleConnectSingleNode(node);
                      }}
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
                        isDone
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : isNodeBusy
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-white/10 text-slate-200 hover:bg-sky-400 hover:text-slate-950'
                      }`}
                    >
                      {isDone
                        ? 'Connected'
                        : isNodeBusy
                          ? 'Connecting...'
                          : 'Connect'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {metrics.preSwitchCountdownSec !== null && (
          <div className="mx-auto mb-2 flex max-w-3xl items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-950/50 px-4 py-2 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                সতর্কতা: আর <b>{metrics.preSwitchCountdownSec} সেকেন্ড</b> পর
                সেফটি বাফার শেষ হবে। তোমার চলমান কোড লেখা থামবে না বা উইন্ডো
                বন্ধ হবে না।
              </span>
            </div>
          </div>
        )}

        {workspace.handoverPending && (
          <div className="mx-auto mb-2 flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-[#1e1f20] px-4 py-3 shadow-lg">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-emerald-300">
                সেফটি বাফার পূর্ণ — কোড না হারিয়েই পরের AI-তে সুইচ করার জন্য
                প্রস্তুত
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                আগের AI উইন্ডোটি খোলাই রাখা হয়েছে যাতে চলমান কোড শেষ হলে কপি করে
                নিতে পারো।
              </p>
            </div>
            <div className="flex items-center gap-2">
              {handoverToNode && (
                <button
                  type="button"
                  onClick={() => {
                    void handleCompleteHandoverSwitch();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  <span>Continue on {handoverToNode.name}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  commitWorkspace((prev) =>
                    dismissHandoverBanner(prev, Date.now())
                  )
                }
                className="rounded-full p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                title="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {statusToast && (
          <div className="mx-auto mb-1 rounded-full border border-emerald-500/30 bg-emerald-950/70 px-4 py-1 text-xs text-emerald-200">
            {statusToast}
          </div>
        )}

        {/* Center Chat Area */}
        <main className="flex-1 overflow-y-auto px-4">
          {!activeSession || activeSession.messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-sky-500/20 to-emerald-500/20 text-sky-300">
                <Sparkles className="h-6 w-6" />
              </div>
              <h1 className="bg-gradient-to-r from-sky-300 via-emerald-300 to-indigo-300 bg-clip-text text-3xl font-semibold text-transparent sm:text-4xl">
                Hello, {firebaseUser.displayName.split(' ')[0]}
              </h1>
              <p className="mt-2 max-w-md text-sm text-slate-400">
                উপরের <b>Connect AI</b> বাটনে ক্লিক করে তোমার সব AI অ্যাকাউন্ট কানেক্ট করো এবং ম্যানুয়ালি যেকোনো মডেল বেছে চ্যাট শুরু করো।
              </p>

              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {workspace.nodes.slice(0, 6).map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => handleSelectModel(node.id)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
                      node.id === activeNode.id
                        ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                        : 'border-white/10 bg-[#1e1f20] text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {node.name}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 py-6">
              {activeSession.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] rounded-3xl rounded-br-md bg-[#282a2c] px-5 py-3 text-sm leading-relaxed whitespace-pre-wrap text-slate-100">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full max-w-[92%] rounded-2xl border border-white/10 bg-[#1e1f20] p-4">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                          <Sparkles className="h-3.5 w-3.5" />
                          {msg.modelName}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {msg.timestamp}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-slate-200">
                        {msg.content}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <a
                          href={msg.modelUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                        >
                          <span>Open {msg.modelName}</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            const lastUserMsg = [...activeSession.messages]
                              .reverse()
                              .find((m) => m.role === 'user');
                            if (lastUserMsg) {
                              void handleCopyText(lastUserMsg.content, msg.id);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy Prompt</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Bottom Prompt Box */}
        <div className="px-4 pt-2 pb-4">
          <div className="mx-auto max-w-3xl">
            {codeContextOpen && (
              <div className="mb-2 rounded-2xl border border-white/10 bg-[#1e1f20] p-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    Saved Code Context (অটো-সুইচ হলে পরের AI মডেলে সাথে সাথে
                    কপি হবে)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCodeContextOpen(false)}
                    className="text-slate-400 hover:text-white"
                  >
                    Hide
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={workspace.handoff.codeSnippet}
                  onChange={(e) => {
                    const val = e.target.value;
                    commitWorkspace((prev) => ({
                      ...prev,
                      handoff: {
                        ...prev.handoff,
                        codeSnippet: val,
                        updatedAtMs: Date.now(),
                      },
                    }));
                  }}
                  placeholder="এখানে চলমান কোড পেস্ট করে রাখলে মডেল সুইচ করার সময় কোনো কোড হারাবে না..."
                  className="w-full rounded-xl border border-white/10 bg-[#131314] p-2.5 font-mono text-xs text-emerald-200 placeholder-slate-500 outline-none focus:border-sky-400"
                />
              </div>
            )}

            <div className="flex items-end gap-2 rounded-3xl border border-white/10 bg-[#1e1f20] px-4 py-2.5 shadow-lg focus-within:border-white/25">
              <button
                type="button"
                onClick={() => setCodeContextOpen((prev) => !prev)}
                title="Attach / Preserve Code Snippet across AI Switches"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                  codeContextOpen ||
                  workspace.handoff.codeSnippet.trim().length > 0
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-400 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Code2 className="h-4 w-4" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendMessage();
                  }
                }}
                placeholder={`Ask ${activeNode.name}...`}
                className="max-h-40 flex-1 resize-none bg-transparent py-1.5 text-sm text-slate-100 placeholder-slate-400 outline-none"
              />

              <button
                type="button"
                disabled={!inputText.trim()}
                onClick={() => {
                  void handleSendMessage();
                }}
                title="Send prompt"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-400 text-slate-950 transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-slate-500"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between px-2 text-[11px] text-slate-500">
              <span>
                Active: <b className="text-slate-300">{activeNode.name}</b> ·
                Auto-Switch Protected
              </span>
              <button
                type="button"
                onClick={() => {
                  const currentMode = workspace.settings.rotationMode;
                  const nextMode =
                    currentMode === 'PRE_LIMIT_BUFFER'
                      ? 'HOURLY_ROUND_ROBIN'
                      : 'PRE_LIMIT_BUFFER';
                  commitWorkspace((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, rotationMode: nextMode },
                  }));
                }}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-sky-300"
              >
                <RefreshCw className="h-3 w-3" />
                <span>
                  Mode:{' '}
                  {workspace.settings.rotationMode === 'PRE_LIMIT_BUFFER'
                    ? '2h Pre-Limit Auto-Switch'
                    : '60m Round-Robin'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}




