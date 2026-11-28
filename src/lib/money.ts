/**
 * 金額は「通貨の最小単位の整数」（JPY=円, EUR=セント）で保存・集計する。
 * 浮動小数点は使わない。amountMinor が null の支出は「金額未入力」で、0 とは区別する。
 */

export const QUICK_CURRENCIES = ['JPY', 'EUR', 'GBP'] as const;

const ZERO_DECIMAL = new Set(['JPY', 'KRW', 'VND', 'ISK', 'CLP', 'PYG', 'UGX', 'XAF', 'XOF']);
const THREE_DECIMAL = new Set(['BHD', 'KWD', 'OMR', 'JOD', 'TND']);

const SYMBOLS: Record<string, string> = {
  JPY: '¥',
  EUR: '€',
  GBP: '£',
  USD: '$',
  KRW: '₩',
};

const ORDER: Record<string, number> = { JPY: 0, EUR: 1, GBP: 2 };

export function isValidCurrency(c: unknown): c is string {
  return typeof c === 'string' && /^[A-Z]{3}$/.test(c);
}

export function currencyDigits(currency: string): number {
  if (ZERO_DECIMAL.has(currency)) return 0;
  if (THREE_DECIMAL.has(currency)) return 3;
  return 2;
}

export type ParseResult =
  | { ok: true; minor: number | null }
  | { ok: false; error: string };

/**
 * 入力文字列 → 最小単位の整数。空欄は null（未入力）。
 * 文字列のまま桁を扱うので 0.1+0.2 のような誤差は起きない。
 */
export function parseAmount(text: string, currency: string): ParseResult {
  const digits = currencyDigits(currency);
  const t = text
    .trim()
    .replace(/[,，\s]/g, '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[．]/g, '.');
  if (t === '') return { ok: true, minor: null };
  const m = /^(\d+)(?:\.(\d*))?$/.exec(t);
  if (!m) return { ok: false, error: '数字で入力してください' };
  const frac = m[2] ?? '';
  if (frac.length > digits) {
    return {
      ok: false,
      error: digits === 0 ? `${currency}は小数なしで入力してください` : `小数は${digits}桁までです`,
    };
  }
  const intPart = m[1].replace(/^0+(?=\d)/, '');
  if (intPart.length > 12) return { ok: false, error: '金額が大きすぎます' };
  const minor = Number(intPart + frac.padEnd(digits, '0'));
  if (!Number.isSafeInteger(minor)) return { ok: false, error: '金額が大きすぎます' };
  return { ok: true, minor };
}

function groupThousands(s: string): string {
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 入力欄に戻すための文字列（記号・桁区切りなし） */
export function minorToInput(minor: number | null, currency: string): string {
  if (minor === null) return '';
  const digits = currencyDigits(currency);
  if (digits === 0) return String(minor);
  const s = String(Math.abs(minor)).padStart(digits + 1, '0');
  const int = s.slice(0, -digits);
  const frac = s.slice(-digits).replace(/0+$/, '');
  return (minor < 0 ? '-' : '') + (frac ? `${int}.${frac}` : int);
}

/** 表示用: €7 / €7.50 / ¥1,200 / CHF 12.40 */
export function formatMoney(minor: number, currency: string): string {
  const digits = currencyDigits(currency);
  const neg = minor < 0;
  const s = String(Math.abs(minor)).padStart(digits + 1, '0');
  const int = digits === 0 ? s : s.slice(0, -digits);
  const frac = digits === 0 ? '' : s.slice(-digits);
  const body = groupThousands(int) + (frac && !/^0+$/.test(frac) ? `.${frac}` : '');
  const sym = SYMBOLS[currency];
  return (neg ? '-' : '') + (sym ? `${sym}${body}` : `${currency} ${body}`);
}

export type ExpenseLike = { amountMinor: number | null; currency: string };

export type CurrencyTotals = {
  /** 通貨コード → 合計（最小単位） */
  byCurrency: Record<string, number>;
  /** 金額が未入力の支出の件数 */
  unenteredCount: number;
  /** 支出の件数 */
  count: number;
};

export const EMPTY_TOTALS: CurrencyTotals = { byCurrency: {}, unenteredCount: 0, count: 0 };

export function sumExpenses(expenses: readonly ExpenseLike[]): CurrencyTotals {
  const byCurrency: Record<string, number> = {};
  let unenteredCount = 0;
  for (const e of expenses) {
    if (e.amountMinor === null || e.amountMinor === undefined) {
      unenteredCount++;
      continue;
    }
    byCurrency[e.currency] = (byCurrency[e.currency] ?? 0) + e.amountMinor;
  }
  return { byCurrency, unenteredCount, count: expenses.length };
}

export function mergeTotals(list: readonly CurrencyTotals[]): CurrencyTotals {
  const byCurrency: Record<string, number> = {};
  let unenteredCount = 0;
  let count = 0;
  for (const t of list) {
    for (const [c, v] of Object.entries(t.byCurrency)) byCurrency[c] = (byCurrency[c] ?? 0) + v;
    unenteredCount += t.unenteredCount;
    count += t.count;
  }
  return { byCurrency, unenteredCount, count };
}

export function sortedCurrencies(codes: string[]): string[] {
  return [...codes].sort((a, b) => (ORDER[a] ?? 99) - (ORDER[b] ?? 99) || a.localeCompare(b));
}

/** 「€7／£5」形式。支出がなければ空文字。 */
export function formatTotals(t: CurrencyTotals): string {
  const parts = sortedCurrencies(Object.keys(t.byCurrency)).map((c) => formatMoney(t.byCurrency[c], c));
  return parts.join('／');
}
