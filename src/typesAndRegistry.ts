export const BRAND_NAME = 'TRICK A4IF OPEN AI' as const;
export const MASTER_PARTITION_ID = 'persist:trick_a4if_master' as const;
export const STORAGE_SCHEMA_VERSION = 1 as const;

export type NodeStatus =
  | 'READY'
  | 'ACTIVE_CODING'
  | 'GRACEFUL_HANDOVER'
  | 'COOLDOWN'
  | 'EARLY_LIMITED';

export type RotationMode = 'PRE_LIMIT_BUFFER' | 'HOURLY_ROUND_ROBIN';

export type RuntimeEnvironment =
  | 'WEB_VERCEL'
  | 'ELECTRON_DESKTOP'
  | 'CAPACITOR_ANDROID';

export type NodeTier =
  | 'TIER_1_CODING_CORE'
  | 'TIER_2_MULTI_MODEL'
  | 'TIER_3_RESEARCH_FALLBACK';

export interface AiNodeConfig {
  id: string;
  name: string;
  url: string;
  hostname: string;
  tier: NodeTier;
  category: string;
  estimatedMaxHours: number;
  safeSwitchHours: number;
  cooldownHours: number;
  notes: string;
  isCustom: boolean;
  enabled: boolean;
}

export interface NodeRuntimeState {
  nodeId: string;
  status: NodeStatus;
  sessionElapsedMs: number;
  dailyUsedMs: number;
  activeSegmentStartMs: number | null;
  cooldownUntilMs: number | null;
  totalSessionsToday: number;
  masterGmailVerified: boolean;
  lastActivatedAtMs: number | null;
  earlyLimitCount: number;
}

export interface HandoffContext {
  projectName: string;
  activeFiles: string;
  currentTask: string;
  errorLog: string;
  codeSnippet: string;
  updatedAtMs: number;
}

export interface NetworkHealthSnapshot {
  online: boolean;
  effectiveType: string;
  rttMs: number | null;
  downlinkMbps: number | null;
  sampledAtMs: number;
}

export interface GlobalRouterSettings {
  rotationMode: RotationMode;
  roundRobinIntervalMinutes: number;
  preSwitchAlertSeconds: number;
  dailyTargetHours: number;
  soundAlertEnabled: boolean;
  autoCopyHandoffOnSwitch: boolean;
  masterGmailLabel: string;
}

export type UrlValidationResult =
  | { valid: true; normalizedUrl: string; hostname: string }
  | { valid: false; reason: string };

