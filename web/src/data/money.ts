export type MoneyPaneId = 'stocks' | 'budget' | 'paper';
export const MONEY_PANES: readonly MoneyPaneId[] = ['stocks', 'budget', 'paper'] as const;

export type MoneyRange = '1D' | '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL';

export interface MoneyNewsItem {
  image: string;
  source: string;
  time: string;
  headline: string;
}

export interface MoneyBudgetCategory {
  name: string;
  spent: number;
  budget: number;
}

export interface MoneyBudgetMonth {
  label: string;
  spent: number;
}

export interface MoneyBudget {
  month: string;
  income: number;
  categories: readonly MoneyBudgetCategory[];
  months: readonly MoneyBudgetMonth[];
}

export interface MoneyEquityPoint {
  label: string;
  equity: number;
}

export interface MoneyQuote {
  symbol: string;
  company: string;
  venue: string;
  price: number;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  vol: string;
  pe: string;
  mkt: string;
  hi52: string;
  lo52: string;
  avg: string;
  yld: string;
  sharesOutstanding: number | null;
  ranges: Record<MoneyRange, number>;
}

export interface MoneyHolding {
  shares: number;
  avg: number;
}

export interface MoneyPaperAccount {
  cash: number;
  holdings: Record<string, MoneyHolding>;
  equity: number;
}

export interface MoneySeriesResult {
  times: number[];
  values: number[];
  prevClose: number;
  pct: number;
  ticks: number[];
}

export const DEMO_MONEY_ASOF = Date.UTC(2026, 10, 25, 21, 0, 0);

export const DEMO_MONEY_RANGES: readonly MoneyRange[] = [
  '1D',
  '1W',
  '1M',
  '3M',
  '6M',
  'YTD',
  '1Y',
  'ALL',
];

/**
 * Made-up quotes. No price here was ever read from a market. NVDA, MSFT and QQQ stay because the Life
 * screen shows them and its tests name them. Life prints the symbol, not the company or the venue, so
 * nothing in a row tells that it is made up: whoever shows a quote has to put it under a SAMPLE badge.
 */
export const DEMO_MONEY_QUOTES: readonly MoneyQuote[] = [
  { symbol: 'BROAD', company: 'Sample broad index', venue: 'SAMPLE', price: 100, change: 0.6, changePct: 0.6, open: 99.4, high: 101.0, low: 98.41, vol: '1.0M', pe: '—', mkt: '—', hi52: '120.00', lo52: '80.00', avg: '1.0M', yld: '—', sharesOutstanding: null, ranges: { '1D': 0.6, '1W': 1, '1M': 2, '3M': 4, '6M': 8, YTD: 11, '1Y': 16, ALL: 38 } },
  { symbol: 'NVDA', company: 'Sample position A', venue: 'SAMPLE', price: 146.13, change: 5.14, changePct: 3.65, open: 143.60, high: 148.00, low: 140.88, vol: '38.21M', pe: '—', mkt: '—', hi52: '174.21', lo52: '108.13', avg: '46.8M', yld: '0.03%', sharesOutstanding: null, ranges: { '1D': 3.65, '1W': 5.20, '1M': 8.10, '3M': -4.40, '6M': 22.50, YTD: 31.20, '1Y': 48.00, ALL: 120.00 } },
  { symbol: 'HEALTH', company: 'Sample health', venue: 'SAMPLE', price: 50, change: -0.56, changePct: -1.1, open: 50.56, high: 51.06, low: 49.5, vol: '1.0M', pe: '—', mkt: '—', hi52: '60.00', lo52: '40.00', avg: '1.0M', yld: '—', sharesOutstanding: null, ranges: { '1D': -1.1, '1W': -2, '1M': 1, '3M': 3, '6M': -4, YTD: 2, '1Y': -6, ALL: 20 } },
  { symbol: 'MSFT', company: 'Sample position B', venue: 'SAMPLE', price: 418.41, change: 3.61, changePct: 0.87, open: 415.20, high: 419.80, low: 413.05, vol: '18.6M', pe: '—', mkt: '—', hi52: '468.35', lo52: '344.79', avg: '21.4M', yld: '0.74%', sharesOutstanding: null, ranges: { '1D': 0.87, '1W': 1.40, '1M': -0.80, '3M': 3.20, '6M': 6.50, YTD: 9.10, '1Y': 14.20, ALL: 55.00 } },
  { symbol: 'ENERGY', company: 'Sample energy', venue: 'SAMPLE', price: 80, change: -2.14, changePct: -2.6, open: 82.14, high: 82.96, low: 79.2, vol: '1.0M', pe: '—', mkt: '—', hi52: '96.00', lo52: '64.00', avg: '1.0M', yld: '—', sharesOutstanding: null, ranges: { '1D': -2.6, '1W': -3, '1M': -2, '3M': 4, '6M': -6, YTD: 3, '1Y': -5, ALL: 15 } },
  { symbol: 'QQQ', company: 'Sample position C', venue: 'SAMPLE', price: 528.40, change: 4.12, changePct: 0.79, open: 524.80, high: 529.15, low: 523.20, vol: '31.2M', pe: '—', mkt: '—', hi52: '540.20', lo52: '410.88', avg: '36.4M', yld: '0.56%', sharesOutstanding: null, ranges: { '1D': 0.79, '1W': 1.80, '1M': 3.10, '3M': 5.40, '6M': 9.20, YTD: 14.60, '1Y': 22.10, ALL: 61.00 } },
  { symbol: 'INCOME', company: 'Sample income', venue: 'SAMPLE', price: 40, change: 0.16, changePct: 0.4, open: 39.84, high: 40.4, low: 39.44, vol: '1.0M', pe: '—', mkt: '—', hi52: '48.00', lo52: '32.00', avg: '1.0M', yld: '—', sharesOutstanding: null, ranges: { '1D': 0.4, '1W': 1, '1M': 1, '3M': 2, '6M': 3, YTD: 4, '1Y': 6, ALL: 18 } },
];

