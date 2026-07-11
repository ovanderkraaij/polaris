import { ref, shallowRef } from 'vue';
import _ from 'lodash';
import type { CollabAppliedOp, CollabOp, CollabPresence, CollabWelcome } from '@/composables/collab/types';
import { applyCollabOpToDocument } from '@/composables/collab/applyCollabOp';

export type CollabDocument = {
    releases: unknown[];
    resourcePlans: unknown[];
    teams: unknown[];
    resources: unknown[];
    productManagers: unknown[];
    labels: { items: unknown[]; lastUpdate: string | Date };
};

type ApplyStateFn = (doc: CollabDocument) => void;
type ShouldApplyRemoteFn = () => boolean;

let ws: WebSocket | null = null;
let clientSeq = 0;
let applyStateFn: ApplyStateFn | null = null;
let shouldApplyRemoteFn: ShouldApplyRemoteFn | null = null;
let pendingRemoteBatch: CollabAppliedOp[] = [];
let rafScheduled = false;
let intentionalClose = false;
let lastUsername = '';
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

const RECONNECT_BASE_MS = 2000;
const RECONNECT_MAX_MS = 30000;

export const collabConnected = ref(false);
export const collabRev = ref(0);
export const collabPresence = ref<CollabPresence[]>([]);
export const collabLastError = ref<string | null>(null);

const documentMirror = shallowRef<CollabDocument | null>(null);

function wsUrl(username: string, sinceRev: number) {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const host = window.location.host;
    const params = new URLSearchParams({ username, sinceRev: String(sinceRev) });
    return `${proto}://${host}/api/collab/ws?${params}`;
}

function canApplyRemote() {
    return shouldApplyRemoteFn?.() !== false;
}

function scheduleRemoteFlush() {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
        rafScheduled = false;
        const batch = pendingRemoteBatch.splice(0);
        if (!batch.length || !documentMirror.value || !applyStateFn || !canApplyRemote()) return;

        const doc = _.cloneDeep(documentMirror.value) as CollabDocument;
        for (const msg of batch) {
            applyCollabOpToDocument(doc, msg.op);
            if (msg.rev > collabRev.value) collabRev.value = msg.rev;
        }
        documentMirror.value = doc;
        applyStateFn(doc);
    });
}

function handleRemoteOp(msg: CollabAppliedOp) {
    if (!canApplyRemote()) return;
    pendingRemoteBatch.push(msg);
    scheduleRemoteFlush();
}

async function fetchFullSnapshot() {
    const res = await fetch('/api/collab/snapshot');
    if (!res.ok) return;
    const body = (await res.json()) as { state?: CollabDocument; rev?: number };
    if (body.state) applySnapshot(body.state, Number(body.rev) || 0);
}

function applyWelcome(welcome: CollabWelcome) {
    if (!canApplyRemote()) return;

    const serverRev = welcome.rev;
    const clientWasAhead = collabRev.value > serverRev;
    const ops = welcome.ops || [];

    if (welcome.state) {
        documentMirror.value = welcome.state as CollabDocument;
        applyStateFn?.(documentMirror.value);
    } else if (documentMirror.value && !clientWasAhead && ops.length) {
        const doc = _.cloneDeep(documentMirror.value) as CollabDocument;
        for (const entry of ops) {
            applyCollabOpToDocument(doc, entry.op);
        }
        documentMirror.value = doc;
        applyStateFn?.(doc);
    } else if (!welcome.state && (clientWasAhead || !documentMirror.value)) {
        // Server reset, first connect, or client ahead of server — load full state.
        void fetchFullSnapshot();
    }
    collabRev.value = serverRev;
    collabPresence.value = welcome.presence || [];
}

function applySnapshot(state: CollabDocument, rev: number) {
    if (!canApplyRemote()) return;
    documentMirror.value = _.cloneDeep(state);
    collabRev.value = rev;
    applyStateFn?.(documentMirror.value);
}

function clearReconnectTimer() {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
}

