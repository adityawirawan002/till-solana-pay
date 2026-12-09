# TILL — *Price in your local currency. Get paid in USDC. Customers pay with any Solana token.*

**Multi-Currency Solana Pay Checkout, Plain-English Liquidity Safety & Solana Actions (Blinks)**  
Built for the **Superteam Earn — Long Tail: Consumer Apps with CoinGecko Data** hackathon.

- **Live App (Live CoinGecko Pro + Solana RPC):** https://till-pay.moni-craft.workers.dev/?mode=live
- **Live App (Zero-Key Deterministic Demo):** https://till-pay.moni-craft.workers.dev/?mode=demo
- **Product Walkthrough Video (<=3 min):** https://till-pay.moni-craft.workers.dev/video
- **Solana Actions / Blink Discovery:** https://till-pay.moni-craft.workers.dev/actions.json
- **Source Repository:** https://github.com/adityawirawan002/till-solana-pay

---

## Why TILL exists

A café in Kuala Lumpur prices two flat whites at **MYR 34.50**. A bakery in Lisbon prices pastries at **EUR 12.50**. A coffee roaster in Manila prices beans at **PHP 480**. They want to settle in **USDC** without touching exchange-rate calculators, and their customers want to tap **whatever Solana token is already in their wallet** (`USDC`, `SOL`, `JUP`, `BONK`, `PYTH`, `WIF`, or any pasted Solana mint) without worrying about getting burned by a thin pool.

TILL hides every piece of crypto jargon behind a sunlit, everyday checkout:

1. **Zero-jargon Customer Checkout** — Shows the merchant's local price (`MYR 34.50`), exact customer token amount (`0.1387 SOL`), and exact merchant settlement (`$8.29 USDC`) across **9 currencies** (`USD`, `EUR`, `GBP`, `CAD`, `AUD`, `MYR`, `NGN`, `PHP`, `JPY`).
2. **Plain-English Payment Safety Check** — Uses live CoinGecko onchain pool depth to classify every payment token before the customer pays:
   - **Safe to pay** (green): direct USDC or deep pool liquidity (`>= $250k`, est. swap cost `<= 0.5%`).
   - **Smaller market** (amber): moderate depth (`$25k–$250k`) or `0.5%–2%` est. cost, with plain-English advice (*"USDC or SOL gives the most predictable price"*).
   - **Avoid / thin market** (crimson): `< $25k` depth or `> 2%` est. cost — explicitly recommends switching to USDC or SOL.
3. **Merchant Counter (Create Link & Blink)** — Any merchant enters a business name, item, local price, currency, and **merchant USDC wallet** to immediately generate a scannable **QR code** (pure zero-dependency SVG QR generator), shareable checkout link, and **Solana Action / Blink URL** (`solana-action:...`). Custom recipients are validated as base58 32-byte Solana public keys.
4. **Collapsible Transparency ("How we calculated this")** — Keeps newcomers free of clutter while letting anyone inspect the exact CoinGecko FX rate, token price, pool depth, best DEX pool, and Solana slot.

---

## Screenshots

| Everyday Checkout (`Kopi & Co. · MYR 34.50 · SOL`) | Multi-Currency Safety Check & Transparency (`EUR 12.50 · BONK`) |
|---|---|
| ![Desktop Checkout](docs/screenshots/01-checkout-desktop.png) | ![Multi-Currency & Safety](docs/screenshots/02-multicurrency-token.png) |

| Merchant Counter (`PHP 480 · Instant Link, QR & Blink`) | Zero-Overflow Mobile Checkout (`390×844`) |
|---|---|
| ![Merchant Counter](docs/screenshots/03-merchant-counter.png) | ![Mobile Checkout](docs/screenshots/04-mobile-checkout.png) |

---

## How CoinGecko API is used

CoinGecko Pro powers both sides of every checkout quote:

| Endpoint | Role in TILL |
|---|---|
| `GET /simple/price?ids=usd-coin,solana,jupiter-exchange-solana,bonk,pyth-network,dogwifcoin&vs_currencies=usd,eur,gbp,cad,aud,myr,ngn,php,jpy` | Converts any merchant's local currency (`MYR`, `EUR`, `PHP`, `NGN`, `GBP`, `CAD`, `AUD`, `JPY`, `USD`) into exact USDC settlement and live customer token amounts in a single batched call. |
| `GET /onchain/networks/solana/tokens/{mint}/pools?include=dex` | Reads top Solana DEX pool reserves (`reserve_in_usd`) and venue labels (Orca, Raydium, Meteora) to estimate plain-English swap cost in cents and classify each token as **Safe to pay**, **Smaller market**, or **Thin market** before checkout. |
| `GET /onchain/networks/solana/tokens/{mint}` | Powers the **"Paste any Solana token"** input (`/api/token-check`) so customers can safely check unfamiliar mints before paying. |

---

## How Solana is used

1. **Solana Pay URIs & Pure SVG QR Codes (`src/lib/qr.mjs`, `src/lib/actions.mjs`):** Generates standards-compliant `solana:<merchant>?amount=...&spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&label=...&message=...&memo=...` URIs rendered as scannable SVG QR codes (with Phantom & Solflare deep links).
2. **Solana Actions & Blinks (`GET /actions.json`, `GET/POST /api/actions/pay`):** Implements the Solana Actions spec with `X-Action-Version: 2.1.3`, `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`, CORS preflight headers, and **real unsigned Solana transactions** in live mode. USDC payments are built as SPL Token transfers; other tokens route through the Jupiter Lite Swap API into the merchant's USDC token account. Every transaction gets a fresh mainnet blockhash from a 3-RPC failover set (`api.mainnet-beta.solana.com`, `solana.api.pocket.network`, `solana-rpc.publicnode.com`) and is returned as base64 for the wallet to sign — **TILL never requests, receives, or stores private keys**. Demo mode remains a deterministic preview.
3. **Live Solana Mainnet RPC (`getSlot`, `getLatestBlockhash`, `getTokenAccountsByOwner`):** Stamps every quote and checkout receipt with the live Solana mainnet slot, resolves the recipient's USDC token account, and attaches a direct Solana Explorer verification link.

---

## Quickstart (Run & Test Locally in <15s)

Requires **Node.js 22+**. **Zero runtime npm dependencies** — no `npm install` needed.

```bash
git clone https://github.com/adityawirawan002/till-solana-pay.git
cd till-solana-pay

# 1. Run all 38 unit, QR, multi-fiat, live-transaction, provenance, arbitrary-mint, XSS, and Worker bundle tests
npm test

# 2. Start local server (zero keys needed in demo mode)
npm start
# -> http://127.0.0.1:8787

# 3. Optional: enable live CoinGecko Pro + Solana RPC mode
cp .env.example .env
COINGECKO_API_KEY=your_key npm start
# -> http://127.0.0.1:8787/?mode=live

# 4. Build single-file Cloudflare Worker bundle (dist/worker.mjs)
npm run build:worker
```

---

## Attribution & License

- **Data provided by CoinGecko**
- **On-chain data provided by GeckoTerminal**
- Licensed under the [MIT License](LICENSE). Non-custodial checkout; TILL never holds funds or private keys.
