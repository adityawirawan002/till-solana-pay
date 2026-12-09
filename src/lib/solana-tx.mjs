// Zero-dependency Solana transaction builder for TILL.
// Builds *unsigned* legacy/v0 wire transactions. No private keys ever touch this code.

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ALPHABET_MAP = new Map([...ALPHABET].map((c, i) => [c, i]));

export const SYSTEM_PROGRAM = '11111111111111111111111111111111';
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const SOL_MINT = 'So11111111111111111111111111111111111111112';

export const DEFAULT_RPC_URLS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana.api.pocket.network',
  'https://solana-rpc.publicnode.com'
];

export const JUPITER_LITE = 'https://lite-api.jup.ag/swap/v1';

// ------------------------------------------------------------------ base58

export function base58Decode(str) {
  if (typeof str !== 'string' || !str.length) throw new Error('invalid base58');
  let num = 0n;
  for (const ch of str) {
    const v = ALPHABET_MAP.get(ch);
    if (v === undefined) throw new Error('invalid base58 character');
    num = num * 58n + BigInt(v);
  }
  const bytes = [];
  while (num > 0n) {
    bytes.unshift(Number(num & 0xffn));
    num >>= 8n;
  }
  for (const ch of str) {
    if (ch === '1') bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

export function base58Encode(bytes) {
  let num = 0n;
  for (const b of bytes) num = num * 256n + BigInt(b);
  let out = '';
  while (num > 0n) {
    out = ALPHABET[Number(num % 58n)] + out;
    num /= 58n;
  }
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  return '1'.repeat(zeros) + out;
}

export function isValidSolanaAddress(value) {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return false;
  try {
    const bytes = base58Decode(value);
    return bytes.length === 32 && base58Encode(bytes) === value;
  } catch {
    return false;
  }
}

// ------------------------------------------------------- ed25519 curve / PDA

const P = (1n << 255n) - 19n;
const D = mod(-121665n * modInv(121666n));
const SQRT_M1 = powMod(2n, (P - 1n) / 4n);

function mod(a) {
  const r = a % P;
  return r >= 0n ? r : r + P;
}
function powMod(base, exp) {
  let result = 1n;
  let b = mod(base);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = mod(result * b);
    b = mod(b * b);
    e >>= 1n;
  }
  return result;
}
function modInv(a) {
  return powMod(a, P - 2n);
}
function leToBigInt(bytes) {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]);
  return n;
}

/** True when compressed Edwards-Y bytes decode to a point on ed25519. */
export function isOnCurve(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) return false;
  const y = leToBigInt(bytes) & ((1n << 255n) - 1n);
  if (y >= P) return false;
  const y2 = mod(y * y);
  const u = mod(y2 - 1n);
  const v = mod(D * y2 + 1n);
  const x2 = mod(u * modInv(v));
  const x = powMod(x2, (P + 3n) / 8n);
  if (mod(x * x) === x2) return true;
  const x2b = mod(x * SQRT_M1);
  return mod(x2b * x2b) === x2;
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/** Solana findProgramAddress: first off-curve hash for bump 255..0. */
export async function findProgramAddress(seeds, programId) {
  const prog = base58Decode(programId);
  const marker = new TextEncoder().encode('ProgramDerivedAddress');
  for (let bump = 255; bump >= 0; bump--) {
    const parts = [...seeds.map((s) => (s instanceof Uint8Array ? s : new Uint8Array(s))), Uint8Array.of(bump), prog, marker];
    const total = parts.reduce((n, p) => n + p.length, 0);
    const buf = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { buf.set(p, off); off += p.length; }
    const hash = await sha256(buf);
    if (!isOnCurve(hash)) return { address: hash, bump };
  }
  throw new Error('no viable program address bump');
}

/** Associated Token Account address for owner + mint. */
export async function associatedTokenAddress(owner, mint, tokenProgram = TOKEN_PROGRAM) {
  const { address } = await findProgramAddress(
    [base58Decode(owner), base58Decode(tokenProgram), base58Decode(mint)],
    ATA_PROGRAM
  );
  return base58Encode(address);
}

// ------------------------------------------------------------ wire format

function shortVec(n) {
  const out = [];
  let v = n;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>= 7;
  }
  out.push(v);
  return Uint8Array.from(out);
}

function readShortVec(bytes, offset) {
  let value = 0;
  let shift = 0;
  let i = offset;
  while (i < bytes.length) {
    const b = bytes[i++];
    value |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value, offset: i };
    shift += 7;
    if (shift > 28) throw new Error('shortvec too long');
  }
  throw new Error('truncated shortvec');
}

