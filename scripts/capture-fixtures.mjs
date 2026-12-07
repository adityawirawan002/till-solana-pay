#!/usr/bin/env node
// Capture live CoinGecko Pro + Solana RPC snapshots into fixtures/snapshot.json.
// The API key is read from COINGECKO_API_KEY or the local secrets file, used in
// request headers only, and never written to disk or stdout.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOKENS, FIAT_CODES, MERCHANT_WALLET } from '../src/lib/tokens.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(root, 'fixtures', 'snapshot.json');
const secretPath = path.resolve(root, '..', '..', '..', '.secrets', 'coingecko_hackathon.json');

function loadKey() {
  if (process.env.COINGECKO_API_KEY) return process.env.COINGECKO_API_KEY;
  try {
    const raw = fs.readFileSync(secretPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.api_key === 'string') return parsed.api_key;
  } catch {
    /* no local secret: caller must supply COINGECKO_API_KEY */
  }
  return '';
}

const key = loadKey();
if (!key) {
  console.error('Missing COINGECKO_API_KEY (or .secrets/coingecko_hackathon.json).');
  process.exit(2);
}

const RPC = process.env.SOLANA_RPC_URL || 'https://solana-rpc.publicnode.com';
const headers = { accept: 'application/json', 'x-cg-pro-api-key': key };
const get = async (url) => {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.json();
};

const ids = TOKENS.map((t) => t.id).join(',');
const vs = FIAT_CODES.map((c) => c.toLowerCase()).join(',');
const prices = await get(
  `https://pro-api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=${vs}&include_last_updated_at=true`
);

const pools = {};
for (const token of TOKENS) {
  try {
    const data = await get(
      `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${token.mint}/pools?page=1`
    );
    const rows = (data.data || []).map((row) => {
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
    });
    pools[token.symbol] = rows.sort((x, y) => y.reserve_usd - x.reserve_usd).slice(0, 8);
  } catch (err) {
    pools[token.symbol] = [];
    console.error(`pools ${token.symbol}: ${err.message}`);
  }
}

const tokenInfo = {};
for (const token of TOKENS) {
  try {
    const data = await get(
      `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${token.mint}/info`
    );
    const a = data.data?.attributes || {};
    tokenInfo[token.symbol] = {
      name: a.name,
      symbol: a.symbol,
      decimals: a.decimals,
      gt_score: a.gt_score,
      gt_verified: a.gt_verified,
      holders: a.holders?.count ?? null,
      mint_authority: a.mint_authority ?? null,
      freeze_authority: a.freeze_authority ?? null
    };
  } catch (err) {
    tokenInfo[token.symbol] = null;
    console.error(`info ${token.symbol}: ${err.message}`);
  }
}

const rpc = async (method, params) => {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  if (!res.ok) throw new Error(`RPC ${method} -> HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC ${method}: ${json.error.message}`);
  return json.result;
};

const slot = await rpc('getSlot', [{ commitment: 'confirmed' }]);
let merchantAccount = null;
try {
  merchantAccount = await rpc('getAccountInfo', [MERCHANT_WALLET, { encoding: 'base64', commitment: 'confirmed' }]);
} catch (err) {
  console.error(`merchant account: ${err.message}`);
}

const snapshot = {
  captured_at: new Date().toISOString(),
  provenance: {
    prices: 'CoinGecko Pro /api/v3/simple/price',
    liquidity: 'CoinGecko Pro /api/v3/onchain/networks/solana/tokens/{mint}/pools',
    token_info: 'CoinGecko Pro /api/v3/onchain/networks/solana/tokens/{mint}/info',
    slot: 'Solana JSON-RPC getSlot',
    rpc: RPC.replace(/\/\/[^@]*@/, '//')
  },
  slot,
  prices,
  pools,
  verified_pools: Object.fromEntries(
    Object.entries(pools).map(([sym, rows]) => [
      sym,
      rows
        .filter((p) => {
          const token = TOKENS.find((t) => t.symbol === sym);
          return p.base_token === `solana_${token.mint}` || p.quote_token === `solana_${token.mint}`;
        })
        .sort((a, b) => {
          const score = (p) => {
            const token = TOKENS.find((t) => t.symbol === sym);
            const base = p.base_token === `solana_${token.mint}` ? 2 : 1;
            const major = ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'So11111111111111111111111111111111111111112'].includes(
              (p.base_token === `solana_${token.mint}` ? p.quote_token : p.base_token || '').replace(/^solana_/, '')
            )
              ? 1
              : 0;
            return base * 10 + major;
          };
          return score(b) - score(a) || b.reserve_usd - a.reserve_usd;
        })
        .slice(0, 8)
    ])
  ),
  token_info: tokenInfo,
  merchant: {
    wallet: MERCHANT_WALLET,
    exists: Boolean(merchantAccount?.value),
    lamports: merchantAccount?.value?.lamports ?? 0,
    owner: merchantAccount?.value?.owner ?? null
  }
};

fs.writeFileSync(out, `${JSON.stringify(snapshot, null, 2)}\n`);
const embedded = path.join(root, 'src', 'lib', 'snapshot-data.mjs');
fs.writeFileSync(
  embedded,
  `// Generated by scripts/capture-fixtures.mjs. Public market data only.\nexport const DEMO_SNAPSHOT = ${JSON.stringify(snapshot, null, 2)};\n`
);
const bytes = fs.statSync(out).size;
console.log(`wrote fixtures/snapshot.json ${bytes} bytes slot=${slot} captured_at=${snapshot.captured_at}`);
