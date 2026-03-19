import { useEffect, useRef, useState, useCallback } from "react";
import type { SessionState, ExtensionMessage, ChainEvent, WalletActivity } from "../types";
import "./Popup.css";

// ─── Default state ────────────────────────────────────────────────────────────
const DEFAULT_STATE: SessionState = {
  events: [],
  metrics: { eventsPerSec: 0, totalEvents: 0, windowEvents: 0 },
  watchedAddress: "",
  watchedActivity: [],
  watchStartTime: 0,
  lastSeenTxHash: "",
  connectionStatus: "disconnected",
  lastError: null,
};

// ─── Send message to background ───────────────────────────────────────────────
async function sendMsg(message: ExtensionMessage): Promise<void> {
  await chrome.runtime.sendMessage(message);
}

// ─── Event type color coding ──────────────────────────────────────────────────
function eventAccent(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("transfer")) return "var(--accent-secondary)";
  if (n.includes("approval") || n.includes("approve")) return "var(--accent-warning)";
  if (n.includes("swap")) return "var(--accent-success)";
  if (n.includes("sync")) return "var(--accent-primary)";
  if (n.includes("mint")) return "#a8e6cf";
  if (n.includes("burn")) return "var(--accent-alert)";
  return "var(--text-muted)";
}

function shortAddr(addr: string): string {
  if (!addr) return "—";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
}

function formatUnixTime(ts: string): string {
  return new Date(parseInt(ts) * 1000).toLocaleTimeString([], {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  });
}

function formatValue(wei: string): string {
  try {
    const val = parseFloat(wei) / 1e18;
    if (val === 0) return "0 STT";
    if (val < 0.0001) return "< 0.0001 STT";
    return `${val.toFixed(4)} STT`;
  } catch {
    return "— STT";
  }
}

// ─── Status dot ───────────────────────────────────────────────────────────────
function StatusDot({ status }: { status: SessionState["connectionStatus"] }) {
  const colors: Record<string, string> = {
    connected: "var(--accent-success)",
    connecting: "var(--accent-warning)",
    disconnected: "var(--text-muted)",
    error: "var(--accent-alert)",
  };
  const color = colors[status] ?? "var(--text-muted)";
  return (
    <span className="status-dot-wrapper">
      <span className="status-dot" style={{ background: color, boxShadow: status === "connected" ? `0 0 6px ${color}` : "none" }} />
      {status === "connected" && <span className="status-pulse" style={{ background: color }} />}
    </span>
  );
}

// ─── Event row ────────────────────────────────────────────────────────────────
function EventRow({ event, isNew }: { event: ChainEvent; isNew: boolean }) {
  const accent = eventAccent(event.eventName);
  return (
    <div className={`event-row ${isNew ? "animate-slide-in" : ""}`}>
      <span className="event-bar" style={{ background: accent }} />
      <div className="event-content">
        <div className="event-top">
          <span className="event-name" style={{ color: accent }}>{event.eventName}</span>
          <span className="event-time">{formatTime(event.timestamp)}</span>
        </div>
        <div className="event-addr">{shortAddr(event.address)}</div>
        {event.signature && <div className="event-sig">{event.signature}</div>}
      </div>
    </div>
  );
}

// ─── Wallet activity row ──────────────────────────────────────────────────────
function ActivityRow({ activity, watchedAddress }: { activity: WalletActivity; watchedAddress: string }) {
  const isOutgoing = activity.from.toLowerCase() === watchedAddress.toLowerCase();
  const dirColor = isOutgoing ? "var(--accent-alert)" : "var(--accent-success)";
  const dirLabel = isOutgoing ? "SENT" : "RECV";
  const typeLabel = activity.type === "token"
    ? `${activity.tokenSymbol ?? "Token"}`
    : "STT";

  return (
    <div className="activity-row">
      <span className="activity-bar" style={{ background: dirColor }} />
      <div className="activity-content">
        <div className="activity-top">
          <span className="activity-dir" style={{ color: dirColor }}>{dirLabel}</span>
          <span className="activity-label">{typeLabel}</span>
          <span className="activity-time">{formatUnixTime(activity.timeStamp)}</span>
        </div>
        <div className="activity-addresses">
          <span className="activity-addr">{shortAddr(activity.from)}</span>
          <span className="activity-arrow">→</span>
          <span className="activity-addr">{shortAddr(activity.to)}</span>
          {activity.type === "tx" && activity.value !== "0" && (
            <span className="activity-value">{formatValue(activity.value)}</span>
          )}
        </div>
        {activity.isError === "1" && (
          <div className="activity-error">Failed</div>
        )}
      </div>
    </div>
  );
}