function u32le(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}
function u64le(n) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
}
function concat(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

/**
 * Build a legacy (v0-compatible) unsigned transaction.
 * @param {{payer:string, blockhash:string, instructions:Array<{programId:string, keys:Array<{pubkey:string,isSigner?:boolean,isWritable?:boolean}>, data:Uint8Array}>}} input
 */
export function buildLegacyTransaction({ payer, blockhash, instructions }) {
  const metas = new Map();
  const add = (pubkey, isSigner, isWritable) => {
    const prev = metas.get(pubkey);
    if (prev) {
      prev.isSigner ||= Boolean(isSigner);
      prev.isWritable ||= Boolean(isWritable);
    } else {
      metas.set(pubkey, { pubkey, isSigner: Boolean(isSigner), isWritable: Boolean(isWritable) });
    }
  };
  add(payer, true, true);
  for (const ix of instructions) {
    add(ix.programId, false, false);
    for (const k of ix.keys) add(k.pubkey, k.isSigner, k.isWritable);
  }
  const ordered = [...metas.values()].sort((a, b) => {
    const rank = (m) => (m.isSigner ? (m.isWritable ? 0 : 1) : (m.isWritable ? 2 : 3));
    return rank(a) - rank(b);
  });
  // Payer must stay first even if another writable signer exists.
  const payerIdx = ordered.findIndex((m) => m.pubkey === payer);
  if (payerIdx > 0) ordered.unshift(...ordered.splice(payerIdx, 1));
  const index = new Map(ordered.map((m, i) => [m.pubkey, i]));
  const required = ordered.filter((m) => m.isSigner).length;
  const readonlySigned = ordered.filter((m) => m.isSigner && !m.isWritable).length;
  const readonlyUnsigned = ordered.filter((m) => !m.isSigner && !m.isWritable).length;

  const parts = [Uint8Array.of(required, readonlySigned, readonlyUnsigned), shortVec(ordered.length)];
  for (const m of ordered) parts.push(base58Decode(m.pubkey));
  parts.push(base58Decode(blockhash));
  parts.push(shortVec(instructions.length));
  for (const ix of instructions) {
    parts.push(Uint8Array.of(index.get(ix.programId)));
    parts.push(shortVec(ix.keys.length));
    for (const k of ix.keys) parts.push(Uint8Array.of(index.get(k.pubkey)));
    parts.push(shortVec(ix.data.length));
    parts.push(ix.data);
  }
  const message = concat(parts);
  return concat([shortVec(required), new Uint8Array(64 * required), message]);
}

export function systemTransfer({ from, to, lamports }) {
  return {
    programId: SYSTEM_PROGRAM,
    keys: [
      { pubkey: from, isSigner: true, isWritable: true },
      { pubkey: to, isSigner: false, isWritable: true }
    ],
    data: concat([u32le(2), u64le(lamports)])
  };
}

export function splTransfer({ source, destination, owner, amount }) {
  return {
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false }
    ],
    data: concat([Uint8Array.of(3), u64le(amount)])
  };
}

export function createAtaIdempotent({ payer, ata, owner, mint }) {
  return {
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false }
    ],
    data: Uint8Array.of(1)
  };
}

// -------------------------------------------------------------- base64

export function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Parse a legacy or v0 wire transaction and return its message metadata. */
export function decodeTransaction(base64) {
  const bytes = base64ToBytes(base64);
  let off = 0;
  const sig = readShortVec(bytes, off);
  off = sig.offset;
  if (sig.value < 1) throw new Error('transaction has no signature slots');
  if (off + sig.value * 64 > bytes.length) throw new Error('truncated signatures');
  off += sig.value * 64;
  let version = 0;
  let versioned = false;
  if ((bytes[off] & 0x80) !== 0) {
    versioned = true;
    version = bytes[off] & 0x7f;
    off += 1;
  }
  if (off + 3 > bytes.length) throw new Error('truncated message header');
  const requiredSignatures = bytes[off];
  const readonlySigned = bytes[off + 1];
  const readonlyUnsigned = bytes[off + 2];
  off += 3;
  const keyCount = readShortVec(bytes, off);
  off = keyCount.offset;
  const keysEnd = off + keyCount.value * 32;
  if (keysEnd + 32 > bytes.length) throw new Error('truncated account keys or blockhash');
  const blockhash = base58Encode(bytes.subarray(keysEnd, keysEnd + 32));
  if (blockhash === '11111111111111111111111111111111') throw new Error('empty blockhash');
  off = keysEnd + 32;
  const ixCount = readShortVec(bytes, off);
  off = ixCount.offset;
  for (let i = 0; i < ixCount.value; i++) {
    if (off + 1 > bytes.length) throw new Error('truncated instruction');
    const program = bytes[off++];
    if (!versioned && program >= keyCount.value) throw new Error('bad program index');
    const acct = readShortVec(bytes, off);
    off = acct.offset;
    if (off + acct.value > bytes.length) throw new Error('truncated instruction accounts');
    // v0 transactions may reference addresses loaded from lookup tables, so
    // account indices are not bounded by the static key list.
    if (!versioned) {
      for (let j = 0; j < acct.value; j++) {
        if (bytes[off + j] >= keyCount.value) throw new Error('bad account index');
      }
    }
    off += acct.value;
    const data = readShortVec(bytes, off);
    off = data.offset + data.value;
    if (off > bytes.length) throw new Error('truncated instruction data');
  }
  return {
    valid: true,
    signatureCount: sig.value,
    version,
    versioned,
    requiredSignatures,
    readonlySigned,
    readonlyUnsigned,
    accountKeys: keyCount.value,
    instructionCount: ixCount.value,
    blockhash,
    bytes: bytes.length
  };
}