export const INITIAL_AI_NODES: readonly AiNodeConfig[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek Chat',
    url: 'https://chat.deepseek.com',
    hostname: 'chat.deepseek.com',
    tier: 'TIER_1_CODING_CORE',
    category: 'Deep Reasoning & Code Architecture',
    estimatedMaxHours: 8,
    safeSwitchHours: 6,
    cooldownHours: 2,
    notes: 'High-capacity free coding engine; auto-switches at 6h (2h safety buffer).',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'qwen',
    name: 'Qwen Chat',
    url: 'https://chat.qwen.ai',
    hostname: 'chat.qwen.ai',
    tier: 'TIER_1_CODING_CORE',
    category: 'Full-Stack Coding & Refactoring',
    estimatedMaxHours: 8,
    safeSwitchHours: 6,
    cooldownHours: 2,
    notes: 'High-capacity Qwen coder workspace; auto-switches at 6h (2h safety buffer).',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'web-g-node',
    name: 'Web-G Node',
    url: 'https://gemini.google.com',
    hostname: 'gemini.google.com',
    tier: 'TIER_1_CODING_CORE',
    category: 'Long-Context Code Synthesis',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Large-context coding assistant under Master Gmail; switches at 4h.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'mistral',
    name: 'Mistral Le Chat',
    url: 'https://chat.mistral.ai',
    hostname: 'chat.mistral.ai',
    tier: 'TIER_1_CODING_CORE',
    category: 'Fast Code & Script Generation',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Fast European coding model; switches at 4h with 2h cooldown.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'zai',
    name: 'Z.ai GLM Chat',
    url: 'https://chat.z.ai',
    hostname: 'chat.z.ai',
    tier: 'TIER_1_CODING_CORE',
    category: 'Agentic Coding & Web Engineering',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Free agentic coding workbench; switches at 4h.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'kimi',
    name: 'Kimi Web Chat',
    url: 'https://kimi.ai',
    hostname: 'kimi.ai',
    tier: 'TIER_1_CODING_CORE',
    category: 'Long-File Analysis & Debugging',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'High-context technical debugging node; switches at 4h.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'blackbox',
    name: 'Blackbox AI',
    url: 'https://www.blackbox.ai',
    hostname: 'www.blackbox.ai',
    tier: 'TIER_1_CODING_CORE',
    category: 'Code Generation & Repo Assistant',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Coding-focused web assistant; switches at 4h (2h safety buffer).',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'phind',
    name: 'Phind Code Search',
    url: 'https://www.phind.com',
    hostname: 'www.phind.com',
    tier: 'TIER_1_CODING_CORE',
    category: 'Developer Search & Technical Coding',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Developer-oriented answer & code synthesis engine; switches at 4h.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'grok',
    name: 'xAI Grok',
    url: 'https://grok.com',
    hostname: 'grok.com',
    tier: 'TIER_1_CODING_CORE',
    category: 'Rapid Debugging & Live Tech',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Rolling window free access; switches at 2h (2h rest).',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'claude',
    name: 'Claude Web',
    url: 'https://claude.ai',
    hostname: 'claude.ai',
    tier: 'TIER_1_CODING_CORE',
    category: 'Precision Refactoring & Architecture',
    estimatedMaxHours: 3.5,
    safeSwitchHours: 1.5,
    cooldownHours: 3.5,
    notes: 'Strict rolling 5h window; switches early at 1.5h (3.5h cooldown).',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT Web',
    url: 'https://chatgpt.com',
    hostname: 'chatgpt.com',
    tier: 'TIER_1_CODING_CORE',
    category: 'General Engineering & Debugging',
    estimatedMaxHours: 3.5,
    safeSwitchHours: 1.5,
    cooldownHours: 3,
    notes: 'Rolling message window; switches early at 1.5h (3h cooldown).',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'you-com',
    name: 'You.com AI',
    url: 'https://you.com',
    hostname: 'you.com',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Multi-Model Code & Web Research',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Web-connected multi-model assistant under 1-Mail profile.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'arena',
    name: 'Arena AI (Multi-Model)',
    url: 'https://arena.ai',
    hostname: 'arena.ai',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Frontier Multi-Model Direct Chat',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Direct access to multiple frontier coding models without API keys.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'duckai',
    name: 'Duck.ai Private Chat',
    url: 'https://duck.ai',
    hostname: 'duck.ai',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'No-Login Multi-Model Coding',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Zero-login privacy-first multi-model web chat.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'github-copilot',
    name: 'GitHub Copilot Free',
    url: 'https://github.com/copilot',
    hostname: 'github.com',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Repository & Code Chat',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Free developer web tier inside GitHub workspace.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'copilot-ms',
    name: 'Microsoft Copilot',
    url: 'https://copilot.microsoft.com',
    hostname: 'copilot.microsoft.com',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Web & Code Assistant',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Free Microsoft web chat fallback.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter Free Chat',
    url: 'https://openrouter.ai/chat',
    hostname: 'openrouter.ai',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Free Open-Weight Models Router',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Web chat room supporting free-tier open coding models.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'huggingface',
    name: 'HuggingChat Web',
    url: 'https://huggingface.co/chat',
    hostname: 'huggingface.co',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Open-Source Model Chat',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Open-weights web chat interface.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'v0-app',
    name: 'v0 UI Code Builder',
    url: 'https://v0.app',
    hostname: 'v0.app',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'React & Tailwind UI Prototyping',
    estimatedMaxHours: 3.5,
    safeSwitchHours: 1.5,
    cooldownHours: 3,
    notes: 'Dedicated frontend UI generation under free daily credits.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'bolt-new',
    name: 'Bolt.new Workspace',
    url: 'https://bolt.new',
    hostname: 'bolt.new',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Full-Stack Web Prototyping',
    estimatedMaxHours: 3.5,
    safeSwitchHours: 1.5,
    cooldownHours: 3,
    notes: 'Browser full-stack code generation under free daily quota.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'lovable-dev',
    name: 'Lovable Web Builder',
    url: 'https://lovable.dev',
    hostname: 'lovable.dev',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'App Scaffolding & UI Synthesis',
    estimatedMaxHours: 3.5,
    safeSwitchHours: 1.5,
    cooldownHours: 3,
    notes: 'Free daily prompt tier for web app prototyping.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'allenai',
    name: 'Ai2 Playground',
    url: 'https://playground.allenai.org',
    hostname: 'playground.allenai.org',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Open Research & Olmo Chat',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Free open-research LLM playground with generous access.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'lumo',
    name: 'Proton Lumo Chat',
    url: 'https://lumo.proton.me',
    hostname: 'lumo.proton.me',
    tier: 'TIER_2_MULTI_MODEL',
    category: 'Zero-Access Encrypted AI Chat',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Encrypted privacy-focused coding & utility assistant.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'notebook-node',
    name: 'Notebook Research Node',
    url: 'https://notebooklm.google.com',
    hostname: 'notebooklm.google.com',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Docs & Specification Synthesis',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Source-grounded technical documentation synthesis under 1-Mail.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'perplexity',
    name: 'Perplexity Web',
    url: 'https://www.perplexity.ai',
    hostname: 'www.perplexity.ai',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Real-Time Docs & Error Search',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Live web-grounded documentation & stack-trace lookup.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'meta-ai',
    name: 'Meta AI Web',
    url: 'https://www.meta.ai',
    hostname: 'www.meta.ai',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Llama Free Web Chat',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Free Llama web chat accessible without VPN.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'felo',
    name: 'Felo AI Search',
    url: 'https://felo.ai',
    hostname: 'felo.ai',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Technical Search & Synthesis',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Fast technical search and multilingual code explanations.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'brave-ask',
    name: 'Brave Ask AI',
    url: 'https://search.brave.com',
    hostname: 'search.brave.com',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Privacy Search & Code Answers',
    estimatedMaxHours: 6,
    safeSwitchHours: 4,
    cooldownHours: 2,
    notes: 'Free privacy-preserving technical answer engine.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'poe',
    name: 'Poe Free Quota',
    url: 'https://poe.com',
    hostname: 'poe.com',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Multi-Bot Daily Points Fallback',
    estimatedMaxHours: 3.5,
    safeSwitchHours: 1.5,
    cooldownHours: 3,
    notes: 'Daily point-based fallback across multiple coding bots.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'coze',
    name: 'Coze Bot Chat',
    url: 'https://www.coze.com',
    hostname: 'www.coze.com',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Custom Agent & Workflow Chat',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Free daily bot interaction quota.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'nvidia-nim',
    name: 'NVIDIA NIM Playground',
    url: 'https://build.nvidia.com',
    hostname: 'build.nvidia.com',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Hosted Open-Model Web Chat',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Free hosted open-weight coding models in web UI.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'cerebras',
    name: 'Cerebras Instant Chat',
    url: 'https://chat.cerebras.ai',
    hostname: 'chat.cerebras.ai',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Ultra-Fast Inference Chat',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'High-speed instant token generation for quick code iterations.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'groq-chat',
    name: 'Groq LPU Chat',
    url: 'https://chat.groq.com',
    hostname: 'chat.groq.com',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Fast LPU Open-Model Chat',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Rapid open-model coding fallback via Groq web UI.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'pi-ai',
    name: 'Pi Assistant',
    url: 'https://pi.ai',
    hostname: 'pi.ai',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Conversational Brainstorming & Logic',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Lightweight logic and problem breakdown assistant.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'monica-im',
    name: 'Monica Web Chat',
    url: 'https://monica.im',
    hostname: 'monica.im',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Multi-Model Web Workspace',
    estimatedMaxHours: 4,
    safeSwitchHours: 2,
    cooldownHours: 2,
    notes: 'Daily free quota multi-model assistant.',
    isCustom: false,
    enabled: true,
  },
  {
    id: 'deepai-chat',
    name: 'DeepAI Web Chat',
    url: 'https://deepai.org/chat',
    hostname: 'deepai.org',
    tier: 'TIER_3_RESEARCH_FALLBACK',
    category: 'Quick Text & Script Fallback',
    estimatedMaxHours: 5,
    safeSwitchHours: 3,
    cooldownHours: 2,
    notes: 'Zero-setup fallback web chat for quick utilities.',
    isCustom: false,
    enabled: true,
  },
];

