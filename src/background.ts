import { Buffer } from "buffer";
globalThis.Buffer = Buffer;

import { SDK } from "@somnia-chain/reactivity";
import { createPublicClient, defineChain, webSocket } from "viem";
import { decodeTopic } from "./lib/topicDecoder";
import type {
  ChainEvent,
  SessionState,
  ExtensionMessage,
  ExtensionMessageResponse,
  WalletActivity,
  ExplorerTxResult,
  ExplorerTokenTxResult,
} from "./types";

// ─── Somnia Testnet chain config ──────────────────────────────────────────────
const somniaTestnet = defineChain({
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { decimals: 18, name: "STT", symbol: "STT" },
  rpcUrls: {
    default: {
      http: ["https://dream-rpc.somnia.network"],
      webSocket: ["wss://api.infra.testnet.somnia.network/ws"],
    },
  },
});

// ─── Constants ────────────────────────────────────────────────────────────────
const MAX_EVENTS = 100;
const RATE_WINDOW_MS = 30_000;
const STORAGE_KEY = "reactivity_state";
const KEEPALIVE_ALARM = "keepalive";
const WALLET_POLL_ALARM = "wallet_poll";
const EXPLORER_BASE = "https://somnia.w3us.site/api";

// ─── Rolling window for rate calc ────────────────────────────────────────────
const eventTimestamps: number[] = [];

// ─── Default state ────────────────────────────────────────────────────────────
const defaultState: SessionState = {
  events: [],
  metrics: { eventsPerSec: 0, totalEvents: 0, windowEvents: 0 },
  watchedAddress: "",
  watchedActivity: [],
  watchStartTime: 0,
  lastSeenTxHash: "",
  connectionStatus: "disconnected",
  lastError: null,
};

// ─── Storage helpers ──────────────────────────────────────────────────────────
async function getState(): Promise<SessionState> {
  try {
    const result = await chrome.storage.session.get(STORAGE_KEY);
    return (result[STORAGE_KEY] as SessionState) ?? defaultState;
  } catch {
    return defaultState;
  }
}

async function setState(partial: Partial<SessionState>): Promise<void> {
  const current = await getState();
  await chrome.storage.session.set({
    [STORAGE_KEY]: { ...current, ...partial },
  });
}

// ─── Rate metrics ─────────────────────────────────────────────────────────────
function updateMetrics(totalEvents: number): {
  eventsPerSec: number;
  windowEvents: number;
} {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  eventTimestamps.push(now);
  while (eventTimestamps.length > 0 && eventTimestamps[0] < cutoff) {
    eventTimestamps.shift();
  }
  const windowEvents = eventTimestamps.length;
  const eventsPerSec = parseFloat(
    (windowEvents / (RATE_WINDOW_MS / 1000)).toFixed(2)
  );
  return { eventsPerSec, windowEvents };
}

// ─── Explorer API: fetch recent txs for address ───────────────────────────────
async function fetchWalletActivity(address: string): Promise<WalletActivity[]> {
  const activities: WalletActivity[] = [];

  try {
    // Fetch normal transactions
    const txRes = await fetch(
      `${EXPLORER_BASE}?module=account&action=txlist&address=${address}&sort=desc&page=1&offset=5`
    );
    if (txRes.ok) {
      const txData: ExplorerTxResult = await txRes.json();
      if (txData.status === "1" && Array.isArray(txData.result)) {
        for (const tx of txData.result) {
          activities.push({
            hash: tx.hash,
            from: tx.from,
            to: tx.to,
            value: tx.value,
            timeStamp: tx.timeStamp,
            isError: tx.isError,
            type: "tx",
          });
        }
      }
    }
  } catch {
    // Silently continue to token tx fetch
  }

  try {
    // Fetch token transfers
    const tokenRes = await fetch(
      `${EXPLORER_BASE}?module=account&action=tokentx&address=${address}&sort=desc&page=1&offset=5`
    );
    if (tokenRes.ok) {
      const tokenData: ExplorerTokenTxResult = await tokenRes.json();
      if (tokenData.status === "1" && Array.isArray(tokenData.result)) {
        for (const tx of tokenData.result) {
          activities.push({
            hash: tx.hash,
            from: tx.from,
            to: tx.to,
            value: tx.value,
            timeStamp: tx.timeStamp,
            isError: "0",
            type: "token",
            tokenName: tx.tokenName,
            tokenSymbol: tx.tokenSymbol,
          });
        }
      }
    }
  } catch {
    // Silently continue
  }

  // Sort by timestamp descending and deduplicate by hash
  const seen = new Set<string>();
  return activities
    .filter((a) => {
      if (seen.has(a.hash)) return false;
      seen.add(a.hash);
      return true;
    })
    .sort((a, b) => parseInt(b.timeStamp) - parseInt(a.timeStamp))
    .slice(0, 10);
}

