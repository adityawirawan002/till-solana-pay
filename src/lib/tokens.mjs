// Token and currency metadata shared by the demo UI, pricing, and fixture capture.
// All values are public chain data. No private keys or API keys live here.

export const FIATS = [
  { code: 'USD', name: 'US dollar', locale: 'en-US', decimals: 2 },
  { code: 'EUR', name: 'Euro', locale: 'en-IE', decimals: 2 },
  { code: 'GBP', name: 'British pound', locale: 'en-GB', decimals: 2 },
  { code: 'CAD', name: 'Canadian dollar', locale: 'en-CA', decimals: 2 },
  { code: 'AUD', name: 'Australian dollar', locale: 'en-AU', decimals: 2 },
  { code: 'MYR', name: 'Malaysian ringgit', locale: 'en-MY', decimals: 2 },
  { code: 'NGN', name: 'Nigerian naira', locale: 'en-NG', decimals: 2 },
  { code: 'PHP', name: 'Philippine peso', locale: 'en-PH', decimals: 2 },
  { code: 'JPY', name: 'Japanese yen', locale: 'ja-JP', decimals: 0 }
];

export const FIAT_CODES = FIATS.map((f) => f.code);
export const FIAT_BY_CODE = Object.fromEntries(FIATS.map((f) => [f.code, f]));

export const TOKENS = [
  {
    id: 'usd-coin',
    symbol: 'USDC',
    name: 'USD Coin',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    decimals: 6,
    tone: 'blue',
    kind: 'stable'
  },
  {
    id: 'solana',
    symbol: 'SOL',
    name: 'Solana',
    mint: 'So11111111111111111111111111111111111111112',
    decimals: 9,
    tone: 'violet',
    kind: 'native'
  },
  {
    id: 'jupiter-exchange-solana',
    symbol: 'JUP',
    name: 'Jupiter',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    decimals: 6,
    tone: 'mint',
    kind: 'token'
  },
  {
    id: 'bonk',
    symbol: 'BONK',
    name: 'Bonk',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    decimals: 5,
    tone: 'amber',
    kind: 'token'
  },
  {
    id: 'pyth-network',
    symbol: 'PYTH',
    name: 'Pyth Network',
    mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
    decimals: 6,
    tone: 'plum',
    kind: 'token'
  },
  {
    id: 'dogwifcoin',
    symbol: 'WIF',
    name: 'dogwifhat',
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    decimals: 6,
    tone: 'rose',
    kind: 'token'
  }
];

export const TOKEN_BY_SYMBOL = Object.fromEntries(TOKENS.map((t) => [t.symbol, t]));
export const TOKEN_BY_MINT = Object.fromEntries(TOKENS.map((t) => [t.mint, t]));
export const USDC = TOKEN_BY_SYMBOL.USDC;

// Public receiving wallet used by the demo merchant. It holds no private key here.
export const MERCHANT_WALLET = '6qH4jjZkMdF5vmQvfw86d6cAJR8Nv9BFonzdBvEdi9Vk';

export const PRESETS = [
  { merchant: 'Kopi & Co.', item: 'Two flat whites', amount: 34.5, currency: 'MYR', city: 'Kuala Lumpur' },
  { merchant: 'Pastelaria Sol', item: 'Pastel de nata box', amount: 12.5, currency: 'EUR', city: 'Lisbon' },
  { merchant: 'Manila Roasters', item: 'Weekend coffee bag', amount: 480, currency: 'PHP', city: 'Manila' },
  { merchant: 'Lagos Studio', item: 'Hand-bound notebook', amount: 18500, currency: 'NGN', city: 'Lagos' }
];

export const SUPPORTED_MINTS = new Set(TOKENS.map((t) => t.mint));
