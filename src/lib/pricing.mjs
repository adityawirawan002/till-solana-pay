// Pure pricing math. No network, no clock, no randomness.
import { FIAT_BY_CODE, TOKEN_BY_SYMBOL, USDC } from './tokens.mjs';

const DEX_FEE = 0.0025; // 0.25% typical Solana routed swap fee
const MIN_COST_USD = 0.002;
const SAFE_COST_PCT = 0.005;
const CAUTION_COST_PCT = 0.02;
const SAFE_DEPTH_USD = 250_000;
const CAUTION_DEPTH_USD = 25_000;

const round = (n, d = 2) => {
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON) * f) / f;
};

export function fiatPerUsd(snapshot, currency) {
  const code = String(currency || '').toUpperCase();
  const row = snapshot?.prices?.['usd-coin'];
  const rate = row?.[code.toLowerCase()];
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(`No USDC rate for ${code}`);
  }
  return rate;
}

export function tokenUsdPrice(snapshot, symbol) {
  const token = TOKEN_BY_SYMBOL[symbol];
  if (!token) throw new Error(`Unknown token ${symbol}`);
  if (symbol === 'USDC') return 1;
  const row = snapshot?.prices?.[token.id];
  const usd = row?.usd;
  if (!Number.isFinite(usd) || usd <= 0) throw new Error(`No USD price for ${symbol}`);
  return usd;
}

const DEX_LABELS = {
  'raydium-clmm': 'Raydium',
  raydium: 'Raydium',
  orca: 'Orca',
  meteora: 'Meteora',
  zerofi: 'ZeroFi',
  'pump-fun': 'Pump.fun',
  pancakeswap: 'PancakeSwap',
  byreal: 'Byreal'
};

export function dexLabel(id) {
  if (!id) return 'Solana pool';
  return DEX_LABELS[id] || String(id).replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// Prefer pools whose pair is denominated in a major asset. A pool where the
// requested token is merely the quote side tells us nothing about its liquidity.
const LIQUID_QUOTES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'So11111111111111111111111111111111111111112', // SOL
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB' // USDT
]);

export const NATIVE_SAFE = new Set(['USDC', 'SOL']);

export function depthFor(snapshot, symbol) {
  if (NATIVE_SAFE.has(symbol)) {
    return { depthUsd: 0, dexes: ['Jupiter'], topPool: null, poolCount: 0, native: true };
  }
  const token = TOKEN_BY_SYMBOL[symbol];
  const rows = snapshot?.verified_pools?.[symbol] || snapshot?.pools?.[symbol] || [];
  const major = rows.filter((p) => p.base_token === `solana_${token.mint}`);
  const pools = [...(major.length ? major : rows)].sort(
    (a, b) => (Number(b.reserve_usd) || 0) - (Number(a.reserve_usd) || 0)
  );
  const top = pools[0] || null;
  // Pool reserve covers both sides; use half as a conservative token-side depth.
  const depthUsd = top ? (Number(top.reserve_usd) || 0) / 2 : 0;
  const dexes = [...new Set(pools.slice(0, 5).map((p) => dexLabel(p.dex)))];
  return { depthUsd, dexes, topPool: top, poolCount: pools.length, native: false };
}

export function estimateSwapCost(usdAmount, depthUsd) {
  const amount = Math.max(0, Number(usdAmount) || 0);
  const depth = Math.max(0, Number(depthUsd) || 0);
  const impact = depth > 0 ? amount / depth : 1; // constant-product first-order price impact
  const pct = DEX_FEE + impact;
  const usd = Math.max(MIN_COST_USD, amount * pct);
  return { usd: round(usd, 4), pct, impact, feePct: DEX_FEE };
}