export function moneyQuote(symbol: string): MoneyQuote {
  return DEMO_MONEY_QUOTES.find((item) => item.symbol === symbol) ?? DEMO_MONEY_QUOTES[1]!;
}

const PAPER_HOLDINGS: Record<string, MoneyHolding> = {
  NVDA: { shares: 100, avg: 138 },
  MSFT: { shares: 62, avg: 410.25 },
  QQQ: { shares: 52, avg: 490 },
};

// Chosen so that the made-up account adds up to a round 100,000.
const PAPER_CASH = 31_968.78;

export const DEMO_MONEY_PAPER: MoneyPaperAccount = {
  cash: PAPER_CASH,
  holdings: PAPER_HOLDINGS,
  equity:
    PAPER_CASH +
    Object.entries(PAPER_HOLDINGS).reduce(
      (total, [symbol, holding]) => total + holding.shares * moneyQuote(symbol).price,
      0,
    ),
};

/** Placeholder lines. They name no publisher and report nothing that happened. */
export const DEMO_MONEY_NEWS: readonly MoneyNewsItem[] = [
  {
    image: '/assets/generated/news-chips.webp',
    source: 'Sample source A',
    time: '1h ago',
    headline: 'Sample headline about technology',
  },
  {
    image: '/assets/generated/news-markets.webp',
    source: 'Sample source B',
    time: '2h ago',
    headline: 'Sample headline about markets',
  },
  {
    image: '/assets/generated/news-ev.webp',
    source: 'Sample source C',
    time: '4h ago',
    headline: 'Sample headline about energy',
  },
];

/** A made-up month in round numbers. */
export const DEMO_MONEY_BUDGET: MoneyBudget = {
  month: 'Sample month',
  income: 2000,
  categories: [
    { name: 'Fixed bills', spent: 600, budget: 600 },
    { name: 'Food', spent: 270, budget: 400 },
    { name: 'Travel', spent: 130, budget: 150 },
    { name: 'Tools', spent: 60, budget: 150 },
    { name: 'Home', spent: 115, budget: 200 },
    { name: 'Fun', spent: 140, budget: 200 },
  ],
  months: [
    { label: 'M1', spent: 1600 },
    { label: 'M2', spent: 1700 },
    { label: 'M3', spent: 1500 },
    { label: 'M4', spent: 1650 },
    { label: 'M5', spent: 1550 },
    { label: 'M6', spent: 1315 },
  ],
};

export const MONEY_EQUITY_SERIES: readonly MoneyEquityPoint[] = [
  { label: 'T1', equity: 93_000 },
  { label: 'T2', equity: 94_000 },
  { label: 'T3', equity: 93_500 },
  { label: 'T4', equity: 95_500 },
  { label: 'T5', equity: 97_000 },
  { label: 'T6', equity: 96_000 },
  { label: 'T7', equity: 98_000 },
  { label: 'T8', equity: 99_500 },
  { label: 'T9', equity: 101_000 },
  { label: 'T10', equity: 100_000 },
];

export function moneyUpClass(value: number): 'is-up' | 'is-down' {
  return Number(value) < 0 ? 'is-down' : 'is-up';
}

export function moneyUsd(value: number, signed?: boolean): string {
  const n = Number(value);
  const abs = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (signed) return `${n > 0 ? '+' : n < 0 ? '−' : ''}$${abs}`;
  return `${n < 0 ? '−' : ''}$${abs}`;
}