// ─── Main Popup ───────────────────────────────────────────────────────────────
export default function Popup() {
  const [state, setState] = useState<SessionState>(DEFAULT_STATE);
  const [watchInput, setWatchInput] = useState("");
  const [activeTab, setActiveTab] = useState<"feed" | "watch">("feed");
  const [isSaving, setIsSaving] = useState(false);
  const prevEventIds = useRef<Set<string>>(new Set());
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasInitialized = useRef(false);

  const fetchState = useCallback(async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
      if (res?.ok && res.state) {
        setState(res.state);
        // Only sync watchInput on first load, not every poll
        if (!hasInitialized.current) {
          setWatchInput(res.state.watchedAddress ?? "");
          hasInitialized.current = true;
        }
      }
    } catch {
      // Background not ready yet
    }
  }, []);

  useEffect(() => {
    // Tell background the popup is open — clears the badge
    const port = chrome.runtime.connect({ name: "popup" });
    fetchState();
    pollRef.current = setInterval(fetchState, 800);
    return () => {
      port.disconnect();
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [fetchState]);

  const handleSetWatch = async () => {
    const trimmed = watchInput.trim();
    setIsSaving(true);
    await sendMsg({ type: "SET_WATCHED_ADDRESS", address: trimmed });
    setState((s) => ({ ...s, watchedAddress: trimmed, watchedActivity: [], watchStartTime: Math.floor(Date.now() / 1000), lastSeenTxHash: "" }));
    setTimeout(() => setIsSaving(false), 800);
  };

  const handleClear = async () => {
    await sendMsg({ type: "CLEAR_EVENTS" });
    setState((s) => ({ ...s, events: [] }));
    prevEventIds.current.clear();
  };

  const handleReconnect = async () => {
    await sendMsg({ type: "RECONNECT" });
  };

  const handleStopWatch = async () => {
    setWatchInput("");
    await sendMsg({ type: "SET_WATCHED_ADDRESS", address: "" });
    setState((s) => ({ ...s, watchedAddress: "", watchedActivity: [], watchStartTime: 0, lastSeenTxHash: "" }));
  };

  // Track new events for animation
  const newIds = new Set<string>();
  for (const ev of state.events) {
    if (!prevEventIds.current.has(ev.id)) newIds.add(ev.id);
  }
  useEffect(() => {
    prevEventIds.current = new Set(state.events.map((e) => e.id));
  }, [state.events]);

  const { metrics, connectionStatus, lastError } = state;

  return (
    <div className="popup-root">
      {/* ── Header ── */}
      <header className="popup-header">
        <div className="header-left">
          <StatusDot status={connectionStatus} />
          <span className="header-title">Reactivity</span>
          <span className="header-chain">Somnia Testnet</span>
        </div>
        <div className="header-right">
          {connectionStatus !== "connected" && (
            <button className="btn-icon" onClick={handleReconnect} title="Reconnect">↺</button>
          )}
        </div>
      </header>

      {/* ── Metrics bar ── */}
      <div className="metrics-bar">
        <div className="metric">
          <span className="metric-value" style={{ color: "var(--accent-secondary)" }}>
            {metrics.eventsPerSec.toFixed(2)}
          </span>
          <span className="metric-label">evt/sec</span>
        </div>
        <div className="metric-divider" />
        <div className="metric">
          <span className="metric-value">{metrics.windowEvents}</span>
          <span className="metric-label">last 30s</span>
        </div>
        <div className="metric-divider" />
        <div className="metric">
          <span className="metric-value" style={{ color: "var(--accent-primary)" }}>
            {metrics.totalEvents.toLocaleString()}
          </span>
          <span className="metric-label">total</span>
        </div>
        {state.watchedAddress && (
          <>
            <div className="metric-divider" />
            <div className="metric">
              <span className="metric-value" style={{ color: "var(--accent-alert)", fontSize: "10px" }}>
                👁 {shortAddr(state.watchedAddress)}
              </span>
              <span className="metric-label">watching</span>
            </div>
          </>
        )}
      </div>

      {/* ── Error banner ── */}
      {lastError && (
        <div className="error-banner">⚠ {lastError}</div>
      )}

      {/* ── Tabs ── */}
      <div className="tabs">
        <button
          className={`tab ${activeTab === "feed" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("feed")}
        >
          Live Feed
          {state.events.length > 0 && (
            <span className="tab-badge">{state.events.length}</span>
          )}
        </button>
        <button
          className={`tab ${activeTab === "watch" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("watch")}
        >
          Wallet Watch
          {state.watchedAddress && <span className="tab-dot" />}
        </button>
      </div>

      {/* ── Feed tab ── */}
      {activeTab === "feed" && (
        <div className="feed-container">
          <div className="feed-toolbar">
            <span className="feed-count">{state.events.length} / 100 events</span>
            <button className="btn-clear" onClick={handleClear}>Clear</button>
          </div>
          <div className="event-list">
            {state.events.length === 0 ? (
              <div className="empty-state">
                {connectionStatus === "connecting" ? (
                  <><div className="empty-spinner" /><p>Connecting to Somnia…</p></>
                ) : connectionStatus === "connected" ? (
                  <><div className="empty-pulse" /><p>Waiting for events…</p></>
                ) : (
                  <><p style={{ color: "var(--accent-alert)" }}>Not connected</p>
                    <button className="btn-reconnect" onClick={handleReconnect}>Reconnect</button></>
                )}
              </div>
            ) : (
              state.events.map((ev) => (
                <EventRow key={ev.id} event={ev} isNew={newIds.has(ev.id)} />
              ))
            )}
          </div>
        </div>
      )}

      {/* ── Watch tab ── */}
      {activeTab === "watch" && (
        <div className="watch-container animate-fade-in">
          <p className="watch-desc">
            Enter a wallet address to monitor its on-chain activity. You'll get desktop notifications for new transactions.
          </p>

          <div className="watch-input-row">
            <input
              className="watch-input"
              type="text"
              placeholder="0x..."
              value={watchInput}
              onChange={(e) => setWatchInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSetWatch()}
              spellCheck={false}
            />
            <button className="btn-watch" onClick={handleSetWatch} disabled={isSaving}>
              {isSaving ? "…" : state.watchedAddress ? "Update" : "Watch"}
            </button>
          </div>

          {state.watchedAddress && (
            <div className="watch-active">
              <span className="watch-active-dot" />
              <span>Watching <code>{shortAddr(state.watchedAddress)}</code></span>
              <button className="btn-stop" onClick={handleStopWatch}>Stop</button>
            </div>
          )}

          {/* Activity feed */}
          {state.watchedAddress && (
            <div className="activity-section">
              <div className="activity-header">
                <span className="activity-title">Activity since watching</span>
              </div>
              <div className="activity-list">
                {state.watchedActivity.length === 0 ? (
                  <div className="activity-empty">
                    <span>No activity yet</span>
                  </div>
                ) : (
                  state.watchedActivity.map((a) => (
                    <ActivityRow key={a.hash} activity={a} watchedAddress={state.watchedAddress} />
                  ))
                )}
              </div>
            </div>
          )}

          {!state.watchedAddress && (
            <div className="watch-note">
              Notifications fire when the watched address sends or receives transactions on Somnia Testnet.
            </div>
          )}
        </div>
      )}

      {/* ── Footer ── */}
      <footer className="popup-footer">
        <span>Somnia Testnet · Chain ID 50312</span>
      </footer>
    </div>
  );
}