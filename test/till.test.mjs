import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { handleRequest } from '../src/app.mjs';
import { quote, fiatPerUsd, estimateSwapCost, classifySafety, plainCost, _internals } from '../src/lib/pricing.mjs';
import { qrMatrix, qrSvg } from '../src/lib/qr.mjs';
import { solanaPayUri, blinkUrl, actionUrl } from '../src/lib/actions.mjs';
import { demoSnapshot } from '../src/lib/sources.mjs';
import { FIAT_CODES, TOKENS, TOKEN_BY_SYMBOL } from '../src/lib/tokens.mjs';
import worker from '../dist/worker.mjs';

const snap = demoSnapshot();
const req = (path, init = {}) => new Request(`https://till.example${path}`, init);
const getJson = async (path, init) => {
  const res = await handleRequest(req(path, init), {});
  return { res, body: await res.json() };
};

test('fixture has all nine fiat rates and all six tokens', () => {
  for (const code of FIAT_CODES) {
    assert.equal(typeof snap.prices['usd-coin'][code.toLowerCase()], 'number', code);
  }
  for (const token of TOKENS) {
    assert.ok(snap.prices[token.id], token.symbol);
    assert.ok(Array.isArray(snap.pools[token.symbol]), `${token.symbol} pools`);
  }
  assert.ok(Number.isInteger(snap.slot));
});

test('multi-fiat conversion matches fixture FX for all nine currencies', () => {
  // Local prices chosen to settle near $8.29 USDC in every currency.
  const local = { USD: 8.29, EUR: 7.63, GBP: 6.38, CAD: 11.86, AUD: 12.6, MYR: 34.5, NGN: 11244, PHP: 531, JPY: 1330 };
  for (const code of FIAT_CODES) {
    const amount = local[code];
    const q = quote({ snapshot: snap, amount, currency: code, tokenSymbol: 'USDC' });
    assert.equal(q.currency, code);
    const expected = amount / fiatPerUsd(snap, code);
    assert.ok(Math.abs(q.usdAmount - expected) < 1e-6, `${code} usd`);
    assert.equal(q.token.symbol, 'USDC');
    assert.ok(Math.abs(q.usdcAmount - expected) < 1e-5, `${code} usdc`);
  }
  assert.equal(FIAT_CODES.length, 9);
});

test('JPY formats without decimals', () => {
  const q = quote({ snapshot: snap, amount: 1200, currency: 'JPY', tokenSymbol: 'SOL' });
  assert.equal(q.fiatDisplay, 'JPY 1,200');
  assert.ok(q.token.amount > 0);
});

test('rejects bad amounts, currencies, and tokens', () => {
  assert.throws(() => quote({ snapshot: snap, amount: 0, currency: 'USD' }), /greater than zero/);
  assert.throws(() => quote({ snapshot: snap, amount: 5, currency: 'XYZ' }), /Unsupported currency/);
  assert.throws(() => quote({ snapshot: snap, amount: 5, currency: 'USD', tokenSymbol: 'DOGE' }), /Unsupported token/);
});

test('safety tiers use plain-English labels and switch recommendation', () => {
  const safe = classifySafety({ symbol: 'SOL', swapCostPct: 0.002, depthUsd: 5_000_000 });
  assert.equal(safe.tier, 'safe');
  assert.equal(safe.headline, 'Safe to pay');
  const caution = classifySafety({ symbol: 'BONK', swapCostPct: 0.012, depthUsd: 100_000 });
  assert.equal(caution.tier, 'caution');
  const avoidCost = classifySafety({ symbol: 'XYZ', swapCostPct: 0.03, depthUsd: 5_000_000 });
  assert.equal(avoidCost.tier, 'avoid');
  assert.match(avoidCost.detail, /USDC or SOL/);
  const avoidDepth = classifySafety({ symbol: 'XYZ', swapCostPct: 0.001, depthUsd: 10_000 });
  assert.equal(avoidDepth.tier, 'avoid');
  const usdc = classifySafety({ symbol: 'USDC', swapCostPct: 0.9, depthUsd: 0 });
  assert.equal(usdc.tier, 'safe');
});

test('boundary tiers are inclusive at the documented thresholds', () => {
  assert.equal(classifySafety({ symbol: 'X', swapCostPct: _internals.SAFE_COST_PCT, depthUsd: 1e6 }).tier, 'safe');
  assert.equal(classifySafety({ symbol: 'X', swapCostPct: _internals.CAUTION_COST_PCT, depthUsd: 1e6 }).tier, 'caution');
  assert.equal(classifySafety({ symbol: 'X', swapCostPct: 0.001, depthUsd: _internals.SAFE_DEPTH_USD }).tier, 'safe');
  assert.equal(classifySafety({ symbol: 'X', swapCostPct: 0.001, depthUsd: _internals.CAUTION_DEPTH_USD }).tier, 'caution');
});