export function moneyPct(value: number): string {
  const n = Number(value);
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${Math.abs(n).toFixed(2)}%`;
}

export function moneyTickLabel(ts: number, range: MoneyRange): string {
  const date = new Date(ts * 1000);
  const zone = 'America/New_York';
  if (range === '1D') {
    return `${new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: false, timeZone: zone }).format(date)} ET`;
  }
  if (range === '1W' || range === '1M') {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: zone }).format(date);
  }
  if (range === 'ALL') {
    return new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit', timeZone: zone }).format(date);
  }
  return new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: zone }).format(date);
}

function moneySessionDay(now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const d = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))));
  const back: Record<string, number> = { Sat: 1, Sun: 2 };
  d.setUTCDate(d.getUTCDate() - (back[get('weekday')] ?? 0));
  return d;
}

export function moneySessionLabel(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(moneySessionDay(now));
}

export function demoMoneyTimes(range: MoneyRange, now: Date = new Date()): number[] {
  if (range === '1D') {
    const day = moneySessionDay(now);
    const start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 14, 30, 0);
    const out: number[] = [];
    for (let i = 0; i < 79; i += 1) out.push((start + i * 5 * 60 * 1000) / 1000);
    return out;
  }
  if (range === '1W') {
    const out: number[] = [];
    const cursor = new Date(DEMO_MONEY_ASOF);
    const days: number[] = [];
    while (days.length < 5) {
      const dow = cursor.getUTCDay();
      if (dow !== 0 && dow !== 6) {
        days.push(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate()));
      }
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    days.reverse().forEach((day) => {
      const open = day + 14.5 * 3600 * 1000;
      for (let i = 0; i < 14; i += 1) out.push(Math.floor((open + i * 30 * 60 * 1000) / 1000));
    });
    return out;
  }
  const count =
    range === '1M' ? 22 : range === '3M' ? 66 : range === '6M' ? 130 : range === 'YTD' ? 230 : range === '1Y' ? 252 : 520;
  const out: number[] = [];
  const cursor = new Date(DEMO_MONEY_ASOF);
  while (out.length < count) {
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(Math.floor(cursor.getTime() / 1000));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return out.reverse();
}

export function demoMoneyTicks(times: number[], range: MoneyRange): number[] {
  if (range === '1D') {
    const first = times[0] ?? 0;
    const mid = times[30] ?? first;
    const last = times[times.length - 1] ?? first;
    return [first, mid, last];
  }
  const seen = new Set<string>();
  const ticks: number[] = [];
  times.forEach((ts) => {
    const label = moneyTickLabel(ts, range);
    if (seen.has(label)) return;
    seen.add(label);
    ticks.push(ts);
  });
  if (ticks.length <= 7) {
    const inner = ticks.filter((_, index) => index > 0 && index < ticks.length - 1);
    return inner.length >= 3 ? inner : ticks;
  }
  const step = Math.ceil(ticks.length / 6);
  const picked = ticks.filter((_, index) => index % step === 0);
  return picked.length > 3 ? picked.slice(1, -1) : picked;
}

export function demoMoneySeries(
  quote: MoneyQuote,
  range: MoneyRange,
  now: Date = new Date(),
): MoneySeriesResult {
  const pct = quote.ranges[range] ?? quote.changePct;
  const end = quote.price;
  const start = range === '1D' ? quote.open : end / (1 + pct / 100);
  const times = demoMoneyTimes(range, now);
  const values = times.map((_, index) => {
    if (index === times.length - 1) return end;
    const t = times.length === 1 ? 1 : index / (times.length - 1);
    const seed = Array.from(quote.symbol).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
    const wave =
      Math.sin(index / (2.3 + (seed % 13) / 10) + (seed % 7)) * 0.35 +
      Math.sin(index / (5 + (seed % 19) / 10) + (seed % 11)) * 0.2 +
      Math.sin(index / (1.4 + (seed % 9) / 10)) * 0.12;
    const drift = start + (end - start) * t;
    return Math.round((drift + end * 0.008 * wave * (1 - t * 0.15)) * 100) / 100;
  });
  if (range === '1D' && values.length > 1) {
    const last = values.length - 1;
    const step = Math.max(0.01, Math.abs(end) * 0.0003);
    values[last - 1] = Math.round((end + (quote.changePct >= 0 ? -step : step)) * 100) / 100;
  }
  const prevClose = range === '1D' ? Math.round((end - quote.change) * 100) / 100 : (values[0] ?? end);
  return { times, values, prevClose, pct, ticks: demoMoneyTicks(times, range) };
}
