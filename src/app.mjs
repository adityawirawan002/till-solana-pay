// HTTP routing for TILL. Pure Request -> Response, shared by Worker and Node.
import { resolveSnapshot, health } from './lib/sources.mjs';
import { quote as buildQuote } from './lib/pricing.mjs';
import { renderPage } from './lib/ui.mjs';
import { qrSvg } from './lib/qr.mjs';
import { solanaPayUri, blinkUrl, actionMetadata, transactionPreview, ACTIONS_JSON, ACTION_VERSION } from './lib/actions.mjs';
import { TOKENS, TOKEN_BY_MINT, TOKEN_BY_SYMBOL, FIAT_BY_CODE, MERCHANT_WALLET } from './lib/tokens.mjs';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const HTML_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, x-action-version'
};

function originOf(request) {
  const url = new URL(request.url);
  const proto = request.headers.get('x-forwarded-proto') || url.protocol.replace(':', '');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
  return `${proto}://${host}`;
}

function parseQuoteParams(url) {
  const p = url.searchParams;
  return {
    amount: Number(p.get('amount') || p.get('a') || 34.5),
    currency: (p.get('currency') || p.get('c') || 'MYR').toUpperCase(),
    tokenSymbol: (p.get('token') || p.get('t') || 'SOL').toUpperCase(),
    merchant: p.get('merchant') || p.get('m') || 'Kopi & Co.',
    item: p.get('item') || p.get('i') || 'Two flat whites'
  };
}

function compactLink(origin, params) {
  const u = new URL('/demo', origin);
  u.searchParams.set('a', String(params.amount));
  u.searchParams.set('c', params.currency);
  u.searchParams.set('m', String(params.merchant).slice(0, 48));
  u.searchParams.set('i', String(params.item).slice(0, 56));
  return u.toString();
}

async function quotePayload({ params, env, mode, origin }) {
  const resolved = await resolveSnapshot(env, mode);
  const q = buildQuote({ snapshot: resolved.snapshot, ...params });
  q.provenance.source = resolved.source;
  if (resolved.degraded) q.provenance.degraded = resolved.reason || true;
  const payUri = solanaPayUri({
    amountUsdc: q.usdcAmount,
    label: q.merchant,
    message: `${q.item} · ${q.fiatDisplay}`,
    memo: `TILL ${q.merchant}`
  });
  const blink = blinkUrl(origin, params);
  const tokenSafety = Object.fromEntries(
    TOKENS.map((t) => {
      const tq = buildQuote({ snapshot: resolved.snapshot, amount: params.amount, currency: params.currency, tokenSymbol: t.symbol });
      return [t.symbol, { tier: tq.safety.tier, cost: tq.safety.swapCostDisplay }];
    })
  );
  return {
    ...q,
    qr: qrSvg(payUri, { size: 228, margin: 4, label: `Scan to pay ${q.merchant} ${q.fiatDisplay}` }),
    linkQr: qrSvg(compactLink(origin, params), { size: 188, margin: 4, label: `Payment link for ${q.merchant}` }),
    payUri,
    blink,
    tokenSafety,
    mode,
    actionUrl: `${origin}/api/actions/pay?amount=${encodeURIComponent(params.amount)}&currency=${encodeURIComponent(params.currency)}&token=${encodeURIComponent(params.tokenSymbol)}&merchant=${encodeURIComponent(params.merchant)}&item=${encodeURIComponent(params.item)}`
  };
}

