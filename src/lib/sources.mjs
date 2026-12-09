// Market data sources: deterministic demo fixture + live CoinGecko Pro reads.
// Every result carries provenance. Live failures degrade instead of throwing.
import { DEMO_SNAPSHOT } from './snapshot-data.mjs';
import { TOKENS, FIAT_CODES } from './tokens.mjs';

const PRO = 'https://pro-api.coingecko.com/api/v3';
const CACHE_TTL = 60;
const DEFAULT_RPC = 'https://solana-rpc.publicnode.com';

// Cloudflare Workers requires fetch to be called as a free function.
const fetchOf = (env = {}) => env.__FETCH || ((...args) => globalThis.fetch(...args));

export function demoSnapshot() {
  return DEMO_SNAPSHOT;
}

async function cacheGet(key) {
  try {
    if (typeof caches === 'undefined' || !caches.default) return null;
    const hit = await caches.default.match(key);
    if (!hit) return null;
    return await hit.json();
  } catch {
    return null;
  }
}

async function cachePut(key, value) {
  try {
    if (typeof caches === 'undefined' || !caches.default) return;
    await caches.default.put(
      key,
      new Response(JSON.stringify(value), {
        headers: { 'content-type': 'application/json', 'cache-control': `max-age=${CACHE_TTL}` }
      })
    );
  } catch {
    /* cache is best-effort */
  }
}

async function proJson(path, key, fetchImpl) {
  const url = `${PRO}${path}`;
  const res = await fetchImpl(url, {
    headers: { accept: 'application/json', 'x-cg-pro-api-key': key }
  });
  if (!res.ok) {
    const err = new Error(`CoinGecko ${path.split('?')[0]} -> HTTP ${res.status}`);
    err.status = res.status;
    err.endpoint = path.split('?')[0];
    throw err;
  }
  return res.json();
}

