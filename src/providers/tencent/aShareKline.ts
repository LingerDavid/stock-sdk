/**
 * 腾讯财经 - A 股历史 K 线（日/周/月）
 *
 * 上游：`web.ifzq.gtimg.cn/appstock/app/fqkline/get`
 * 单次最多约 640 根；超出窗口时按 end 向前翻页。
 * 行字段仅有 date/open/close/high/low/volume，其余派生或置 null。
 */
import {
  RequestClient,
  TENCENT_FQKLINE_URL,
  UpstreamError,
  assertAdjustType,
  assertKlinePeriod,
  buildTimeMeta,
  MARKET_TZ,
  safeNumberOrNull,
} from '../../core';
import type { HistoryKline } from '../../types';
import { normalizeSymbol, toTencentSymbol } from '../../symbols';

export interface HistoryKlineOptions {
  /** K 线周期 @default 'daily' */
  period?: 'daily' | 'weekly' | 'monthly';
  /**
   * 复权类型
   *
   * - `'qfq'` 前复权(默认)
   * - `'hfq'` 后复权
   * - `''` 不复权
   *
   * @default 'qfq'
   */
  adjust?: '' | 'qfq' | 'hfq';
  /** 开始日期 YYYYMMDD */
  startDate?: string;
  /** 结束日期 YYYYMMDD */
  endDate?: string;
}

/** 上游单页硬上限（实测 count>640 仍只返回 640） */
const FQKLINE_PAGE_SIZE = 640;

const PERIOD_TO_TENCENT = {
  daily: 'day',
  weekly: 'week',
  monthly: 'month',
} as const;

interface TencentFqklineResponse {
  code?: number;
  msg?: string;
  data?: Record<string, Record<string, unknown> | undefined>;
}

function toIsoDate(date: string): string {
  if (/^\d{8}$/.test(date)) {
    return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  }
  return date;
}

/** 把 YYYY-MM-DD 往前推一天，供翻页时避开已取到的最早 bar */
function prevIsoDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function seriesKey(
  adjust: '' | 'qfq' | 'hfq',
  period: 'daily' | 'weekly' | 'monthly'
): string {
  const p = PERIOD_TO_TENCENT[period];
  if (adjust === 'qfq') return `qfq${p}`;
  if (adjust === 'hfq') return `hfq${p}`;
  return p;
}

function parseRow(row: unknown[]): {
  date: string;
  open: number | null;
  close: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
} {
  const asStr = (v: unknown): string | undefined =>
    v == null ? undefined : String(v);
  return {
    date: String(row[0] ?? ''),
    open: safeNumberOrNull(asStr(row[1])),
    close: safeNumberOrNull(asStr(row[2])),
    high: safeNumberOrNull(asStr(row[3])),
    low: safeNumberOrNull(asStr(row[4])),
    volume: safeNumberOrNull(asStr(row[5])),
  };
}

async function fetchFqklinePage(
  client: RequestClient,
  tencentCode: string,
  period: 'daily' | 'weekly' | 'monthly',
  adjust: '' | 'qfq' | 'hfq',
  startIso: string,
  endIso: string,
  count: number
): Promise<ReturnType<typeof parseRow>[]> {
  // param: code,period,start,end,count,adjust
  const param = [
    tencentCode,
    PERIOD_TO_TENCENT[period],
    startIso,
    endIso,
    String(count),
    adjust,
  ].join(',');
  const url = `${TENCENT_FQKLINE_URL}?param=${encodeURIComponent(param)}`;
  const json = await client.get<TencentFqklineResponse>(url, {
    responseType: 'json',
    provider: 'tencent',
  });

  if (json.code !== 0) {
    throw new UpstreamError(json.msg || 'API error', 'tencent', url);
  }

  const stock = json.data?.[tencentCode];
  if (!stock || typeof stock !== 'object') {
    return [];
  }

  const key = seriesKey(adjust, period);
  const raw = stock[key];
  if (!Array.isArray(raw) || raw.length === 0) {
    return [];
  }

  return raw
    .filter((row): row is unknown[] => Array.isArray(row) && row.length >= 6)
    .map(parseRow)
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date));
}

/**
 * 获取 A 股历史 K 线(日/周/月)。
 *
 * **复权说明:** 默认 `adjust='qfq'`。腾讯行不含成交额/振幅/换手；
 * `amount` / `amplitude` / `turnoverRate` 为 `null`，涨跌由邻根收盘推算。
 */
export async function getHistoryKline(
  client: RequestClient,
  symbol: string,
  options: HistoryKlineOptions = {}
): Promise<HistoryKline[]> {
  const {
    period = 'daily',
    adjust = 'qfq',
    startDate = '19700101',
    endDate = '20500101',
  } = options;
  assertKlinePeriod(period);
  assertAdjustType(adjust);

  const ns = normalizeSymbol(symbol, { market: 'CN' });
  const tencentCode = toTencentSymbol(ns);
  const startIso = toIsoDate(startDate);
  const endIso = toIsoDate(endDate);

  const byDate = new Map<string, ReturnType<typeof parseRow>>();
  let pageEnd = endIso;

  // 防止异常死循环（640 根日线约 2.5 年；周/月更长，留足余量）
  for (let page = 0; page < 64; page++) {
    const batch = await fetchFqklinePage(
      client,
      tencentCode,
      period,
      adjust,
      startIso,
      pageEnd,
      FQKLINE_PAGE_SIZE
    );
    if (batch.length === 0) break;

    for (const row of batch) {
      if (row.date >= startIso && row.date <= endIso) {
        byDate.set(row.date, row);
      }
    }

    const oldest = batch[0].date;
    if (oldest <= startIso || batch.length < FQKLINE_PAGE_SIZE) {
      break;
    }
    pageEnd = prevIsoDay(oldest);
    if (pageEnd < startIso) break;
  }

  const sorted = Array.from(byDate.values()).sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : 0
  );

  return sorted.map((item, i) => {
    const meta = buildTimeMeta(item.date, MARKET_TZ.CN);
    const prevClose = i > 0 ? sorted[i - 1].close : null;
    let change: number | null = null;
    let changePercent: number | null = null;
    if (
      item.close != null &&
      prevClose != null &&
      Number.isFinite(prevClose) &&
      prevClose !== 0
    ) {
      change = item.close - prevClose;
      changePercent = (change / prevClose) * 100;
    }
    let amplitude: number | null = null;
    if (
      item.high != null &&
      item.low != null &&
      prevClose != null &&
      Number.isFinite(prevClose) &&
      prevClose !== 0
    ) {
      amplitude = ((item.high - item.low) / prevClose) * 100;
    }

    return {
      date: item.date,
      timestamp: meta.timestamp,
      tz: meta.tz,
      code: ns.code,
      open: item.open,
      close: item.close,
      high: item.high,
      low: item.low,
      volume: item.volume,
      amount: null,
      amplitude,
      changePercent,
      change,
      turnoverRate: null,
    };
  });
}
