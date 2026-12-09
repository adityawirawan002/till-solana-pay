// Server-rendered consumer checkout UI. No client framework, no external assets.
import { qrSvg } from './qr.mjs';
import { FIATS, TOKENS, PRESETS, FIAT_BY_CODE, TOKEN_BY_SYMBOL } from './tokens.mjs';
import { solanaPayUri, blinkUrl } from './actions.mjs';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const money = (n, d = 2) =>
  Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

function tokenMark(token) {
  return `<span class="token-mark tone-${esc(token.tone)}" aria-hidden="true">${esc(token.symbol.slice(0, 1))}</span>`;
}

function safetyIcon(tier) {
  if (tier === 'safe') {
    return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><path d="M12 3.2 19 6v5.1c0 4.3-2.8 7.6-7 9.7-4.2-2.1-7-5.4-7-9.7V6l7-2.8Z" stroke="currentColor" stroke-width="1.6"/><path d="m8.6 12.1 2.2 2.2 4.6-4.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (tier === 'caution') {
    return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><path d="M12 4.2 21 20H3L12 4.2Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9.4v4.8M12 17.1v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.6" stroke="currentColor" stroke-width="1.6"/><path d="M8.7 8.7l6.6 6.6M15.3 8.7l-6.6 6.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
}

function header({ mode }) {
  return `<header class="topbar">
  <a class="brand" href="/" aria-label="TILL home">
    <svg class="brand-mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <rect x="3" y="6" width="26" height="21" rx="5" fill="none" stroke="currentColor" stroke-width="2"/>
      <path d="M3 13h26" stroke="currentColor" stroke-width="2"/>
      <path d="M10 18.5h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <circle cx="23.5" cy="23" r="1.6" fill="currentColor"/>
    </svg>
    <span class="brand-word">TILL</span>
  </a>
  <nav class="tabs" role="tablist" aria-label="TILL views">
    <button class="tab is-active" id="tab-checkout" role="tab" aria-selected="true" aria-controls="panel-checkout" data-tab="checkout">Customer Checkout</button>
    <button class="tab" id="tab-merchant" role="tab" aria-selected="false" aria-controls="panel-merchant" data-tab="merchant">Merchant Counter</button>
  </nav>
  <div class="mode-wrap">
    <a class="mode-pill ${mode === 'demo' ? 'is-demo' : 'is-live'}" href="/?mode=${mode === 'demo' ? 'live' : 'demo'}" title="Switch data source">
      <span class="dot" aria-hidden="true"></span>${mode === 'demo' ? 'Demo' : 'Live'}
    </a>
  </div>
</header>`;
}

function presetChips() {
  return `<div class="presets" role="group" aria-label="Example businesses">
    ${PRESETS.map(
      (p, i) => `<button class="preset${i === 0 ? ' is-active' : ''}" data-preset="${i}" data-merchant="${esc(p.merchant)}" data-item="${esc(p.item)}" data-amount="${p.amount}" data-currency="${esc(p.currency)}">
        <span class="preset-name">${esc(p.merchant)}</span>
        <span class="preset-price">${esc(p.currency)} ${money(p.amount, FIAT_BY_CODE[p.currency].decimals)}</span>
      </button>`
    ).join('')}
  </div>`;
}

function tokenButtons(active, tokenSafety = {}) {
  return `<div class="token-grid" role="group" aria-label="Choose a payment token">
    ${TOKENS.map((t) => {
      const tier = tokenSafety[t.symbol]?.tier || (t.symbol === 'USDC' ? 'safe' : 'caution');
      const dot = tier === 'safe' ? 'dot-safe' : tier === 'caution' ? 'dot-caution' : 'dot-avoid';
      return `<button class="token ${t.symbol === active ? 'is-active' : ''}" data-token="${esc(t.symbol)}" aria-pressed="${t.symbol === active}" title="${esc(tier === 'safe' ? 'Safe to pay' : tier === 'caution' ? 'Small extra swap cost' : 'Thin market')}">
        ${tokenMark(t)}
        <span class="token-meta"><span class="token-symbol">${esc(t.symbol)}</span><span class="token-name">${esc(t.name)}</span></span>
        <span class="token-dot ${dot}" aria-hidden="true"></span>
      </button>`;
    }).join('')}
  </div>`;
}

function quotePanel({ quote, mode, origin }) {
  const payUri = solanaPayUri({
    recipient: quote.recipient,
    amountUsdc: quote.usdcAmount,
    label: quote.merchant,
    message: `${quote.item} · ${quote.fiatDisplay}`,
    memo: `TILL ${quote.merchant}`
  });
  const blink = blinkUrl(origin, {
    amount: quote.fiatAmount,
    currency: quote.currency,
    token: quote.token.symbol,
    merchant: quote.merchant,
    item: quote.item,
    recipient: quote.recipient
  });
  return `<section class="pay-card" aria-labelledby="pay-title">
    <div class="qr-frame">
      <div class="qr-live" id="qr-live">${qrSvg(payUri, { size: 228, margin: 4, label: `Scan to pay ${quote.merchant} ${quote.fiatDisplay}` })}</div>
      <span class="qr-badge"><span class="pulse" aria-hidden="true"></span>Live code</span>
    </div>
    <h2 id="pay-title" class="pay-title">Scan to pay</h2>
    <p class="pay-sub">Any Solana wallet. No account needed.</p>
    <div class="copy-row">
      <button class="btn btn-quiet" id="copy-blink" data-copy="${esc(blink)}">Copy Blink link</button>
      <button class="btn btn-quiet" id="copy-uri" data-copy="${esc(payUri)}">Copy payment code</button>
    </div>
    <div class="wallet-row">
      <a class="btn btn-dark" id="phantom-link" href="https://phantom.app/ul/browse/${encodeURIComponent(origin + '/demo')}?ref=${encodeURIComponent(origin)}" target="_blank" rel="noreferrer">Pay with Phantom</a>
      <a class="btn btn-outline" id="solflare-link" href="https://solflare.com/ul/v1/browse/${encodeURIComponent(origin + '/demo')}?ref=${encodeURIComponent(origin)}" target="_blank" rel="noreferrer">Pay with Solflare</a>
    </div>
    <button class="receipt-link" id="open-receipt">Preview payment receipt <span aria-hidden="true">→</span></button>
    <p class="preview-note">${mode === 'demo' ? 'Preview only — no money moves in demo mode.' : 'Live rates. Payment is signed in your wallet.'}</p>
  </section>`;
}

function safetyCard(quote) {
  const s = quote.safety;
  const cls = s.tier === 'safe' ? 'is-safe' : s.tier === 'caution' ? 'is-caution' : 'is-avoid';
  const dexList = s.dexes.length ? s.dexes.slice(0, 2).join(' / ') : 'Solana pools';
  const depth = s.depthUsd == null ? (s.symbol === 'USDC' ? 'No swap needed' : 'Top Solana pools') : s.depthUsd >= 1_000_000 ? `Top pool $${(s.depthUsd / 1_000_000).toFixed(1)}M` : `Top pool $${Math.round(s.depthUsd / 1000)}k`;
  return `<section class="safety ${cls}" id="safety-card" aria-live="polite">
    <span class="safety-icon">${safetyIcon(s.tier)}</span>
    <div class="safety-body">
      <p class="safety-title" id="safety-title">${esc(s.headline)}</p>
      <p class="safety-detail" id="safety-detail">Est. swap cost ${esc(s.swapCostDisplay)} · ${esc(s.tier === 'avoid' ? 'Very little trade volume right now' : s.tier === 'caution' ? (s.reason === 'depth' ? `Smaller market on ${dexList}` : `Higher swap cost on ${dexList}`) : `Deep liquidity on ${dexList}`)}</p>
      <p class="safety-foot" id="safety-foot">${esc(s.detail)} <span class="depth">${esc(depth)}</span></p>
    </div>
  </section>`;
}

function details(quote, mode) {
  const s = quote.safety;
  const top = s.topPool;
  return `<details class="details" id="details">
    <summary>How we calculated this</summary>
    <div class="details-body">
      <dl class="calc-list">
        <div><dt>Local price</dt><dd>${esc(quote.fiatDisplay)}</dd></div>
        <div><dt>Exchange rate</dt><dd>1 USDC = ${esc(money(quote.fx, 4))} ${esc(quote.currency)}</dd></div>
        <div><dt>Merchant receives</dt><dd>${esc(quote.usdcDisplay)} USDC</dd></div>
        <div><dt>You pay</dt><dd>${esc(quote.token.display)}</dd></div>
        <div><dt>Token price</dt><dd>$${esc(money(quote.token.priceUsd, quote.token.priceUsd < 1 ? 6 : 2))}</dd></div>
        <div><dt>Est. swap cost</dt><dd>${esc(s.swapCostDisplay)} (${esc((s.swapCostPct * 100).toFixed(2))}%)</dd></div>
        <div><dt>Pool depth</dt><dd>${s.depthUsd == null ? 'No swap needed' : '$' + esc(money(s.depthUsd, 0))}</dd></div>
        <div><dt>Best pool</dt><dd>${esc(top ? `${top.name} · ${top.dexLabel}` : 'Direct settlement')}</dd></div>
        <div><dt>Solana slot</dt><dd>${esc(quote.provenance.slot ?? 'unavailable')}</dd></div>
        <div><dt>Data captured</dt><dd>${esc(new Date(quote.provenance.as_of).toISOString().replace('T', ' ').slice(0, 19))} UTC</dd></div>
      </dl>
      <div class="endpoints">
        <p class="endpoints-title">Where this comes from</p>
        <code>${esc(quote.provenance.endpoint)}</code>
        <code>CoinGecko Pro · /simple/price</code>
        <code>CoinGecko Pro · /onchain/networks/solana/tokens/{mint}/pools</code>
        <code>Solana RPC · getSlot</code>
        <p class="endpoints-note">${mode === 'demo' ? 'Demo snapshot, captured once. Live mode refreshes these values.' : 'Live CoinGecko Pro and Solana RPC values.'} No wallet keys are ever requested by TILL.</p>
      </div>
    </div>
  </details>`;
}

function checkoutPanel({ quote, mode, origin, tokenSafety }) {
  const fiat = FIAT_BY_CODE[quote.currency];
  return `<div class="panel" id="panel-checkout" role="tabpanel" aria-labelledby="tab-checkout">
    ${presetChips()}
    <div class="checkout-grid">
      <main class="checkout-main">
        <div class="merchant-line">
          <div>
            <h1 class="merchant-name" id="merchant-name">${esc(quote.merchant)}</h1>
            <p class="merchant-sub" id="merchant-sub">${esc(quote.item)} · <span id="merchant-city">${esc(PRESETS.find((p) => p.merchant === quote.merchant)?.city || 'Local pickup')}</span></p>
          </div>
          <span class="secure-tag"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M8.5 10V7.8a3.5 3.5 0 0 1 7 0V10" stroke="currentColor" stroke-width="1.7"/></svg>Secure checkout</span>
        </div>
        <div class="price-block">
          <p class="price" id="price"><span class="price-cur" id="price-cur">${esc(quote.currency)}</span> ${money(quote.fiatAmount, fiat.decimals)}</p>
          <p class="settle" id="settle">You pay <strong>${esc(quote.token.display)}</strong> · Merchant gets <strong>${esc(quote.usdcDisplay)} USDC</strong></p>
        </div>
        <div class="pay-with">
          <div class="section-head"><h2>Pay with</h2><span class="hint">Pick what is in your wallet</span></div>
          <div id="token-grid-wrap">${tokenButtons(quote.token.symbol, tokenSafety)}</div>
          <form class="custom-token" id="custom-token-form">
            <label for="custom-mint">Paste any Solana token</label>
            <div class="custom-row">
              <input id="custom-mint" name="mint" type="text" inputmode="text" autocomplete="off" spellcheck="false" placeholder="Token address" />
              <button class="btn btn-outline" type="submit">Check</button>
            </div>
            <p class="field-note" id="mint-note">We check the market before you pay.</p>
          </form>
        </div>
        <div id="safety-wrap">${safetyCard(quote)}</div>
        ${details(quote, mode)}
      </main>
      <aside class="checkout-side" id="checkout-side">${quotePanel({ quote, mode, origin })}</aside>
    </div>
  </div>`;
}

function merchantPanel({ quote, mode, origin, linkQr }) {
  return `<div class="panel" id="panel-merchant" role="tabpanel" aria-labelledby="tab-merchant" hidden>
    <div class="merchant-grid">
      <section class="counter-card">
        <h1 class="counter-title">Set your price</h1>
        <p class="counter-sub">Name it in your money. Customers pay with whatever token they hold. You receive USDC.</p>
        <form id="counter-form" class="counter-form">
          <label>Business name<input name="merchant" value="${esc(quote.merchant)}" maxlength="60" required /></label>
          <label>What did they buy?<input name="item" value="${esc(quote.item)}" maxlength="80" required /></label>
          <div class="field-pair">
            <label>Price<input name="amount" type="number" min="0.01" step="0.01" value="${esc(quote.fiatAmount)}" required /></label>
            <label>Currency<select name="currency">${FIATS.map((f) => `<option value="${f.code}" ${f.code === quote.currency ? 'selected' : ''}>${f.code} · ${esc(f.name)}</option>`).join('')}</select></label>
          </div>
          <label>Merchant wallet (USDC recipient)<input name="recipient" value="${esc(quote.recipient)}" maxlength="44" autocomplete="off" spellcheck="false" required /></label>
          <p class="field-note">Payments settle to this Solana address. Defaults to the demo merchant wallet.</p>
          <button class="btn btn-primary btn-wide" type="submit">Create payment link</button>
          <p class="field-note" id="counter-note">A link and QR code appear here.</p>
        </form>
        <div class="counter-example">
          <p class="counter-example-title">Try a local price</p>
          <div class="presets presets-compact">${PRESETS.map((p, i) => `<button class="preset" data-counter-preset="${i}" data-merchant="${esc(p.merchant)}" data-item="${esc(p.item)}" data-amount="${p.amount}" data-currency="${esc(p.currency)}"><span class="preset-name">${esc(p.merchant)}</span><span class="preset-price">${esc(p.currency)} ${money(p.amount, FIAT_BY_CODE[p.currency].decimals)}</span></button>`).join('')}</div>
        </div>
      </section>
      <section class="link-card" aria-live="polite">
        <div class="link-head"><h2>Your payment link</h2><span class="link-status" id="link-status">Ready</span></div>
        <div class="qr-frame qr-small"><div id="counter-qr">${linkQr}</div></div>
        <p class="link-price" id="counter-price">${esc(quote.fiatDisplay)}</p>
        <p class="link-settle" id="counter-settle">Customer pays any token · you get ${esc(quote.usdcDisplay)} USDC</p>
        <div class="link-box"><code id="counter-url">${esc(origin)}/demo?a=${encodeURIComponent(quote.fiatAmount)}&amp;c=${esc(quote.currency)}&amp;m=${encodeURIComponent(String(quote.merchant).slice(0, 48))}&amp;i=${encodeURIComponent(String(quote.item).slice(0, 56))}</code></div>
        <div class="copy-row">
          <button class="btn btn-primary" id="copy-link" type="button">Copy payment link</button>
          <button class="btn btn-quiet" id="copy-counter-blink" type="button">Copy Blink link</button>
        </div>
        <p class="blink-line">Blink: <code id="counter-blink">solana-action:${esc(origin)}/api/actions/pay</code></p>
        <p class="preview-note">${mode === 'demo' ? 'Preview only — links work, no money moves in demo mode.' : 'Share this link. Payment settles to your wallet.'}</p>
      </section>
    </div>
  </div>`;
}

function receiptDialog() {
  return `<dialog class="receipt" id="receipt-dialog" aria-labelledby="receipt-title">
    <div class="receipt-head">
      <div><p class="receipt-kicker">Payment receipt · Preview</p><h2 id="receipt-title">Kopi &amp; Co.</h2></div>
      <button class="icon-btn" id="close-receipt" aria-label="Close receipt">×</button>
    </div>
    <dl class="receipt-list">
      <div><dt>You pay</dt><dd id="r-token">0.1391 SOL</dd></div>
      <div><dt>Local price</dt><dd id="r-fiat">MYR 34.50</dd></div>
      <div><dt>Exchange rate</dt><dd id="r-fx">1 USDC = 4.1600 MYR</dd></div>
      <div><dt>Merchant receives</dt><dd id="r-usdc">$8.29 USDC</dd></div>
      <div><dt>Swap cost</dt><dd id="r-cost">$0.02</dd></div>
      <div><dt>Safety</dt><dd id="r-safety">Safe to pay</dd></div>
    </dl>
    <div class="receipt-proof">
      <p class="receipt-proof-title">Verified on Solana</p>
      <p class="receipt-slot">Slot <span id="r-slot">—</span></p>
      <a id="r-explorer" href="https://explorer.solana.com/" target="_blank" rel="noreferrer">View slot on Solana Explorer</a>
    </div>
    <p class="receipt-note">This is a preview receipt for the demo. No transaction was signed or sent. In live mode your wallet shows the final amount before you approve.</p>
    <button class="btn btn-dark btn-wide" id="receipt-done">Done</button>
  </dialog>`;
}

export function renderPage({ quote, mode = 'demo', origin = 'http://localhost:8787', tokenSafety = {}, linkQr = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TILL — pay in your local currency</title>
<meta name="description" content="Price in your local currency. Get paid in USDC. Customers pay with any Solana token." />
<link rel="icon" href="/icon.svg" type="image/svg+xml" />
<style>${CSS}</style>
</head>
<body>
<div class="page-glow" aria-hidden="true"></div>
<div class="shell">
  ${header({ mode })}
  <div class="hero-line">
    <p class="hero-copy">Price in your local currency. Get paid in USDC.</p>
    <p class="hero-note">Customers pay with any Solana token.</p>
  </div>
  ${checkoutPanel({ quote, mode, origin, tokenSafety })}
  ${merchantPanel({ quote, mode, origin, linkQr })}
  <footer class="footer">
    <div class="footer-brand"><span class="brand-word small">TILL</span><span>Local price. Global payment.</span></div>
    <p class="attrib">Data provided by CoinGecko · On-chain data provided by GeckoTerminal</p>
    <p class="attrib-dim">Merchant wallet: <code>${esc(quote?.recipient ? quote.recipient.slice(0, 6) + '…' + quote.recipient.slice(-4) : '')}</code> · No keys held by TILL.</p>
  </footer>
</div>
${receiptDialog()}
<script>${CLIENT}</script>
</body>
</html>`;
}

const CSS = `
:root{
  --oat:#f8f6f1; --card:#ffffff; --ink:#14211e; --ink-2:#4b5b56; --ink-3:#7c8a84;
  --line:rgba(20,33,30,.10); --line-strong:rgba(20,33,30,.18);
  --mint:#0d8a5f; --mint-deep:#086947; --mint-soft:#e7f5ee;
  --amber:#9a6414; --amber-soft:#fbf1dc; --crimson:#a23a31; --crimson-soft:#fbeae7;
  --shadow:0 1px 2px rgba(20,33,30,.05),0 18px 44px -24px rgba(20,33,30,.28);
  --radius:16px;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:var(--oat);color:var(--ink);font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}
::selection{background:#cdeadd;color:var(--ink)}
.page-glow{position:fixed;inset:0;pointer-events:none;background:
  radial-gradient(900px 520px at 12% -8%,rgba(255,214,138,.30),transparent 62%),
  radial-gradient(720px 420px at 92% 0%,rgba(178,228,205,.24),transparent 60%);}
.shell{position:relative;max-width:1180px;margin:0 auto;padding:18px 28px 34px}
.topbar{display:flex;align-items:center;gap:26px;padding:6px 0 16px}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none}
.brand-mark{color:var(--mint-deep)}
.brand-word{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-weight:600;font-size:26px;letter-spacing:.16em}
.brand-word.small{font-size:19px}
.tabs{display:flex;gap:4px;background:rgba(20,33,30,.05);padding:4px;border-radius:999px}
.tab{border:0;background:transparent;color:var(--ink-2);font:inherit;font-size:14px;font-weight:600;padding:8px 15px;border-radius:999px;cursor:pointer;transition:background .18s ease,color .18s ease}
.tab:hover{color:var(--ink)}
.tab.is-active{background:var(--card);color:var(--ink);box-shadow:0 1px 3px rgba(20,33,30,.14)}
.mode-wrap{margin-left:auto}
.mode-pill{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;letter-spacing:.02em;text-decoration:none;color:var(--ink-2);background:var(--card);border:1px solid var(--line);padding:6px 11px;border-radius:999px}
.mode-pill .dot{width:7px;height:7px;border-radius:50%;background:var(--mint)}
.mode-pill.is-live .dot{background:#d08a1c;box-shadow:0 0 0 3px rgba(208,138,28,.16)}
.hero-line{display:flex;align-items:baseline;justify-content:space-between;gap:20px;padding:8px 2px 16px}
.hero-copy{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:22px;margin:0;letter-spacing:-.01em}
.hero-note{margin:0;color:var(--ink-2);font-size:14px}
.presets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px}
.preset{display:flex;flex-direction:column;align-items:flex-start;gap:2px;background:rgba(255,255,255,.55);border:1px solid var(--line);border-radius:12px;padding:11px 13px;cursor:pointer;font:inherit;text-align:left;transition:background .16s ease,border-color .16s ease,transform .16s ease}
.preset:hover{background:#fff;border-color:var(--line-strong);transform:translateY(-1px)}
.preset.is-active{background:#fff;border-color:var(--mint);box-shadow:0 0 0 3px rgba(13,138,95,.10)}
.preset-name{font-size:13px;font-weight:650;color:var(--ink)}
.preset-price{font-size:12.5px;color:var(--ink-2);font-variant-numeric:tabular-nums}
.checkout-grid{display:grid;grid-template-columns:minmax(0,1fr) 390px;gap:22px;align-items:start}
.checkout-main{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:26px 30px 22px}
.merchant-line{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
.merchant-name{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:32px;line-height:1.1;margin:0;letter-spacing:-.015em}
.merchant-sub{margin:6px 0 0;color:var(--ink-2);font-size:14.5px}
.secure-tag{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:650;color:var(--mint-deep);background:var(--mint-soft);padding:5px 9px;border-radius:999px;white-space:nowrap}
.price-block{margin:20px 0 18px;padding:16px 0 18px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.price{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:52px;line-height:1;margin:0;letter-spacing:-.025em;font-variant-numeric:lining-nums tabular-nums}
.price-cur{font-size:24px;letter-spacing:.06em;color:var(--ink-2);font-family:ui-sans-serif,-apple-system,"Segoe UI",sans-serif;font-weight:650;margin-right:4px}
.settle{margin:11px 0 0;font-size:15px;color:var(--ink-2)}
.settle strong{color:var(--mint-deep);font-weight:700}
.section-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:10px}
.section-head h2{font-size:15px;margin:0;letter-spacing:.01em}
.hint{font-size:12.5px;color:var(--ink-3)}
.token-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.token{display:flex;align-items:center;gap:9px;background:#fff;border:1px solid var(--line);border-radius:11px;padding:9px 10px;cursor:pointer;font:inherit;text-align:left;transition:border-color .15s ease,box-shadow .15s ease,background .15s ease}
.token:hover{border-color:var(--line-strong);background:#fcfcfa}
.token.is-active{border-color:var(--mint);box-shadow:0 0 0 3px rgba(13,138,95,.10);background:#fbfefc}
.token-mark{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:800;color:#fff;flex:none}
.tone-blue{background:#2f6fd0}.tone-violet{background:#6a5acd}.tone-mint{background:#0d8a5f}.tone-amber{background:#c07a1a}.tone-plum{background:#7d4a86}.tone-rose{background:#b8566a}
.token-meta{display:flex;flex-direction:column;min-width:0}
.token-symbol{font-size:13px;font-weight:750;letter-spacing:.01em}
.token-name{font-size:10.5px;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.token-dot{margin-left:auto;width:6px;height:6px;border-radius:50%;flex:none}
.dot-safe{background:var(--mint)}.dot-caution{background:#c98a1f}.dot-avoid{background:#b3483d}
.custom-token{margin-top:14px}
.custom-token label{display:block;font-size:12px;font-weight:650;color:var(--ink-2);margin-bottom:6px}
.custom-row{display:flex;gap:8px}
.custom-row input{flex:1;min-width:0;border:1px solid var(--line);background:#fcfbf8;border-radius:9px;padding:9px 11px;font:inherit;font-size:13px;color:var(--ink)}
.custom-row input:focus{outline:none;border-color:var(--mint);box-shadow:0 0 0 3px rgba(13,138,95,.10);background:#fff}
.field-note{font-size:11.5px;color:var(--ink-3);margin:6px 0 0}
.field-note.is-warn{color:var(--amber)}
.safety{display:flex;gap:12px;align-items:flex-start;margin-top:16px;padding:13px 15px;border-radius:12px}
.safety.is-safe{background:var(--mint-soft);color:var(--mint-deep)}
.safety.is-caution{background:var(--amber-soft);color:var(--amber)}
.safety.is-avoid{background:var(--crimson-soft);color:var(--crimson)}
.safety-icon{flex:none;margin-top:1px}
.safety-title{margin:0;font-size:14.5px;font-weight:750;letter-spacing:.005em}
.safety-detail{margin:2px 0 0;font-size:12.5px;color:var(--ink-2)}
.safety-foot{margin:5px 0 0;font-size:11.5px;color:var(--ink-2);opacity:.9}
.safety-foot .depth{white-space:nowrap;color:var(--ink-3)}
.details{margin-top:16px;border-top:1px solid var(--line);padding-top:13px}
.details summary{cursor:pointer;font-size:13px;font-weight:650;color:var(--ink-2);list-style:none;display:flex;align-items:center;gap:7px}
.details summary::-webkit-details-marker{display:none}
.details summary::before{content:"";width:7px;height:7px;border-right:1.6px solid currentColor;border-bottom:1.6px solid currentColor;transform:rotate(-45deg);transition:transform .16s ease;margin-left:2px}
.details[open] summary::before{transform:rotate(45deg)}
.details-body{margin-top:14px;display:grid;grid-template-columns:1.15fr .85fr;gap:18px}
.calc-list{margin:0;display:grid;gap:7px}
.calc-list div{display:flex;justify-content:space-between;gap:12px;font-size:12.5px;border-bottom:1px dashed rgba(20,33,30,.10);padding-bottom:6px}
.calc-list dt{color:var(--ink-3)}
.calc-list dd{margin:0;font-weight:600;font-variant-numeric:tabular-nums;text-align:right}
.endpoints{background:#faf8f3;border-radius:10px;padding:12px 13px}
.endpoints-title{margin:0 0 7px;font-size:11.5px;font-weight:700;color:var(--ink-2)}
.endpoints code{display:block;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;color:var(--ink-2);margin-bottom:4px;overflow-wrap:anywhere}
.endpoints-note{margin:8px 0 0;font-size:11px;color:var(--ink-3)}
.pay-card{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:24px 24px 20px;text-align:center;position:sticky;top:20px}
.qr-frame{position:relative;background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px;display:inline-block}
.qr-frame svg{display:block;width:100%;height:auto}
.qr-live{width:228px;max-width:100%}
.qr-badge{position:absolute;right:10px;bottom:-11px;display:inline-flex;align-items:center;gap:5px;background:var(--ink);color:#fff;font-size:10.5px;font-weight:650;padding:4px 8px;border-radius:999px}
.pulse{width:6px;height:6px;border-radius:50%;background:#5fe0a8;box-shadow:0 0 0 0 rgba(95,224,168,.6);animation:pulse 2.4s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(95,224,168,.55)}70%{box-shadow:0 0 0 7px rgba(95,224,168,0)}100%{box-shadow:0 0 0 0 rgba(95,224,168,0)}}
.pay-title{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:23px;margin:20px 0 0;letter-spacing:-.01em}
.pay-sub{margin:4px 0 0;font-size:12.5px;color:var(--ink-2)}
.copy-row{display:flex;gap:8px;justify-content:center;margin-top:14px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border-radius:9px;padding:9px 13px;font:inherit;font-size:12.5px;font-weight:650;cursor:pointer;text-decoration:none;border:1px solid transparent;transition:background .15s ease,border-color .15s ease,color .15s ease}
.btn-primary{background:var(--mint);color:#fff;border-color:var(--mint)}
.btn-primary:hover{background:var(--mint-deep)}
.btn-dark{background:var(--ink);color:#fff}
.btn-dark:hover{background:#0a1512}
.btn-outline{background:#fff;border-color:var(--line-strong);color:var(--ink)}
.btn-outline:hover{border-color:var(--ink-3)}
.btn-quiet{background:transparent;border-color:var(--line);color:var(--ink-2)}
.btn-quiet:hover{background:#faf8f3;color:var(--ink)}
.btn-wide{width:100%;padding:11px 14px;font-size:13.5px}
.wallet-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.receipt-link{margin-top:14px;background:none;border:0;font:inherit;font-size:12px;font-weight:650;color:var(--mint-deep);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.preview-note{margin:10px 0 0;font-size:10.5px;color:var(--ink-3);line-height:1.45}
.merchant-grid{display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:22px;align-items:start}
.counter-card,.link-card{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:30px 32px}
.counter-title{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:32px;margin:0;letter-spacing:-.015em}
.counter-sub{margin:7px 0 22px;color:var(--ink-2);font-size:14px;max-width:46ch}
.counter-form{display:grid;gap:13px}
.counter-form label{display:grid;gap:5px;font-size:12px;font-weight:650;color:var(--ink-2)}
.counter-form input,.counter-form select{border:1px solid var(--line);background:#fcfbf8;border-radius:9px;padding:10px 11px;font:inherit;font-size:14px;color:var(--ink);width:100%}
.counter-form input:focus,.counter-form select:focus{outline:none;border-color:var(--mint);box-shadow:0 0 0 3px rgba(13,138,95,.10);background:#fff}
.field-pair{display:grid;grid-template-columns:1fr 1.25fr;gap:10px}
.counter-example{margin-top:24px;border-top:1px solid var(--line);padding-top:16px}
.counter-example-title{font-size:12px;font-weight:700;color:var(--ink-2);margin:0 0 9px}
.presets-compact{grid-template-columns:repeat(2,minmax(0,1fr));margin:0}
.link-card{text-align:center}
.link-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;text-align:left}
.link-head h2{font-size:15px;margin:0}
.link-status{font-size:11px;font-weight:700;color:var(--mint-deep);background:var(--mint-soft);padding:3px 8px;border-radius:999px}
.qr-small{margin-top:16px}
.qr-small svg{width:188px;height:188px}
.link-price{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:34px;margin:14px 0 0;letter-spacing:-.02em}
.link-settle{margin:4px 0 14px;font-size:12.5px;color:var(--ink-2)}
.link-box{background:#faf8f3;border:1px solid var(--line);border-radius:9px;padding:9px 11px;text-align:left;overflow:hidden}
.link-box code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;color:var(--ink-2);overflow-wrap:anywhere;display:block}
.blink-line{font-size:10.5px;color:var(--ink-3);margin:10px 0 0;overflow-wrap:anywhere;text-align:left}
.blink-line code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.footer{margin-top:34px;padding-top:20px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.footer-brand{display:flex;align-items:center;gap:12px;color:var(--ink-2);font-size:12px}
.attrib{margin:0;font-size:11.5px;color:var(--ink-2)}
.attrib-dim{margin:0;font-size:10.5px;color:var(--ink-3);width:100%}
.attrib-dim code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.receipt{border:0;border-radius:18px;padding:0;width:min(440px,calc(100vw - 32px));box-shadow:0 30px 80px -30px rgba(20,33,30,.5);background:var(--card);color:var(--ink)}
.receipt::backdrop{background:rgba(20,33,30,.42);backdrop-filter:blur(2px)}
.receipt-head{display:flex;justify-content:space-between;align-items:flex-start;padding:24px 24px 0}
.receipt-kicker{margin:0 0 4px;font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3)}
.receipt-head h2{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-size:26px;margin:0}
.icon-btn{border:1px solid var(--line);background:#fff;width:30px;height:30px;border-radius:50%;font-size:18px;line-height:1;cursor:pointer;color:var(--ink-2)}
.receipt-list{margin:18px 24px 0;display:grid;gap:0}
.receipt-list div{display:flex;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px dashed rgba(20,33,30,.12);font-size:13px}
.receipt-list dt{color:var(--ink-2)}
.receipt-list dd{margin:0;font-weight:650;text-align:right;font-variant-numeric:tabular-nums}
.receipt-proof{margin:16px 24px 0;background:#faf8f3;border-radius:11px;padding:12px 13px}
.receipt-proof-title{margin:0;font-size:11px;font-weight:750;color:var(--ink-2)}
.receipt-slot{margin:4px 0 6px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.receipt-proof a{font-size:11.5px;color:var(--mint-deep);font-weight:650;text-underline-offset:3px}
.receipt-note{margin:14px 24px 0;font-size:11px;color:var(--ink-3);line-height:1.5}
.receipt .btn-wide{margin:16px 24px 24px;width:calc(100% - 48px)}
[hidden]{display:none!important}
@media (max-width:980px){
  .shell{padding:18px 18px 32px}
  .topbar{flex-wrap:wrap;gap:12px}
  .tabs{order:3;width:100%}
  .tab{flex:1}
  .mode-wrap{margin-left:auto}
  .hero-line{flex-direction:column;gap:2px;padding-bottom:16px}
  .hero-copy{font-size:19px}
  .presets{grid-template-columns:repeat(2,minmax(0,1fr))}
  .checkout-grid,.merchant-grid{grid-template-columns:1fr}
  .checkout-main,.counter-card,.link-card{padding:22px 20px}
  .pay-card{position:static}
  .price{font-size:46px}
  .merchant-name,.counter-title{font-size:27px}
  .details-body{grid-template-columns:1fr}
  .qr-live{width:200px}
}
@media (max-width:520px){
  .shell{padding:14px 13px 28px}
  .brand-word{font-size:22px}
  .mode-pill{font-size:11.5px;padding:5px 9px}
  .hero-copy{font-size:17.5px}
  .hero-note{font-size:12.5px}
  .presets{gap:7px}
  .preset{padding:9px 10px}
  .preset-name{font-size:12px}
  .preset-price{font-size:11.5px}
  .checkout-main{padding:19px 15px}
  .merchant-name{font-size:24px}
  .secure-tag{font-size:10px;padding:4px 7px}
  .price{font-size:38px}
  .price-cur{font-size:18px}
  .settle{font-size:13px}
  .token-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .token{padding:8px}
  .token-mark{width:25px;height:25px;font-size:11px}
  .safety{padding:12px}
  .safety-title{font-size:13.5px}
  .safety-detail,.safety-foot{font-size:11.5px}
  .pay-card{padding:18px 15px}
  .qr-live{width:190px}
  .wallet-row{grid-template-columns:1fr}
  .field-pair{grid-template-columns:1fr}
  .presets-compact{grid-template-columns:1fr 1fr}
  .footer{flex-direction:column;align-items:flex-start;gap:8px}
  .attrib{font-size:10.5px}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

const CLIENT = `
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const state = {
    amount: Number($('#counter-form input[name=amount]')?.value || 34.5),
    currency: $('#counter-form select[name=currency]')?.value || 'MYR',
    merchant: $('#counter-form input[name=merchant]')?.value || 'Kopi & Co.',
    item: $('#counter-form input[name=item]')?.value || 'Two flat whites',
    token: $('.token.is-active')?.dataset.token || 'SOL',
    recipient: $('#counter-form input[name=recipient]')?.value || '',
    mode: new URLSearchParams(location.search).get('mode') === 'live' ? 'live' : 'demo'
  };
  let lastQuote = null;

  const fmt = (n, d = 2) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const setText = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };

  async function json(url) {
    const res = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) throw new Error('Request failed');
    return res.json();
  }

  function applyQuote(q) {
    lastQuote = q;
    setText('#price-cur', q.currency);
    const fiatDecimals = q.currency === 'JPY' ? 0 : 2;
    const priceEl = $('#price');
    if (priceEl) priceEl.innerHTML = '<span class="price-cur" id="price-cur">' + q.currency + '</span> ' + fmt(q.fiatAmount, fiatDecimals);
    setText('#settle', '');
    const settleEl = $('#settle');
    if (settleEl) settleEl.innerHTML = 'You pay <strong>' + escapeHtml(q.token.display) + '</strong> · Merchant gets <strong>' + q.usdcDisplay + ' USDC</strong>';
    setText('#merchant-name', q.merchant);
    const sub = $('#merchant-sub');
    if (sub) sub.innerHTML = escapeHtml(q.item) + ' · <span id="merchant-city">Local pickup</span>';
    $$('.token').forEach((b) => {
      const on = b.dataset.token === q.token.symbol;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const safety = q.safety;
    const card = $('#safety-card');
    if (card) {
      card.className = 'safety ' + (safety.tier === 'safe' ? 'is-safe' : safety.tier === 'caution' ? 'is-caution' : 'is-avoid');
      $('#safety-title').textContent = safety.headline;
      const dex = (safety.dexes || []).slice(0, 2).join(' / ') || 'Solana pools';
      $('#safety-detail').textContent = 'Est. swap cost ' + safety.swapCostDisplay + ' · ' + (safety.tier === 'avoid' ? 'Very little trade volume right now' : safety.tier === 'caution' ? (safety.reason === 'depth' ? 'Smaller market on ' + dex : 'Higher swap cost on ' + dex) : 'Deep liquidity on ' + dex);
      $('#safety-foot').innerHTML = escapeHtml(safety.detail) + ' <span class="depth">' + (safety.depthUsd == null ? (safety.symbol === 'USDC' ? 'No swap needed' : 'Top Solana pools') : 'Top pool ' + depthLabel(safety.depthUsd)) + '</span>';
    }
    const qr = $('#qr-live');
    if (qr && q.qr) qr.innerHTML = q.qr;
    const blink = q.blink;
    const copyBlink = $('#copy-blink');
    if (copyBlink && blink) copyBlink.dataset.copy = blink;
    const copyUri = $('#copy-uri');
    if (copyUri && q.payUri) copyUri.dataset.copy = q.payUri;
    const phantom = $('#phantom-link');
    if (phantom) phantom.href = 'https://phantom.app/ul/browse/' + encodeURIComponent(location.origin + '/demo?amount=' + q.fiatAmount + '&currency=' + q.currency) + '?ref=' + encodeURIComponent(location.origin);
    const solflare = $('#solflare-link');
    if (solflare) solflare.href = 'https://solflare.com/ul/v1/browse/' + encodeURIComponent(location.origin + '/demo?amount=' + q.fiatAmount + '&currency=' + q.currency) + '?ref=' + encodeURIComponent(location.origin);
    setText('#r-token', q.token.display);
    setText('#r-fiat', q.fiatDisplay);
    setText('#r-fx', '1 USDC = ' + fmt(q.fx, 4) + ' ' + q.currency);
    setText('#r-usdc', q.usdcDisplay + ' USDC');
    setText('#r-cost', q.safety.swapCostDisplay);
    setText('#r-safety', q.safety.label);
    setText('#r-slot', q.provenance.slot ?? 'unavailable');
    const counterQr = $('#counter-qr');
    if (counterQr && q.linkQr) counterQr.innerHTML = q.linkQr;
    const counterUrl = $('#counter-url');
    if (counterUrl) counterUrl.textContent = location.origin + '/demo?a=' + encodeURIComponent(q.fiatAmount) + '&c=' + q.currency + '&m=' + encodeURIComponent(q.merchant).slice(0, 48) + '&i=' + encodeURIComponent(q.item).slice(0, 56) + (q.recipient ? '&recipient=' + encodeURIComponent(q.recipient) : '');
    const copyLinkBtn = $('#copy-link');
    if (copyLinkBtn && counterUrl) copyLinkBtn.dataset.copy = counterUrl.textContent;
    const copyBlinkBtn = $('#copy-counter-blink');
    if (copyBlinkBtn && q.blink) copyBlinkBtn.dataset.copy = q.blink;
    const counterBlink = $('#counter-blink');
    if (counterBlink && q.actionUrl) counterBlink.textContent = 'solana-action:' + q.actionUrl;
    const exp = $('#r-explorer');
    if (exp && q.provenance.slot) exp.href = 'https://explorer.solana.com/block/' + q.provenance.slot;
    const calc = $$('#details .calc-list dd');
    if (calc.length >= 10) {
      calc[0].textContent = q.fiatDisplay;
      calc[1].textContent = '1 USDC = ' + fmt(q.fx, 4) + ' ' + q.currency;
      calc[2].textContent = q.usdcDisplay + ' USDC';
      calc[3].textContent = q.token.display;
      calc[4].textContent = '$' + fmt(q.token.priceUsd, q.token.priceUsd < 1 ? 6 : 2);
      calc[5].textContent = q.safety.swapCostDisplay + ' (' + (q.safety.swapCostPct * 100).toFixed(2) + '%)';
      calc[6].textContent = q.safety.depthUsd == null ? 'No swap needed' : '$' + fmt(q.safety.depthUsd, 0);
      calc[7].textContent = q.safety.topPool ? q.safety.topPool.name + ' · ' + q.safety.topPool.dexLabel : 'Direct settlement';
      calc[8].textContent = q.provenance.slot ?? 'unavailable';
      calc[9].textContent = new Date(q.provenance.as_of).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    }
  }

  function depthLabel(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + Math.round(n);
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function refresh() {
    const params = new URLSearchParams({
      amount: String(state.amount), currency: state.currency, token: state.token,
      merchant: state.merchant, item: state.item, recipient: state.recipient, mode: state.mode
    });
    try {
      const q = await json('/api/quote?' + params.toString());
      applyQuote(q);
    } catch {
      setText('#mint-note', 'Could not refresh this price. Showing the last quote.');
    }
  }

  $$('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    state.amount = Number(b.dataset.amount); state.currency = b.dataset.currency;
    state.merchant = b.dataset.merchant; state.item = b.dataset.item;
    $$('.preset').forEach((p) => p.classList.toggle('is-active', p === b));
    const f = $('#counter-form');
    if (f) {
      f.querySelector('input[name=merchant]').value = state.merchant;
      f.querySelector('input[name=item]').value = state.item;
      f.querySelector('input[name=amount]').value = state.amount;
      f.querySelector('select[name=currency]').value = state.currency;
    }
    refresh();
  }));

  document.addEventListener('click', (e) => {
    const t = e.target.closest('.token');
    if (t) { state.token = t.dataset.token; refresh(); }
  });

  $('#custom-token-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mint = $('#custom-mint').value.trim();
    if (!mint) return;
    try {
      const r = await json('/api/token-check?mint=' + encodeURIComponent(mint) + '&mode=' + state.mode);
      if (r.known && r.preset) {
        state.token = r.symbol;
        $('#mint-note').textContent = 'Found ' + r.name + ' (' + r.symbol + '). Checking the price now.';
        $('#mint-note').classList.remove('is-warn');
        refresh();
      } else if (r.known) {
        const price = r.price_usd ? '$' + Number(r.price_usd).toPrecision(4) : 'live price unavailable';
        const liq = r.liquidity_usd ? '$' + Math.round(r.liquidity_usd).toLocaleString('en-US') + ' liquidity' : 'liquidity unavailable';
        $('#mint-note').textContent = 'Found ' + (r.name || r.symbol || 'token') + ' · ' + price + ' · ' + liq + ' · ' + (r.safety_label || r.safety) + '. Pay with USDC or SOL to check out.';
        $('#mint-note').classList.remove('is-warn');
      } else {
        $('#mint-note').textContent = 'We could not verify this token. Pay with USDC or SOL to stay safe.';
        $('#mint-note').classList.add('is-warn');
      }
    } catch {
      $('#mint-note').textContent = 'That address did not look right. Check it and try again.';
      $('#mint-note').classList.add('is-warn');
    }
  });

  $('#copy-blink')?.addEventListener('click', (e) => copy(e.currentTarget));
  $('#copy-uri')?.addEventListener('click', (e) => copy(e.currentTarget));
  $('#copy-link')?.addEventListener('click', (e) => copy(e.currentTarget));
  $('#copy-counter-blink')?.addEventListener('click', (e) => copy(e.currentTarget));

  async function copy(btn) {
    const text = btn.dataset.copy || btn.textContent;
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }
    const old = btn.textContent;
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = old; }, 1400);
  }

  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    const target = b.dataset.tab;
    $$('[data-tab]').forEach((x) => { const on = x === b; x.classList.toggle('is-active', on); x.setAttribute('aria-selected', String(on)); });
    $('#panel-checkout').hidden = target !== 'checkout';
    $('#panel-merchant').hidden = target !== 'merchant';
  }));

  const dialog = $('#receipt-dialog');
  $('#open-receipt')?.addEventListener('click', () => { if (lastQuote) { setText('#r-slot', lastQuote.provenance.slot ?? 'unavailable'); } dialog.showModal(); });
  $('#close-receipt')?.addEventListener('click', () => dialog.close());
  $('#receipt-done')?.addEventListener('click', () => dialog.close());
  dialog?.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  $('#counter-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    state.amount = Number(f.get('amount')); state.currency = String(f.get('currency'));
    state.merchant = String(f.get('merchant')); state.item = String(f.get('item'));
    state.recipient = String(f.get('recipient') || '');
    const url = location.origin + '/demo?a=' + encodeURIComponent(state.amount) + '&c=' + encodeURIComponent(state.currency) + '&m=' + encodeURIComponent(state.merchant.slice(0, 48)) + '&i=' + encodeURIComponent(state.item.slice(0, 56)) + (state.recipient ? '&recipient=' + encodeURIComponent(state.recipient) : '');
    const action = location.origin + '/api/actions/pay?amount=' + encodeURIComponent(state.amount) + '&currency=' + encodeURIComponent(state.currency) + '&token=USDC&merchant=' + encodeURIComponent(state.merchant) + '&item=' + encodeURIComponent(state.item) + (state.recipient ? '&recipient=' + encodeURIComponent(state.recipient) : '');
    const u = $('#counter-url'); if (u) u.textContent = url;
    const link = $('#copy-link'); if (link) link.dataset.copy = url;
    const bl = $('#copy-counter-blink'); if (bl) bl.dataset.copy = 'solana-action:' + action;
    setText('#counter-blink', 'solana-action:' + action);
    const price = $('#counter-price');
    const fiatDecimals = state.currency === 'JPY' ? 0 : 2;
    if (price) price.textContent = state.currency + ' ' + fmt(state.amount, fiatDecimals);
    fetch('/api/quote?amount=' + encodeURIComponent(state.amount) + '&currency=' + encodeURIComponent(state.currency) + '&token=USDC&merchant=' + encodeURIComponent(state.merchant) + '&item=' + encodeURIComponent(state.item) + '&mode=' + state.mode)
      .then((r) => r.json()).then((q) => {
        setText('#counter-settle', 'Customer pays any token · you get ' + q.usdcDisplay + ' USDC');
        const qr = $('#counter-qr'); if (qr && q.qr) qr.innerHTML = q.qr;
        setText('#link-status', 'Ready');
      }).catch(() => setText('#link-status', 'Try again'));
  });

  $$('[data-counter-preset]').forEach((b) => b.addEventListener('click', () => {
    const f = $('#counter-form');
    if (!f) return;
    f.querySelector('input[name=merchant]').value = b.dataset.merchant;
    f.querySelector('input[name=item]').value = b.dataset.item;
    f.querySelector('input[name=amount]').value = b.dataset.amount;
    f.querySelector('select[name=currency]').value = b.dataset.currency;
    f.requestSubmit();
  }));

  refresh();
})();
`;