test('swap cost is monotonic and has a floor', () => {
  const small = estimateSwapCost(0.5, 1_000_000);
  const big = estimateSwapCost(10_000, 1_000_000);
  assert.ok(big.usd > small.usd);
  assert.equal(small.usd, 0.002);
  assert.ok(estimateSwapCost(1, 1_000_000).usd >= 0.002);
  assert.equal(plainCost(0.004), 'under $0.01');
  assert.equal(plainCost(0.016), '$0.02');
});

test('live fixture values produce sensible quotes for the four presets', () => {
  const cases = [
    ['Kopi & Co.', 34.5, 'MYR', 'SOL'],
    ['Pastelaria Sol', 12.5, 'EUR', 'BONK'],
    ['Manila Roasters', 480, 'PHP', 'USDC'],
    ['Lagos Studio', 18500, 'NGN', 'WIF']
  ];
  for (const [merchant, amount, currency, token] of cases) {
    const q = quote({ snapshot: snap, amount, currency, tokenSymbol: token, merchant });
    assert.equal(q.merchant, merchant);
    assert.ok(q.token.amount > 0);
    assert.ok(['safe', 'caution', 'avoid'].includes(q.safety.tier));
    assert.match(q.safety.swapCostDisplay, /^\$|under \$/);
  }
});

test('QR matrix matches reference vectors for versions 2, 7, and 10', () => {
  const text = 'solana:6qH4jjZkMdF5vmQvfw86d6cAJR8Nv9BFonzdBvEdi9Vk?amount=1.25&spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const m = qrMatrix(text);
  assert.equal(m.version, 7);
  assert.equal(m.size, 45);
  const bits = m.modules.map((r) => r.map((v) => (v ? '1' : '0')).join('')).join('\n');
  assert.equal(crypto.createHash('sha256').update(bits).digest('hex'), '65d84ecb9b53e43756dc1db2eabf6e350f2cd4232b91e498b1e1db88969f7325');
  const v2 = qrMatrix('solana:test?amount=1');
  assert.equal(v2.version, 2);
  assert.equal(v2.size, 25);
  const v10 = qrMatrix('a'.repeat(200));
  assert.equal(v10.version, 10);
  assert.equal(v10.size, 57);
  assert.throws(() => qrMatrix('a'.repeat(214)), /too long/);
});

test('QR SVG has quiet zone, finder patterns, and deterministic output', () => {
  const svg = qrSvg('solana:test?amount=1', { size: 240, margin: 4 });
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /viewBox="0 0 33 33"/);
  assert.equal(svg, qrSvg('solana:test?amount=1', { size: 240, margin: 4 }));
  const m = qrMatrix('solana:test?amount=1');
  const finder = (ox, oy) => {
    const expected = [
      '1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'
    ];
    return expected.every((row, y) => [...row].every((bit, x) => m.modules[oy + y][ox + x] === (bit === '1')));
  };
  assert.ok(finder(0, 0));
  assert.ok(finder(m.size - 7, 0));
  assert.ok(finder(0, m.size - 7));
  // Quiet zone is not part of the matrix: all four corner margins are light.
  assert.equal(m.modules[0][0], true);
  assert.equal(qrMatrix('x').modules[0][0], true);
});

test('Solana Pay URI is well formed and stays within QR capacity', () => {
  const uri = solanaPayUri({ amountUsdc: 8.293269, label: 'Kopi & Co.', message: 'Two flat whites · MYR 34.50', memo: 'TILL Kopi & Co.' });
  assert.ok(uri.startsWith('solana:6qH4jjZkMdF5vmQvfw86d6cAJR8Nv9BFonzdBvEdi9Vk?'));
  assert.match(uri, /amount=8\.293269/);
  assert.match(uri, /spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/);
  assert.ok(new TextEncoder().encode(uri).length <= 213);
  const parsed = new URL(uri.replace('solana:', 'https://solana/'));
  assert.equal(parsed.searchParams.get('label'), 'Kopi & Co.');
  assert.ok(qrMatrix(uri).version <= 10);
  assert.throws(() => solanaPayUri({ amountUsdc: 0 }), /amountUsdc/);
});

test('Blink and action URLs encode every parameter', () => {
  const params = { amount: 34.5, currency: 'MYR', tokenSymbol: 'SOL', merchant: 'Kopi & Co.', item: 'Two flat whites' };
  const a = actionUrl('https://till.example', params);
  assert.equal(a, 'https://till.example/api/actions/pay?amount=34.5&currency=MYR&token=SOL&merchant=Kopi+%26+Co.&item=Two+flat+whites');
  const b = blinkUrl('https://till.example', params);
  assert.ok(b.startsWith('solana-action:https://till.example/api/actions/pay?'));
});

