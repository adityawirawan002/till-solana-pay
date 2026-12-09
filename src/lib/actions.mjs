// Solana Pay URI + Solana Actions / Blink builders. Unsigned only.
import { MERCHANT_WALLET, TOKEN_BY_SYMBOL, USDC } from './tokens.mjs';
import { isValidSolanaAddress } from './solana-tx.mjs';

export const ACTION_VERSION = '2.1.3';

function amountString(amount, decimals) {
  const fixed = Number(amount).toFixed(decimals);
  return fixed.replace(/\.?0+$/, '') || '0';
}

const QR_BYTE_BUDGET = 213; // QR version 10, ECC M

export function validateRecipient(value) {
  if (value == null || value === '') return MERCHANT_WALLET;
  if (!isValidSolanaAddress(String(value))) {
    throw new Error('recipient must be a base58 32-byte Solana public key');
  }
  return String(value);
}

export function solanaPayUri({ recipient = MERCHANT_WALLET, amountUsdc, label, message, memo }) {
  if (!recipient || typeof recipient !== 'string') throw new Error('recipient required');
  if (!Number.isFinite(Number(amountUsdc)) || Number(amountUsdc) <= 0) throw new Error('amountUsdc required');
  const params = new URLSearchParams();
  params.set('amount', amountString(amountUsdc, 6));
  params.set('spl-token', USDC.mint);
  const build = () => `solana:${recipient}?${params.toString()}`;
  const byteLen = () => new TextEncoder().encode(build()).length;
  // Optional fields are dropped or trimmed so the QR stays scannable.
  const optional = [
    ['label', label, 40],
    ['message', message, 90],
    ['memo', memo, 60]
  ];
  for (const [key, value, max] of optional) {
    if (!value) continue;
    const text = String(value).slice(0, max);
    params.set(key, text);
    while (byteLen() > QR_BYTE_BUDGET && text.length > 0) {
      const current = params.get(key);
      params.set(key, current.slice(0, -1));
      if (!params.get(key)) params.delete(key);
    }
    if (!params.has(key)) continue;
  }
  return build();
}

export function actionUrl(origin, { amount, currency, token, tokenSymbol, merchant, item, recipient }) {
  const u = new URL('/api/actions/pay', origin);
  u.searchParams.set('amount', String(amount));
  u.searchParams.set('currency', String(currency));
  u.searchParams.set('token', String(token || tokenSymbol));
  if (merchant) u.searchParams.set('merchant', String(merchant));
  if (item) u.searchParams.set('item', String(item));
  if (recipient) u.searchParams.set('recipient', String(recipient));
  return u.toString();
}

export function blinkUrl(origin, params) {
  return `solana-action:${actionUrl(origin, params)}`;
}

export function actionMetadata({ origin, params, quote }) {
  const token = TOKEN_BY_SYMBOL[quote.token.symbol] || USDC;
  const label = `${quote.merchant} · ${quote.fiatDisplay}`;
  return {
    type: 'action',
    icon: `${origin}/icon.svg`,
    title: `Pay ${quote.fiatDisplay} at ${quote.merchant}`,
    description: `Merchant receives ${quote.usdcDisplay} USDC. You pay ${quote.token.display}. ${quote.safety.detail}`,
    label: 'Review payment',
    disabled: false,
    links: {
      actions: [
        {
          type: 'transaction',
          label: `Pay ${quote.token.display}`,
          href: actionUrl(origin, params)
        }
      ]
    }
  };
}

// Deterministic unsigned transaction preview for demo mode. This is NOT a signed
// transaction and never touches a private key. Live swaps are built by
// buildPaymentTransaction() with a fresh mainnet blockhash.
export function transactionPreview({ quote, merchantWallet = MERCHANT_WALLET }) {
  const memo = `TILL:${quote.merchant}:${quote.fiatDisplay}`.slice(0, 120);
  return {
    type: 'transaction',
    transaction: null,
    message: `Preview only. Switch to live mode to build an unsigned transaction for ${quote.token.display}.`,
    preview: {
      payer: 'wallet-selected',
      recipient: merchantWallet,
      settlement_mint: USDC.mint,
      settlement_amount: quote.usdcAmount,
      input_mint: quote.token.mint,
      input_amount: quote.token.amount,
      memo,
      requires_signature: true,
      private_keys_touched: false
    }
  };
}

export const ACTIONS_JSON = {
  rules: [
    { pathPattern: '/api/actions/pay**', apiPath: '/api/actions/pay' },
    { pathPattern: '/demo**', apiPath: '/api/actions/pay' },
    { pathPattern: '/**', apiPath: '/api/actions/pay' }
  ]
};