async function rpc(method, params, rpcUrl, fetchImpl) {
  const res = await fetchImpl(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  if (!res.ok) throw new Error(`RPC ${method} -> HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC ${method}: ${json.error.message}`);
  return json.result;
}

function mapPool(row) {
  const a = row.attributes || {};
  return {
    id: row.id,
    name: a.name,
    address: a.address,
    dex: row.relationships?.dex?.data?.id || null,
    base_token: row.relationships?.base_token?.data?.id || null,
    quote_token: row.relationships?.quote_token?.data?.id || null,
    reserve_usd: Number(a.reserve_in_usd) || 0,
    volume_24h_usd: Number(a.volume_usd?.h24) || 0,
    base_price_usd: Number(a.base_token_price_usd) || 0,
    quote_price_usd: Number(a.quote_token_price_usd) || 0
  };
}

/** Raw CoinGecko onchain token row, with the exact endpoint used. */
export async function onchainToken(env = {}, mint) {
  const key = env.COINGECKO_API_KEY;
  if (!key) throw new Error('missing_api_key');
  const fetchImpl = fetchOf(env);
  const path = `/onchain/networks/solana/tokens/${mint}`;
  const body = await proJson(path, key, fetchImpl);
  const a = body?.data?.attributes || {};
  return {
    address: a.address || mint,
    name: a.name || null,
    symbol: a.symbol || null,
    decimals: a.decimals ?? null,
    price_usd: Number(a.price_usd) || null,
    total_reserve_in_usd: Number(a.total_reserve_in_usd) || null,
    market_cap_usd: Number(a.market_cap_usd) || null,
    fdv_usd: Number(a.fdv_usd) || null,
    volume_24h_usd: Number(a.volume_usd?.h24) || null,
    endpoint: `/api/v3${path}`,
    raw: a
  };
}

/** Live pool rows for any mint, sorted by reserve depth. */
export async function onchainPools(env = {}, mint, page = 1) {
  const key = env.COINGECKO_API_KEY;
  if (!key) throw new Error('missing_api_key');
  const fetchImpl = fetchOf(env);
  const path = `/onchain/networks/solana/tokens/${mint}/pools?page=${page}`;
  const body = await proJson(path, key, fetchImpl);
  const rows = (body.data || []).map(mapPool).sort((x, y) => y.reserve_usd - x.reserve_usd);
  return { rows, endpoint: `/api/v3/onchain/networks/solana/tokens/${mint}/pools` };
}

export async function liveSlot(env = {}) {
  const fetchImpl = fetchOf(env);
  const rpcUrl = env.SOLANA_RPC_URL || DEFAULT_RPC;
  try {
    return await rpc('getSlot', [{ commitment: 'confirmed' }], rpcUrl, fetchImpl);
  } catch {
    return null;
  }
}

export async function liveSnapshot(env = {}) {
  const key = env.COINGECKO_API_KEY;
  if (!key) {
    return { snapshot: demoSnapshot(), degraded: true, reason: 'missing_api_key' };
  }
  const fetchImpl = fetchOf(env);
  const rpcUrl = env.SOLANA_RPC_URL || DEFAULT_RPC;
  const cacheKey = new Request(`https://till.internal/live-snapshot/${new Date().toISOString().slice(0, 16)}`);
  const cached = await cacheGet(cacheKey);
  if (cached) return { snapshot: cached, degraded: false, cached: true };

  try {
    const ids = TOKENS.map((t) => t.id).join(',');
    const vs = FIAT_CODES.map((c) => c.toLowerCase()).join(',');
    const prices = await proJson(
      `/simple/price?ids=${ids}&vs_currencies=${vs}&include_last_updated_at=true`,
      key,
      fetchImpl
    );
    const pools = {};
    const verified = {};
    for (const token of TOKENS) {
      try {
        const { rows } = await onchainPools(env, token.mint);
        pools[token.symbol] = rows.slice(0, 8);
        verified[token.symbol] = rows
          .filter((p) => p.base_token === `solana_${token.mint}` || p.quote_token === `solana_${token.mint}`)
          .slice(0, 8);
      } catch {
        pools[token.symbol] = [];
        verified[token.symbol] = [];
      }
    }
    let slot = null;
    try {
      slot = await rpc('getSlot', [{ commitment: 'confirmed' }], rpcUrl, fetchImpl);
    } catch {
      slot = null;
    }
    const snapshot = {
      captured_at: new Date().toISOString(),
      provenance: {
        source: 'live',
        prices: 'CoinGecko Pro /api/v3/simple/price',
        liquidity: 'CoinGecko Pro /api/v3/onchain/networks/solana/tokens/{mint}/pools',
        slot: 'Solana JSON-RPC getSlot',
        endpoint: '/api/v3/simple/price'
      },
      slot,
      prices,
      pools,
      verified_pools: verified,
      token_info: {},
      merchant: { wallet: null, exists: null, lamports: 0, owner: null }
    };
    await cachePut(cacheKey, snapshot);
    return { snapshot, degraded: false, cached: false };
  } catch (err) {
    return { snapshot: demoSnapshot(), degraded: true, reason: err.message };
  }
}

export async function resolveSnapshot(env, mode) {
  if (mode === 'live') {
    const live = await liveSnapshot(env);
    if (!live.degraded) return { ...live, source: 'live' };
    return { ...live, source: 'fixture-fallback' };
  }
  return { snapshot: demoSnapshot(), degraded: false, source: 'fixture', cached: false };
}

export async function health(env = {}, mode = 'demo') {
  const snap = mode === 'live' ? await resolveSnapshot(env, 'live') : { snapshot: demoSnapshot(), source: 'fixture', degraded: false };
  const s = snap.snapshot;
  return {
    ok: true,
    app: 'till-pay',
    mode,
    source: snap.source,
    degraded: Boolean(snap.degraded),
    as_of: s.captured_at,
    slot: s.slot,
    currencies: FIAT_CODES,
    tokens: TOKENS.map((t) => t.symbol),
    checks: {
      prices: Object.keys(s.prices || {}).length,
      pools: Object.keys(s.pools || {}).filter((k) => (s.pools[k] || []).length > 0).length,
      wallet_checked: Boolean(s.merchant?.wallet)
    }
  };
}