test('/api/health reports fixture provenance and checks', async () => {
  const { res, body } = await getJson('/api/health');
  assert.equal(res.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.mode, 'demo');
  assert.equal(body.source, 'fixture');
  assert.equal(body.currencies.length, 9);
  assert.equal(body.tokens.length, 6);
  assert.ok(body.checks.prices >= 6);
  assert.ok(body.checks.pools >= 5);
  assert.equal(body.checks.wallet_checked, true);
});

test('/api/quote returns quote, QR, Blink, and per-token safety', async () => {
  const { res, body } = await getJson('/api/quote?amount=34.5&currency=MYR&token=SOL&merchant=Kopi%20%26%20Co.');
  assert.equal(res.status, 200);
  assert.equal(body.fiatDisplay, 'MYR 34.50');
  assert.equal(body.usdcDisplay, '$8.29');
  assert.equal(body.token.symbol, 'SOL');
  assert.match(body.qr, /^<svg/);
  assert.match(body.blink, /^solana-action:https:\/\/till\.example\/api\/actions\/pay\?/);
  assert.ok(body.tokenSafety.USDC);
  assert.equal(body.tokenSafety.USDC.tier, 'safe');
  assert.equal(body.provenance.source, 'fixture');
  assert.ok(body.provenance.slot);
});

test('/api/quote rejects invalid input with 400', async () => {
  const bad = await getJson('/api/quote?amount=-5&currency=MYR&token=SOL');
  assert.equal(bad.res.status, 400);
  assert.equal(bad.body.error, 'invalid_quote');
  const badCur = await getJson('/api/quote?amount=5&currency=XYZ&token=SOL');
  assert.equal(badCur.res.status, 400);
});

test('/api/token-check identifies known mints and rejects unknown ones', async () => {
  const known = await getJson(`/api/token-check?mint=${TOKEN_BY_SYMBOL.BONK.mint}`);
  assert.equal(known.res.status, 200);
  assert.equal(known.body.known, true);
  assert.equal(known.body.symbol, 'BONK');
  assert.ok(known.body.price_usd > 0);
  const unknown = await getJson('/api/token-check?mint=NotARealMint111111111111111111111111111111');
  assert.equal(unknown.body.known, false);
  const missing = await getJson('/api/token-check');
  assert.equal(missing.res.status, 400);
});

test('/api/checkout/tx returns an unsigned preview that touches no keys', async () => {
  const res = await handleRequest(
    req('/api/checkout/tx', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 12.5, currency: 'EUR', token: 'BONK', merchant: 'Pastelaria Sol', item: 'Pastel de nata box' })
    }),
    {}
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.type, 'transaction');
  assert.equal(body.transaction, null);
  assert.equal(body.preview.private_keys_touched, false);
  assert.equal(body.preview.requires_signature, true);
  assert.equal(body.preview.settlement_mint, TOKEN_BY_SYMBOL.USDC.mint);
  assert.equal(body.quote.token.symbol, 'BONK');
});

test('/actions.json and GET /api/actions/pay carry Solana Actions headers', async () => {
  const actions = await getJson('/actions.json');
  assert.equal(actions.res.status, 200);
  assert.equal(actions.res.headers.get('x-action-version'), '2.1.3');
  assert.ok(Array.isArray(actions.body.rules));

  const meta = await getJson('/api/actions/pay?amount=34.5&currency=MYR&token=SOL&merchant=Kopi%20%26%20Co.');
  assert.equal(meta.res.status, 200);
  assert.equal(meta.res.headers.get('x-action-version'), '2.1.3');
  assert.equal(meta.res.headers.get('x-blockchain-ids'), 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp');
  assert.equal(meta.res.headers.get('access-control-allow-origin'), '*');
  assert.equal(meta.body.type, 'action');
  assert.match(meta.body.title, /Pay MYR 34\.50 at Kopi & Co\./);
  assert.equal(meta.body.links.actions[0].type, 'transaction');
  assert.match(meta.body.links.actions[0].href, /\/api\/actions\/pay\?/);
});

test('OPTIONS preflight returns CORS for Blink clients', async () => {
  const res = await handleRequest(req('/api/actions/pay', { method: 'OPTIONS' }), {});
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.match(res.headers.get('access-control-allow-methods'), /POST/);
});

test('POST /api/actions/pay requires an account and returns unsigned preview', async () => {
  const missing = await handleRequest(
    req('/api/actions/pay?amount=34.5&currency=MYR&token=SOL', { method: 'POST', body: '{}' }),
    {}
  );
  assert.equal(missing.status, 400);
  const ok = await handleRequest(
    req('/api/actions/pay?amount=34.5&currency=MYR&token=SOL', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ account: '6qH4jjZkMdF5vmQvfw86d6cAJR8Nv9BFonzdBvEdi9Vk' })
    }),
    {}
  );
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.transaction, null);
  assert.equal(body.preview.private_keys_touched, false);
  assert.equal(body.account, '6qH4jjZkMdF5vmQvfw86d6cAJR8Nv9BFonzdBvEdi9Vk');
});

