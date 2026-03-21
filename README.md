# Reactivity Extension

*Live On-Chain Intelligence for Somnia Testnet — Right in Your Browser*

![Cover Image](https://i.ibb.co/9Hjtm8Zz/a7a65cc8-d632-4169-a963-090f35494d1a.png)

## 🚀 Overview

**Reactivity Extension** is a Chrome extension that streams live blockchain events from the Somnia Testnet directly into your browser toolbar. Powered entirely by the **Somnia Reactivity SDK** — no polling, no delays, just raw on-chain data the moment it happens.

This isn't a block explorer. It's a persistent background listener that watches the chain 24/7, decodes every event, tracks wallet activity, and alerts you the moment something happens — even when the popup is closed.

## Download

Check the [releases page](https://github.com/emmzy-xyz/reactivity-extension/releases) to download the latest zip file.

## 🎮 Core Features

### Live Event Stream

- Persistent WebSocket connection via Somnia Reactivity SDK — survives popup close/reopen
- Events stream in real time directly from the Somnia Testnet
- Feed capped at 100 entries, newest at the top
- Color-coded by event type (Transfer, Approval, Swap, Mint, Burn)

### Event Decoder

- Decodes topic hashes into human-readable event signatures
- Hardcoded lookup for common ERC-20 / ERC-721 events — instant, no API call
- Falls back to 4byte.directory for unknown hashes
- Each hash fetched exactly once per session, cached in memory

### Event Rate Metrics

- Live events/sec calculated over a 30-second rolling window
- Total event count since the extension started
- Window event count for quick bursts

### Wallet Watcher

- Enter any wallet address to monitor its on-chain activity
- Polls the Somnia Explorer API every ~60 seconds for new transactions
- Only shows activity that occurred **after** you started watching
- Detects both STT transfers and token transfers
- Shows direction (SENT / RECV), addresses, value, and timestamp

### Smart Alerts

- Desktop notification fires when new activity is detected on the watched address
- Extension icon badge shows unread activity count
- Badge persists until you open the popup — clears automatically on open

## Demo

![Demo Video](https://i.ibb.co/KxH9BgJd/ezgif-264f193cfd7c624b.gif)

## 🧠 How Somnia Reactivity Powers This

The entire event stream runs through a single persistent subscription in the background service worker:

```ts
const sdk = new SDK({ public: publicClient });

const result = await sdk.subscribe({
  ethCalls: [],
  onData: async (data) => {
    // every on-chain event arrives here in real time
  },
});
```

The service worker stays alive via Chrome alarms even when the popup is closed — meaning you never miss an event. State is shared between the background and popup via `chrome.storage.session`.

## 📦 Tech Stack

| Layer | Technology |
|---|---|
| Extension | Chrome MV3, Vite + vite-plugin-web-extension |
| Frontend | React + TypeScript, Tailwind CSS v4 |
| Blockchain | Somnia Testnet (Reactivity SDK + viem) |
| State | chrome.storage.session |
| Event Decoding | Hardcoded map + 4byte.directory API |
| Wallet Tracking | Somnia BlockScout Explorer API |
| Styling | Custom Somnia Dream Signal theme |

## 🔧 Setup & Installation

### Prerequisites

- Node.js 18+
- pnpm
- Google Chrome

### Installation

```bash
# Clone the repository
git clone https://github.com/emmzywealth/reactivity-extension.git
cd reactivity-extension

# Install dependencies
pnpm install
```

### Build & Load

```bash
# Start dev build with watch mode
pnpm dev
```

Then in Chrome:

1. Go to `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** → select the `dist/` folder
4. Click the extension icon in your toolbar

### Production Build

```bash
pnpm build
```

## 🛠 Project Structure

```bash
src/
├── background.ts          # Service worker — SDK connection, polling, notifications
├── popup.tsx              # React entry point
├── popup.html             # Popup shell with font imports
├── popup.css              # Global styles + Somnia theme variables
├── manifest.json          # Chrome MV3 manifest
├── types.ts               # Shared TypeScript types
├── lib/
│   └── topicDecoder.ts    # Topic hash → signature resolution + 4byte cache
└── pages/
    ├── Popup.tsx          # Main UI — feed, metrics, wallet watcher
    └── Popup.css          # Component styles
```

## 🎯 Problem & Solution

**Problem:** Blockchain explorers are reactive — you search for what already happened. There's no persistent, always-on tool that watches the Somnia chain in the background and alerts you when something relevant happens.

**Solution:** Reactivity Extension lives in your browser toolbar. It connects once, streams forever, decodes every event, and watches any wallet address you care about — alerting you with a badge and desktop notification the moment new activity is detected. No tab needed. No polling. No stale data.

## ✅ What's Next

1. Multi-address watcher — monitor several wallets simultaneously
2. Topic filter — subscribe only to specific event types
3. Contract inspector — watch all events from a specific contract address
4. Custom alert rules — notify only on transfers above a certain value
5. Mainnet support when Somnia goes live

## 🧑‍💻 Contributors

- **Emmanuel Lawal** — Extension architecture, Reactivity integration, UI design
- **Claude** — Code logic, styling, debugging

---

Built for the Somnia Reactivity Hackathon. Every event you see is a live signal from the chain. No polling. No faking it.