export async function handleRequest(request, env = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const mode = url.searchParams.get('mode') === 'live' ? 'live' : 'demo';
  const origin = originOf(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'access-control-max-age': '86400' } });
  }

  if (path === '/api/health') {
    return json(await health(env, mode), 200, cors);
  }

  if (path === '/api/quote') {
    try {
      const params = parseQuoteParams(url);
      return json(await quotePayload({ params, env, mode, origin }), 200, cors);
    } catch (err) {
      return json({ error: 'invalid_quote', message: err.message }, 400, cors);
    }
  }

  if (path === '/api/token-check') {
    const mint = (url.searchParams.get('mint') || '').trim();
    const known = TOKEN_BY_MINT[mint];
    if (!mint) return json({ known: false, reason: 'missing_mint' }, 400, cors);
    if (!known) {
      return json({ known: false, mint, message: 'Unknown token. Use USDC or SOL for a safe payment.' }, 200, cors);
    }
    const resolved = await resolveSnapshot(env, mode);
    const q = buildQuote({ snapshot: resolved.snapshot, amount: 1, currency: 'USD', tokenSymbol: known.symbol });
    return json(
      {
        known: true,
        symbol: known.symbol,
        name: known.name,
        mint: known.mint,
        decimals: known.decimals,
        price_usd: q.token.priceUsd,
        safety: q.safety.tier,
        swap_cost_usd: q.safety.swapCostUsd,
        depth_usd: q.safety.depthUsd,
        provenance: q.provenance
      },
      200,
      cors
    );
  }

  if (path === '/api/checkout/tx') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
    try {
      const body = await request.json();
      const params = {
        amount: Number(body.amount),
        currency: String(body.currency || 'USD').toUpperCase(),
        tokenSymbol: String(body.token || 'USDC').toUpperCase(),
        merchant: String(body.merchant || 'TILL merchant'),
        item: String(body.item || 'Counter order')
      };
      const resolved = await resolveSnapshot(env, mode);
      const q = buildQuote({ snapshot: resolved.snapshot, ...params });
      const tx = transactionPreview({ quote: q });
      return json({ ...tx, quote: q, action_version: ACTION_VERSION }, 200, cors);
    } catch (err) {
      return json({ error: 'invalid_checkout', message: err.message }, 400, cors);
    }
  }

  if (path === '/actions.json') {
    return json(ACTIONS_JSON, 200, {
      ...cors,
      'x-action-version': ACTION_VERSION,
      'access-control-allow-origin': '*'
    });
  }

  if (path === '/api/actions/pay') {
    const params = parseQuoteParams(url);
    if (request.method === 'GET') {
      try {
        const resolved = await resolveSnapshot(env, mode);
        const q = buildQuote({ snapshot: resolved.snapshot, ...params });
        const meta = actionMetadata({ origin, params, quote: q });
        return json(meta, 200, {
          ...cors,
          'x-action-version': ACTION_VERSION,
          'x-blockchain-ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store'
        });
      } catch (err) {
        return json({ error: 'invalid_action', message: err.message }, 400, cors);
      }
    }
    if (request.method === 'POST') {
      try {
        let body = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }
        if (!body.account || typeof body.account !== 'string') {
          return json({ error: 'missing_account', message: 'Wallet account is required.' }, 400, cors);
        }
        const resolved = await resolveSnapshot(env, mode);
        const q = buildQuote({ snapshot: resolved.snapshot, ...params });
        const tx = transactionPreview({ quote: q });
        return json(
          {
            ...tx,
            quote: q,
            action_version: ACTION_VERSION,
            account: body.account
          },
          200,
          { ...cors, 'x-action-version': ACTION_VERSION, 'x-blockchain-ids': 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' }
        );
      } catch (err) {
        return json({ error: 'invalid_action', message: err.message }, 400, cors);
      }
    }
    return json({ error: 'method_not_allowed' }, 405, cors);
  }

  if (path === '/icon.svg') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#f8f6f1"/><rect x="12" y="18" width="40" height="32" rx="7" fill="none" stroke="#14211e" stroke-width="3"/><path d="M12 28h40" stroke="#14211e" stroke-width="3"/><path d="M21 37h22" stroke="#0d8a5f" stroke-width="4" stroke-linecap="round"/></svg>`;
    return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
  }

  if (path === '/' || path === '/demo') {
    try {
      const params = parseQuoteParams(url);
      const payload = await quotePayload({ params, env, mode, origin });
      return new Response(
        renderPage({ quote: payload, mode, origin, tokenSafety: payload.tokenSafety, linkQr: payload.linkQr }),
        { status: 200, headers: HTML_HEADERS }
      );
    } catch (err) {
      return new Response(`TILL could not load this checkout: ${err.message}`, { status: 400, headers: HTML_HEADERS });
    }
  }

  if (path === '/video') {
    const videoUrl = 'https://github.com/adityawirawan002/till-solana-pay/releases/download/v1.0.0/till-demo.webm';
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TILL — Product Walkthrough</title><style>body{margin:0;background:#f8f6f1;color:#14211e;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:flex;flex-direction:column;align-items:center;min-height:100vh;padding:24px;box-sizing:border-box}header{width:100%;max-width:1080px;display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid rgba(20,33,30,.1)}a{color:#0d8a5f;text-decoration:none;font-weight:600}video{width:100%;max-width:1080px;border-radius:16px;border:1px solid rgba(20,33,30,.12);box-shadow:0 18px 44px -24px rgba(20,33,30,.28);background:#14211e}footer{margin-top:14px;color:#4b5b56;font-size:12px}</style></head><body><header><div><strong>TILL</strong> · Price in your local currency. Get paid in USDC.</div><div><a href="/?mode=live">Open Live Checkout</a> &nbsp;·&nbsp; <a href="/?mode=demo">Open Demo Mode</a></div></header><video controls autoplay muted playsinline src="${videoUrl}"></video><footer>Data provided by CoinGecko · On-chain data provided by GeckoTerminal · No private keys ever held by TILL</footer></body></html>`;
    return new Response(html, { status: 200, headers: HTML_HEADERS });
  }

  if (path === '/favicon.ico') {
    return new Response(null, { status: 204 });
  }

  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
}

export { MERCHANT_WALLET, TOKEN_BY_SYMBOL, FIAT_BY_CODE };