/** Replace the recent blockhash inside a wire transaction (signature slots stay zero). */
export function replaceBlockhash(base64, blockhash) {
  const bytes = base64ToBytes(base64);
  let off = 0;
  const sig = readShortVec(bytes, off);
  off = sig.offset + sig.value * 64;
  if ((bytes[off] & 0x80) !== 0) off += 1;
  off += 3;
  const keyCount = readShortVec(bytes, off);
  off = keyCount.offset + keyCount.value * 32;
  if (off + 32 > bytes.length) throw new Error('cannot locate blockhash');
  bytes.set(base58Decode(blockhash), off);
  return bytesToBase64(bytes);
}

// ------------------------------------------------------------------ RPC

function rpcUrls(env = {}) {
  const urls = [env.SOLANA_RPC_URL, ...(env.SOLANA_RPC_URLS ? String(env.SOLANA_RPC_URLS).split(',') : []), ...DEFAULT_RPC_URLS]
    .filter(Boolean)
    .map((u) => String(u).trim())
    .filter(Boolean);
  return [...new Set(urls)];
}

export async function rpcCall({ method, params, env = {}, fetchImpl = null }) {
  const f = fetchImpl || env.__FETCH || ((...a) => globalThis.fetch(...a));
  let lastErr = null;
  for (const url of rpcUrls(env)) {
    try {
      const res = await f(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (body.error) throw new Error(body.error.message || 'rpc error');
      if (body.result === undefined) throw new Error('rpc returned no result');
      return { result: body.result, rpc: url, slot: body.result?.context?.slot ?? null };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`all Solana RPCs failed for ${method}: ${lastErr?.message || 'unknown'}`);
}

export async function latestBlockhash(env = {}, fetchImpl = null) {
  const r = await rpcCall({ method: 'getLatestBlockhash', params: [{ commitment: 'confirmed' }], env, fetchImpl });
  return {
    blockhash: r.result.value.blockhash,
    lastValidBlockHeight: r.result.value.lastValidBlockHeight,
    slot: r.result.context?.slot ?? null,
    rpc: r.rpc
  };
}

export async function findUsdcTokenAccount(owner, mint, env = {}, fetchImpl = null) {
  try {
    const r = await rpcCall({
      method: 'getTokenAccountsByOwner',
      params: [owner, { mint }, { encoding: 'jsonParsed' }],
      env,
      fetchImpl
    });
    const first = (r.result.value || []).find((a) => a?.pubkey);
    return first ? { address: first.pubkey, slot: r.result.context?.slot ?? null, rpc: r.rpc } : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------- Jupiter

async function jupiterJson(url, init, fetchImpl) {
  const res = await fetchImpl(url, init);
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error(`Jupiter returned non-JSON (HTTP ${res.status})`); }
  if (!res.ok || body.error) {
    const msg = body.error || body.message || `HTTP ${res.status}`;
    throw new Error(`Jupiter: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
  }
  return body;
}

/**
 * Build a real unsigned payment transaction.
 * USDC -> direct SPL transfer. Any other token -> Jupiter Lite swap into the
 * merchant's USDC token account, with a fresh blockhash patched in.
 */
export async function buildPaymentTransaction({ account, recipient, quote, env = {}, fetchImpl = null }) {
  const f = fetchImpl || env.__FETCH || ((...a) => globalThis.fetch(...a));
  if (!isValidSolanaAddress(account)) throw new Error('account must be a base58 32-byte Solana public key');
  if (!isValidSolanaAddress(recipient)) throw new Error('recipient must be a base58 32-byte Solana public key');
  const token = quote.token;
  const isUsdc = token.symbol === 'USDC' || token.mint === USDC_MINT;

  if (isUsdc) {
    const bh = await latestBlockhash(env, f);
    const sourceAta = await associatedTokenAddress(account, USDC_MINT);
    const existing = await findUsdcTokenAccount(recipient, USDC_MINT, env, f);
    const destAta = existing?.address || (await associatedTokenAddress(recipient, USDC_MINT));
    const amount = BigInt(Math.round(Number(quote.usdcAmount) * 1e6));
    const instructions = [
      createAtaIdempotent({ payer: account, ata: sourceAta, owner: account, mint: USDC_MINT }),
      createAtaIdempotent({ payer: account, ata: destAta, owner: recipient, mint: USDC_MINT }),
      splTransfer({ source: sourceAta, destination: destAta, owner: account, amount })
    ];
    const tx = buildLegacyTransaction({ payer: account, blockhash: bh.blockhash, instructions });
    const base64 = bytesToBase64(tx);
    return {
      type: 'transaction',
      transaction: base64,
      route: 'spl-transfer',
      message: `Unsigned USDC transfer of ${quote.usdcDisplay} to ${recipient}. Sign in your wallet to pay.`,
      recipient,
      destination_token_account: destAta,
      source_token_account: sourceAta,
      settlement_mint: USDC_MINT,
      settlement_amount: String(amount),
      blockhash: bh.blockhash,
      last_valid_block_height: bh.lastValidBlockHeight,
      rpc_url: bh.rpc,
      slot: bh.slot,
      account,
      token: token.symbol,
      private_keys_touched: false
    };
  }

  const decimals = Number(token.decimals ?? 6);
  const inAmount = BigInt(Math.max(1, Math.round(Number(token.amount) * 10 ** decimals)));
  const base = env.JUPITER_API_URL || JUPITER_LITE;
  const quoteUrl = new URL(`${base}/quote`);
  quoteUrl.searchParams.set('inputMint', token.mint);
  quoteUrl.searchParams.set('outputMint', USDC_MINT);
  quoteUrl.searchParams.set('amount', String(inAmount));
  quoteUrl.searchParams.set('slippageBps', String(Number(env.JUPITER_SLIPPAGE_BPS) || 50));
  quoteUrl.searchParams.set('swapMode', 'ExactIn');
  const jupQuote = await jupiterJson(quoteUrl, { headers: { accept: 'application/json' } }, f);

  const existing = await findUsdcTokenAccount(recipient, USDC_MINT, env, f);
  const destAta = existing?.address || (await associatedTokenAddress(recipient, USDC_MINT));
  const swapBody = {
    quoteResponse: jupQuote,
    userPublicKey: account,
    destinationTokenAccount: destAta,
    wrapAndUnwrapSol: true,
    dynamicComputeUnitLimit: true,
    prioritizationFeeLamports: 'auto'
  };
  const swap = await jupiterJson(
    `${base}/swap`,
    { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(swapBody) },
    f
  );
  if (!swap.swapTransaction) throw new Error(`Jupiter swap returned no transaction${swap.simulationError ? `: ${swap.simulationError}` : ''}`);

  let base64 = swap.swapTransaction;
  let bh = null;
  try {
    bh = await latestBlockhash(env, f);
    base64 = replaceBlockhash(base64, bh.blockhash);
  } catch {
    bh = null;
  }
  const decoded = decodeTransaction(base64);
  return {
    type: 'transaction',
    transaction: base64,
    route: 'jupiter-swap',
    message: `Unsigned ${token.symbol} -> USDC swap paying ${quote.usdcDisplay} to ${recipient}. Sign in your wallet to pay.`,
    recipient,
    destination_token_account: destAta,
    settlement_mint: USDC_MINT,
    settlement_amount: jupQuote.outAmount,
    input_mint: token.mint,
    input_amount: String(inAmount),
    blockhash: decoded.blockhash,
    last_valid_block_height: bh?.lastValidBlockHeight ?? swap.lastValidBlockHeight ?? null,
    rpc_url: bh?.rpc ?? null,
    slot: bh?.slot ?? swap.simulationSlot ?? null,
    account,
    token: token.symbol,
    jupiter: { quote_out_amount: jupQuote.outAmount, price_impact_pct: jupQuote.priceImpactPct, transaction_version: swap.transactionVersion },
    private_keys_touched: false
  };
}