function scheduleReconnect() {
    if (intentionalClose || !lastUsername || !applyStateFn) return;
    clearReconnectTimer();
    const delay = Math.min(
        RECONNECT_MAX_MS,
        RECONNECT_BASE_MS * Math.pow(1.5, reconnectAttempt) + Math.random() * 500,
    );
    reconnectTimer = setTimeout(() => {
        reconnectAttempt += 1;
        openSocket(lastUsername);
    }, delay);
}

function attachSocketHandlers(socket: WebSocket) {
    socket.addEventListener('open', () => {
        collabConnected.value = true;
        collabLastError.value = null;
        reconnectAttempt = 0;
    });

    socket.addEventListener('message', (ev) => {
        let msg: Record<string, unknown>;
        try {
            msg = JSON.parse(String(ev.data));
        } catch {
            return;
        }

        if (msg.type === 'welcome') {
            applyWelcome(msg as CollabWelcome);
            return;
        }
        if (msg.type === 'op') {
            handleRemoteOp(msg as CollabAppliedOp);
            return;
        }
        if (msg.type === 'snapshot' && msg.state) {
            applySnapshot(msg.state as CollabDocument, Number(msg.rev) || collabRev.value);
            return;
        }
        if (msg.type === 'presence') {
            collabPresence.value = (msg.presence as CollabPresence[]) || [];
            return;
        }
        if (msg.type === 'error') {
            collabLastError.value = String(msg.message || 'Collab error');
        }
    });

    socket.addEventListener('close', () => {
        collabConnected.value = false;
        ws = null;
        if (!intentionalClose) {
            collabLastError.value = 'Connection lost — reconnecting…';
            scheduleReconnect();
        }
    });

    socket.addEventListener('error', () => {
        collabLastError.value = 'WebSocket connection error';
    });
}

function openSocket(username: string) {
    if (ws) {
        ws.close();
        ws = null;
    }
    const socket = new WebSocket(wsUrl(username, collabRev.value));
    ws = socket;
    attachSocketHandlers(socket);
}

export function isCollabEnabledForVersion(version: string | undefined) {
    return version === 'roadmaps';
}

export function connectCollab(
    username: string,
    onApplyState: ApplyStateFn,
    opts?: { shouldApplyRemote?: ShouldApplyRemoteFn },
) {
    intentionalClose = false;
    lastUsername = username;
    applyStateFn = onApplyState;
    shouldApplyRemoteFn = opts?.shouldApplyRemote ?? null;
    clearReconnectTimer();
    openSocket(username);

    return () => disconnectCollab();
}

export function disconnectCollab() {
    intentionalClose = true;
    clearReconnectTimer();
    if (ws) {
        ws.close();
        ws = null;
    }
    collabConnected.value = false;
    collabRev.value = 0;
    documentMirror.value = null;
}

export function dispatchCollabOp(op: CollabOp, opts?: { optimistic?: boolean }) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
        collabLastError.value = 'Not connected to collaboration server';
        return;
    }

    const optimistic = opts?.optimistic !== false;
    if (optimistic && documentMirror.value) {
        const doc = _.cloneDeep(documentMirror.value) as CollabDocument;
        applyCollabOpToDocument(doc, op);
        documentMirror.value = doc;
        applyStateFn?.(doc);
    }

    const clientSeqId = ++clientSeq;
    ws.send(JSON.stringify({ type: 'op', op, clientSeq: clientSeqId }));
}

export function sendCollabPresence(
    presence: Omit<CollabPresence, 'username' | 'clientId'> & { clearCursor?: boolean },
) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'presence', ...presence }));
}

export function syncDocumentMirror(doc: CollabDocument) {
    documentMirror.value = _.cloneDeep(doc);
}

/** After admin overwrites roadmaps.json (e.g. save scenario to Master). */
export async function requestCollabSnapshotReload(): Promise<void> {
    try {
        const res = await fetch('/api/collab/snapshot/reload-from-file', { method: 'POST' });
        if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            throw new Error((body as { error?: string }).error || `HTTP ${res.status}`);
        }
    } catch (err) {
        collabLastError.value = err instanceof Error ? err.message : 'Snapshot reload failed';
    }
}