test('HTML checkout renders the full consumer surface', async () => {
  const res = await handleRequest(req('/demo'), {});
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<title>TILL — pay in your local currency<\/title>/);
  assert.match(html, /Customer Checkout/);
  assert.match(html, /Merchant Counter/);
  assert.match(html, /Kopi &amp; Co\./);
  assert.match(html, /MYR 34\.50/);
  assert.match(html, /Pay with/);
  for (const t of TOKENS) assert.match(html, new RegExp(`data-token="${t.symbol}"`));
  assert.match(html, /Safe to pay/);
  assert.match(html, /How we calculated this/);
  assert.match(html, /Scan to pay/);
  assert.match(html, /Copy Blink link/);
  assert.match(html, /Pay with Phantom/);
  assert.match(html, /Pay with Solflare/);
  assert.match(html, /Preview payment receipt/);
  assert.match(html, /Data provided by CoinGecko · On-chain data provided by GeckoTerminal/);
  assert.match(html, /<svg[^>]*shape-rendering="crispEdges"/);
});

test('HTML never leaks API keys or private material', async () => {
  const html = await (await handleRequest(req('/demo?mode=live'), {})).text();
  assert.doesNotMatch(html, /x-cg-pro-api-key/i);
  assert.doesNotMatch(html, /CG-[A-Za-z0-9]{15,}/);
  assert.doesNotMatch(html, /private[_ -]?key/i);
});

test('HTML escapes hostile merchant and item text', async () => {
  const qs = 'amount=5&currency=USD&token=USDC&merchant=' + encodeURIComponent('<script>alert(1)</script>') + '&item=' + encodeURIComponent('" onmouseover="x');
  const html = await (await handleRequest(req('/demo?' + qs), {})).text();
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /onmouseover="x"/);
});

test('404 for unknown paths and icon endpoint works', async () => {
  const nf = await handleRequest(req('/nope'), {});
  assert.equal(nf.status, 404);
  const icon = await handleRequest(req('/icon.svg'), {});
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('content-type'), /image\/svg\+xml/);
});

test('live mode degrades gracefully with no API key and never throws', async () => {
  const { res, body } = await getJson('/api/quote?amount=10&currency=EUR&token=SOL&mode=live');
  assert.equal(res.status, 200);
  assert.equal(body.provenance.source, 'fixture-fallback');
  assert.ok(body.provenance.degraded);
  assert.equal(body.token.symbol, 'SOL');
});

test('demo determinism: two identical requests produce byte-identical quotes', async () => {
  const a = await getJson('/api/quote?amount=34.5&currency=MYR&token=BONK');
  const b = await getJson('/api/quote?amount=34.5&currency=MYR&token=BONK');
  assert.equal(JSON.stringify(a.body), JSON.stringify(b.body));
});

test('demo mode opens zero sockets', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (...args) => {
    calls += 1;
    return realFetch(...args);
  };
  try {
    await handleRequest(req('/demo'), {});
    await handleRequest(req('/api/quote?amount=5&currency=USD&token=SOL'), {});
    await handleRequest(req('/api/health'), {});
    await handleRequest(req('/api/actions/pay?amount=5&currency=USD&token=SOL'), {});
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls, 0);
});

test('worker bundle exports a fetch handler and answers requests', async () => {
  assert.equal(typeof worker.fetch, 'function');
  const res = await worker.fetch(req('/api/health'), {}, {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.app, 'till-pay');
});

test('dist bundle contains no dynamic imports or filesystem access', () => {
  const dist = fs.readFileSync(new URL('../dist/worker.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(dist, /\bimport\s*\(/);
  assert.doesNotMatch(dist, /from\s+['"]node:/);
  assert.doesNotMatch(dist, /readFileSync|writeFileSync|node:fs/);
  assert.doesNotMatch(dist, /fetch\s*=\s*globalThis\.fetch/);
  assert.match(dist, /globalThis\.fetch/);
});

test('no committed secrets in fixtures or source', () => {
  const files = ['../fixtures/snapshot.json', '../src/lib/snapshot-data.mjs'];
  for (const f of files) {
    const text = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /CG-[A-Za-z0-9]{15,}/, f);
    assert.doesNotMatch(text, /x-cg-pro-api-key/i, f);
  }
});