export function classifySafety({ symbol, swapCostPct, depthUsd }) {
  if (symbol === 'USDC') {
    return {
      tier: 'safe',
      label: 'Safe to pay',
      headline: 'Safe to pay',
      detail: 'No swap needed. The merchant receives USDC directly.',
      symbol: 'USDC'
    };
  }
  if (symbol === 'SOL') {
    return {
      tier: 'safe',
      label: 'Safe to pay',
      headline: 'Safe to pay',
      detail: 'Native Solana asset. Routes through deep Jupiter liquidity.',
      symbol: 'SOL'
    };
  }
  if (swapCostPct > CAUTION_COST_PCT || depthUsd < CAUTION_DEPTH_USD) {
    return {
      tier: 'avoid',
      reason: depthUsd < CAUTION_DEPTH_USD && swapCostPct <= CAUTION_COST_PCT ? 'depth' : 'cost',
      label: 'Thin market',
      headline: 'Heads up: thin market',
      detail: 'Pay with USDC or SOL instead to avoid a costly swap.',
      symbol
    };
  }
  if (swapCostPct > SAFE_COST_PCT || depthUsd < SAFE_DEPTH_USD) {
    const depthDriven = swapCostPct <= SAFE_COST_PCT;
    return {
      tier: 'caution',
      label: depthDriven ? 'Smaller market' : 'Higher swap cost',
      headline: depthDriven ? 'Smaller market' : 'Small extra swap cost',
      detail: depthDriven
        ? 'This token trades in a smaller market. USDC or SOL gives the most predictable price.'
        : 'This token is less liquid. USDC or SOL would cost less to swap.',
      reason: depthDriven ? 'depth' : 'cost',
      symbol
    };
  }
  return {
    tier: 'safe',
    label: 'Safe to pay',
    headline: 'Safe to pay',
    detail: 'Deep liquidity. The swap should fill close to the quoted price.',
    symbol
  };
}

export function plainCost(usd) {
  const cents = Math.max(0, Number(usd) || 0);
  if (cents < 0.01) return 'under $0.01';
  return `$${cents.toFixed(2)}`;
}

export function quote({ snapshot, amount, currency, tokenSymbol = 'USDC', merchant, item, provenance }) {
  const code = String(currency || 'USD').toUpperCase();
  const fiat = FIAT_BY_CODE[code];
  if (!fiat) throw new Error(`Unsupported currency ${code}`);
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error('Amount must be greater than zero');
  const symbol = String(tokenSymbol || 'USDC').toUpperCase();
  const token = TOKEN_BY_SYMBOL[symbol];
  if (!token) throw new Error(`Unsupported token ${symbol}`);

  const fx = fiatPerUsd(snapshot, code);
  const usdAmount = value / fx;
  const usdcAmount = round(usdAmount, 6);
  const price = tokenUsdPrice(snapshot, symbol);
  const tokenAmount = usdcAmount / price;
  const depth = depthFor(snapshot, symbol);
  const depthUsd = depth.native ? Infinity : depth.depthUsd;
  const { dexes, topPool, poolCount } = depth;
  const cost = estimateSwapCost(usdcAmount, depthUsd);
  const safety = classifySafety({ symbol, swapCostPct: cost.pct, depthUsd });
  const decimals = symbol === 'BONK' ? 0 : symbol === 'SOL' ? 4 : 2;
  const tokenDisplay = tokenAmount.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'BONK' ? 0 : 2,
    maximumFractionDigits: decimals
  });

  return {
    currency: code,
    currencyName: fiat.name,
    fiatAmount: value,
    fiatDisplay: `${code} ${value.toLocaleString('en-US', {
      minimumFractionDigits: fiat.decimals,
      maximumFractionDigits: fiat.decimals
    })}`,
    fx,
    usdAmount: round(usdAmount, 6),
    usdcAmount,
    usdcDisplay: `$${usdcAmount.toFixed(2)}`,
    token: {
      symbol,
      name: token.name,
      mint: token.mint,
      decimals: token.decimals,
      priceUsd: price,
      amount: tokenAmount,
      display: `${tokenDisplay} ${symbol}`
    },
    safety: {
      ...safety,
      swapCostUsd: cost.usd,
      swapCostPct: cost.pct,
      swapCostDisplay: plainCost(cost.usd),
      depthUsd: depth.native ? null : depthUsd,
      dexes,
      topPool: depth.native || !topPool ? null : { name: topPool.name, dex: topPool.dex, dexLabel: dexLabel(topPool.dex), reserveUsd: topPool.reserve_usd },
      poolCount
    },
    merchant: merchant || 'Kopi & Co.',
    item: item || 'Counter order',
    provenance: provenance || {
      source: 'demo',
      endpoint: 'fixtures/snapshot.json',
      as_of: snapshot.captured_at,
      slot: snapshot.slot
    }
  };
}

export const _internals = {
  DEX_FEE,
  SAFE_COST_PCT,
  CAUTION_COST_PCT,
  SAFE_DEPTH_USD,
  CAUTION_DEPTH_USD
};