// ─── Poll wallet and notify on new activity ───────────────────────────────────
async function pollWallet(): Promise<void> {
  const state = await getState();
  if (!state.watchedAddress) return;

  const activity = await fetchWalletActivity(state.watchedAddress);
  if (activity.length === 0) return;

  // Only keep txs that happened after watch started
  const filtered = activity.filter(
    (a) => parseInt(a.timeStamp) >= state.watchStartTime
  );

  const latestHash = filtered.length > 0 ? filtered[0].hash : state.lastSeenTxHash;

  // Find new txs since last seen hash
  const newTxs: WalletActivity[] = [];
  if (!state.lastSeenTxHash) {
    // First poll with activity — treat all filtered as new
    newTxs.push(...filtered);
  } else {
    for (const tx of filtered) {
      if (tx.hash === state.lastSeenTxHash) break;
      newTxs.push(tx);
    }
  }

  // Notify for new txs (cap at 3 to avoid spam)
  for (const tx of newTxs.slice(0, 3)) {
    const addr = state.watchedAddress;
    const short = `${addr.slice(0, 6)}…${addr.slice(-4)}`;
    const direction = tx.from.toLowerCase() === addr.toLowerCase() ? "Sent" : "Received";
    const label = tx.type === "token"
      ? `${direction} ${tx.tokenSymbol ?? "token"}`
      : `${direction} STT`;

    chrome.notifications.create(`notif-${tx.hash}`, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon48.png"),
      title: `Reactivity: Activity on ${short}`,
      message: label,
      priority: 2,
    });
  }

  // Flash badge on icon for new txs
  if (newTxs.length > 0) {
    chrome.action.setBadgeText({ text: newTxs.length > 9 ? "9+" : String(newTxs.length) });
    chrome.action.setBadgeBackgroundColor({ color: "#FF6B6B" });
  }

  await setState({
    watchedActivity: filtered,
    lastSeenTxHash: latestHash,
  });
}

// ─── Active subscription handle ───────────────────────────────────────────────
let currentSubscription: { unsubscribe: () => void } | null = null;

// ─── Connect via Somnia Reactivity SDK ───────────────────────────────────────
async function connect(): Promise<void> {
  if (currentSubscription) {
    try { currentSubscription.unsubscribe(); } catch { /* ignore */ }
    currentSubscription = null;
  }

  await setState({ connectionStatus: "connecting", lastError: null });

  try {
    const publicClient = createPublicClient({
      chain: somniaTestnet,
      transport: webSocket("wss://api.infra.testnet.somnia.network/ws"),
    });

    const sdk = new SDK({ public: publicClient });

    const result = await sdk.subscribe({
      ethCalls: [],
      onData: async (data: {
        result: {
          address: string;
          topics: string[];
          data: string;
          simulationResults: unknown[];
        };
      }) => {
        const raw = data.result;
        const topicHash = raw.topics?.[0] ?? "";
        const { eventName, signature } = await decodeTopic(topicHash);

        const event: ChainEvent = {
          id: `${raw.address}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          address: raw.address,
          topics: raw.topics,
          data: raw.data,
          eventName,
          signature,
        };

        const state = await getState();
        const events = [event, ...state.events].slice(0, MAX_EVENTS);
        const totalEvents = state.metrics.totalEvents + 1;
        const { eventsPerSec, windowEvents } = updateMetrics(totalEvents);

        await setState({
          events,
          metrics: { eventsPerSec, totalEvents, windowEvents },
        });
      },
    });

    if (result instanceof Error) throw result;

    currentSubscription = result;
    await setState({ connectionStatus: "connected" });
    console.log("[Reactivity] Connected to Somnia Testnet");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[Reactivity] Connection failed:", message);
    await setState({ connectionStatus: "error", lastError: message });
    setTimeout(connect, 5000);
  }
}

// ─── Alarms ───────────────────────────────────────────────────────────────────
chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.4 });
chrome.alarms.create(WALLET_POLL_ALARM, { periodInMinutes: 0.17 }); // ~10 seconds

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    getState().then((state) => {
      if (
        state.connectionStatus === "disconnected" ||
        state.connectionStatus === "error"
      ) {
        connect();
      }
    });
  }

  if (alarm.name === WALLET_POLL_ALARM) {
    pollWallet();
  }
});

// ─── Message handler ──────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener(
  (
    message: ExtensionMessage,
    _sender,
    sendResponse: (response: ExtensionMessageResponse) => void
  ) => {
    (async () => {
      try {
        switch (message.type) {
          case "GET_STATE": {
            const state = await getState();
            sendResponse({ ok: true, state });
            break;
          }
          case "SET_WATCHED_ADDRESS": {
            await setState({
              watchedAddress: message.address,
              watchedActivity: [],
              watchStartTime: message.address ? Math.floor(Date.now() / 1000) - 5 : 0,
              lastSeenTxHash: "",
            });
            if (message.address) await pollWallet();
            sendResponse({ ok: true });
            break;
          }
          case "CLEAR_EVENTS": {
            await setState({ events: [] });
            sendResponse({ ok: true });
            break;
          }
          case "RECONNECT": {
            await connect();
            sendResponse({ ok: true });
            break;
          }
          default:
            sendResponse({ ok: false, error: "Unknown message type" });
        }
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        sendResponse({ ok: false, error });
      }
    })();
    return true;
  }
);

// ─── Clear badge when popup is opened ────────────────────────────────────────
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "popup") {
    chrome.action.setBadgeText({ text: "" });
  }
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
connect();