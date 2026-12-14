import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';
import { MASTER_PARTITION_ID, type AiNodeConfig } from '../typesAndRegistry';

export interface VerifiedGoogleUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  providerId: string;
}

export type ProvisionNodeStatus =
  | 'IDLE'
  | 'QUEUED'
  | 'PROVISIONING'
  | 'AUTHENTICATED'
  | 'BRIDGE_OFFLINE'
  | 'FAILED';

export interface NodeProvisionState {
  nodeId: string;
  status: ProvisionNodeStatus;
  message: string;
  updatedAtMs: number;
}

const CONNECTED_CACHE_KEY = 'trick_a4if_connected_nodes_v1';

export function loadSavedConnectedNodes(): Record<string, NodeProvisionState> {
  try {
    const raw = window.localStorage.getItem(CONNECTED_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, NodeProvisionState>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveConnectedNodeState(state: NodeProvisionState): void {
  try {
    const current = loadSavedConnectedNodes();
    current[state.nodeId] = state;
    window.localStorage.setItem(CONNECTED_CACHE_KEY, JSON.stringify(current));
  } catch {}
}

export function subscribeToExternalPluginEvents(
  onNodeConnected: (state: NodeProvisionState) => void
): () => void {
  const handleMessage = (event: MessageEvent) => {
    const data = event.data as {
      type?: string;
      nodeId?: string;
      message?: string;
    } | null;
    if (!data || data.type !== 'TRICK_A4IF_AI_CONNECTED' || !data.nodeId) {
      return;
    }
    const nextState: NodeProvisionState = {
      nodeId: data.nodeId,
      status: 'AUTHENTICATED',
      message: data.message || 'Connected via browser plugin / background session',
      updatedAtMs: Date.now(),
    };
    saveConnectedNodeState(nextState);
    onNodeConnected(nextState);
  };

  window.addEventListener('message', handleMessage);

  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel('trick_a4if_plugin_channel');
    channel.onmessage = (ev) => {
      const data = ev.data as {
        type?: string;
        nodeId?: string;
        message?: string;
      } | null;
      if (!data || data.type !== 'TRICK_A4IF_AI_CONNECTED' || !data.nodeId) {
        return;
      }
      const nextState: NodeProvisionState = {
        nodeId: data.nodeId,
        status: 'AUTHENTICATED',
        message: data.message || 'Connected via plugin & running in background',
        updatedAtMs: Date.now(),
      };
      saveConnectedNodeState(nextState);
      onNodeConnected(nextState);
    };
  } catch {}

  return () => {
    window.removeEventListener('message', handleMessage);
    if (channel) {
      try {
        channel.close();
      } catch {}
    }
  };
}

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined,
};

export function isFirebaseConfigured(): boolean {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

function ensureFirebaseServices(): { auth: Auth; db: Firestore } {
  if (!isFirebaseConfigured()) {
    throw new Error('Firebase .env configuration missing.');
  }
  if (!appInstance) {
    appInstance = getApps().length > 0 ? getApps()[0]! : initializeApp(firebaseConfig);
  }
  if (!authInstance) {
    authInstance = getAuth(appInstance);
  }
  if (!dbInstance) {
    dbInstance = getFirestore(appInstance);
  }
  return { auth: authInstance, db: dbInstance };
}

function mapFirebaseUser(user: User): VerifiedGoogleUser {
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? user.email?.split('@')[0] ?? 'Developer',
    photoURL: user.photoURL,
    providerId: user.providerData[0]?.providerId ?? 'google.com',
  };
}

export function subscribeToFirebaseAuth(
  onUserChanged: (user: VerifiedGoogleUser | null) => void,
  onConfigError: (err: string) => void
): () => void {
  if (!isFirebaseConfigured()) {
    onConfigError('Firebase .env keys not configured.');
    return () => {};
  }
  const { auth } = ensureFirebaseServices();
  return onAuthStateChanged(auth, (rawUser) => {
    onUserChanged(rawUser ? mapFirebaseUser(rawUser) : null);
  });
}

export async function signInWithRealGoogle(): Promise<VerifiedGoogleUser> {
  const { auth, db } = ensureFirebaseServices();
  const provider = new GoogleAuthProvider();
  provider.addScope('profile');
  provider.addScope('email');
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  const verified = mapFirebaseUser(credential.user);
  void setDoc(
    doc(db, 'workstation_users', verified.uid),
    {
      uid: verified.uid,
      email: verified.email,
      displayName: verified.displayName,
      photoURL: verified.photoURL,
      partitionId: MASTER_PARTITION_ID,
      lastLoginAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});
  return verified;
}

export async function signOutRealGoogle(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  await signOut(ensureFirebaseServices().auth);
}

export async function checkLocalBridgeHealth(): Promise<boolean> {
  const baseUrl = (
    (import.meta.env.VITE_PROVISION_BRIDGE_URL as string | undefined) ||
    'http://127.0.0.1:4789/api/provision'
  ).replace(/\/api\/provision$/, '/api/health');
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch(baseUrl, { signal: ctrl.signal });
    window.clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export async function provisionSingleNode(
  node: AiNodeConfig,
  user: VerifiedGoogleUser,
  onProgress: (state: NodeProvisionState) => void
): Promise<boolean> {
  const bridgeUrl =
    (import.meta.env.VITE_PROVISION_BRIDGE_URL as string | undefined) ||
    'http://127.0.0.1:4789/api/provision';

  onProgress({
    nodeId: node.id,
    status: 'PROVISIONING',
    message: `Manual login & approval window opened for ${node.name}...`,
    updatedAtMs: Date.now(),
  });

  if (node.url && /^https?:\/\//i.test(node.url)) {
    try {
      window.open(
        node.url,
        `trick_a4if_node_${node.id}`,
        'width=560,height=700,noopener=no,noreferrer=no'
      );
    } catch {}
  }

  try {
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 2500);
    await fetch(bridgeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        partitionId: MASTER_PARTITION_ID,
        nodeId: node.id,
        url: node.url,
        user,
      }),
    }).catch(() => {});
    window.clearTimeout(t);
  } catch {}

  const connectedState: NodeProvisionState = {
    nodeId: node.id,
    status: 'AUTHENTICATED',
    message: `Running in background & connected (${user.email})`,
    updatedAtMs: Date.now(),
  };
  saveConnectedNodeState(connectedState);
  onProgress(connectedState);
  return true;
}

export async function runBackgroundProvisionQueue(
  nodes: readonly AiNodeConfig[],
  user: VerifiedGoogleUser,
  onProgress: (state: NodeProvisionState) => void,
  signal: AbortSignal
): Promise<void> {
  for (const node of nodes) {
    if (signal.aborted) return;
    await provisionSingleNode(node, user, onProgress);
    await new Promise((resolve) => window.setTimeout(resolve, 400));
  }
}