export const STRICT_VERIFIED_URLS: ReadonlySet<string> = new Set(
  INITIAL_AI_NODES.map((node) => node.url)
);

export const STRICT_ALLOWED_HOSTNAMES: ReadonlySet<string> = new Set(
  INITIAL_AI_NODES.map((node) => node.hostname)
);

const IPV4_REGEX = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;

export function validateAndSanitizeAiUrl(rawInput: string): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return { valid: false, reason: 'URL cannot be empty.' };
  }
  if (trimmed.length > 512) {
    return { valid: false, reason: 'URL exceeds maximum allowed length (512 chars).' };
  }
  if (CONTROL_CHAR_REGEX.test(trimmed) || /\s/.test(trimmed)) {
    return { valid: false, reason: 'URL contains forbidden whitespace or control characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Malformed URL syntax. Must start with https://' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only strict https:// protocol is permitted.' };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { valid: false, reason: 'Embedded credentials in URL are blocked.' };
  }
  if (parsed.port !== '') {
    return { valid: false, reason: 'Non-standard ports are blocked.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname.length === 0 || hostname.startsWith('[') || IPV4_REGEX.test(hostname)) {
    return { valid: false, reason: 'Direct IP addresses are blocked.' };
  }

  const labels = hostname.split('.');
  const hasPunycode = labels.some((label) => label.startsWith('xn--'));
  if (hasPunycode) {
    return { valid: false, reason: 'Punycode/IDN homograph domains are blocked.' };
  }

  parsed.hash = '';
  const normalizedUrl =
    parsed.pathname === '/' && parsed.search === '' ? parsed.origin : parsed.toString();

  if (!STRICT_ALLOWED_HOSTNAMES.has(hostname) || !STRICT_VERIFIED_URLS.has(normalizedUrl)) {
    return {
      valid: false,
      reason: `URL "${normalizedUrl}" is locked out by the TRICK A4IF OPEN AI strict verified registry.`,
    };
  }

  return {
    valid: true,
    normalizedUrl,
    hostname,
  };
}

export function computeSafeSwitchHours(
  estimatedMaxHours: number,
  safetyBufferHours = 2
): number {
  if (!Number.isFinite(estimatedMaxHours) || estimatedMaxHours <= 0) {
    return 0.5;
  }
  const clampedMax = Math.min(24, Math.max(0.5, estimatedMaxHours));
  const clampedBuffer = Math.max(0.25, safetyBufferHours);
  if (clampedMax <= clampedBuffer) {
    return Math.max(0.25, Number((clampedMax * 0.6).toFixed(2)));
  }
  return Number((clampedMax - clampedBuffer).toFixed(2));
}

export const DEFAULT_ROUTER_SETTINGS: GlobalRouterSettings = {
  rotationMode: 'PRE_LIMIT_BUFFER',
  roundRobinIntervalMinutes: 60,
  preSwitchAlertSeconds: 10,
  dailyTargetHours: 16,
  soundAlertEnabled: true,
  autoCopyHandoffOnSwitch: true,
  masterGmailLabel: 'Master Coding Profile (1-Mail)',
};

export const DEFAULT_HANDOFF_CONTEXT: HandoffContext = {
  projectName: 'Active Software Project',
  activeFiles: 'src/App.tsx',
  currentTask: 'Implement core feature and verify TypeScript compilation.',
  errorLog: '',
  codeSnippet: '',
  updatedAtMs: 0,
};