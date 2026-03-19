// ─── Raw event from Somnia Reactivity SDK ────────────────────────────────────
export interface RawChainEvent {
  address: string;
  topics: string[];
  data: string;
  simulationResults: unknown[];
}

// ─── Processed event stored in session storage ───────────────────────────────
export interface ChainEvent {
  id: string;
  timestamp: number;
  address: string;
  topics: string[];
  data: string;
  eventName: string;
  signature: string | null;
}

// ─── Rate metrics ─────────────────────────────────────────────────────────────
export interface RateMetrics {
  eventsPerSec: number;
  totalEvents: number;
  windowEvents: number;
}

// ─── Wallet activity from explorer API ───────────────────────────────────────
export interface WalletActivity {
  hash: string;
  from: string;
  to: string;
  value: string;
  timeStamp: string;
  isError: string;
  type: "tx" | "token";
  tokenName?: string;
  tokenSymbol?: string;
}

// ─── Session storage schema ───────────────────────────────────────────────────
export interface SessionState {
  events: ChainEvent[];
  metrics: RateMetrics;
  watchedAddress: string;
  watchedActivity: WalletActivity[];   // activity since watchStartTime
  watchStartTime: number;              // unix seconds when watching started
  lastSeenTxHash: string;
  connectionStatus: "connecting" | "connected" | "disconnected" | "error";
  lastError: string | null;
}

// ─── Messages between popup ↔ background ─────────────────────────────────────
export type ExtensionMessage =
  | { type: "GET_STATE" }
  | { type: "SET_WATCHED_ADDRESS"; address: string }
  | { type: "CLEAR_EVENTS" }
  | { type: "RECONNECT" };

export type ExtensionMessageResponse =
  | { ok: true; state: SessionState }
  | { ok: true }
  | { ok: false; error: string };

// ─── 4byte.directory API ──────────────────────────────────────────────────────
export interface FourByteResult {
  results: Array<{
    id: number;
    text_signature: string;
    hex_signature: string;
  }>;
}

// ─── Somnia Explorer API ──────────────────────────────────────────────────────
export interface ExplorerTxResult {
  status: string;
  message: string;
  result: Array<{
    hash: string;
    from: string;
    to: string;
    value: string;
    timeStamp: string;
    isError: string;
  }>;
}

export interface ExplorerTokenTxResult {
  status: string;
  message: string;
  result: Array<{
    hash: string;
    from: string;
    to: string;
    value: string;
    timeStamp: string;
    tokenName: string;
    tokenSymbol: string;
  }>;
}