import { eastmoney, tencent } from '../providers';
import type {
  HistoryKline,
  MinuteTimeline,
  MinuteKline,
  HKHistoryKline,
  HKMinuteKline,
  HKMinuteTimeline,
  USHistoryKline,
  USMinuteKline,
  USMinuteTimeline,
} from '../types';
import { getSdkErrorCode, type RequestClient } from '../core';
import { BaseService } from './baseService';

/** 东财不可达时，A 股日/周/月 K 可降级到腾讯 fqkline */
const TENCENT_KLINE_FALLBACK_CODES = new Set([
  'NETWORK_ERROR',
  'TIMEOUT',
  'HTTP_ERROR',
  'CIRCUIT_OPEN',
  'RATE_LIMITED',
]);

/** `kline.cn` 数据源：默认 auto（东财优先，传输类错误再降级腾讯） */
export type CnHistoryKlineProvider = 'auto' | 'eastmoney' | 'tencent';

export type CnHistoryKlineOptions = eastmoney.HistoryKlineOptions & {
  /**
   * A 股历史 K 线数据源
   * - `'auto'`(默认): 东财 → 传输类失败时腾讯 fqkline
   * - `'eastmoney'`: 仅东财
   * - `'tencent'`: 仅腾讯 fqkline（无需东财 Cookie）
   */
  provider?: CnHistoryKlineProvider;
};

export class KlineService extends BaseService {
  constructor(client: RequestClient) {
    super(client);
  }

  async getHistoryKline(
    symbol: string,
    options?: CnHistoryKlineOptions
  ): Promise<HistoryKline[]> {
    const { provider = 'auto', ...providerOptions } = options ?? {};

    if (provider === 'tencent') {
      return tencent.getHistoryKline(this.client, symbol, providerOptions);
    }
    if (provider === 'eastmoney') {
      return eastmoney.getHistoryKline(this.client, symbol, providerOptions);
    }

    try {
      return await eastmoney.getHistoryKline(this.client, symbol, providerOptions);
    } catch (error) {
      const code = getSdkErrorCode(error);
      if (code && TENCENT_KLINE_FALLBACK_CODES.has(code)) {
        return tencent.getHistoryKline(this.client, symbol, providerOptions);
      }
      throw error;
    }
  }

  getMinuteKline(
    symbol: string,
    options?: eastmoney.MinuteKlineOptions
  ): Promise<MinuteTimeline[] | MinuteKline[]> {
    return eastmoney.getMinuteKline(this.client, symbol, options);
  }

  getHKHistoryKline(
    symbol: string,
    options?: eastmoney.HKKlineOptions
  ): Promise<HKHistoryKline[]> {
    return eastmoney.getHKHistoryKline(this.client, symbol, options);
  }

  getHKMinuteKline(
    symbol: string,
    options?: eastmoney.HKMinuteKlineOptions
  ): Promise<HKMinuteTimeline[] | HKMinuteKline[]> {
    return eastmoney.getHKMinuteKline(this.client, symbol, options);
  }

  getUSHistoryKline(
    symbol: string,
    options?: eastmoney.USKlineOptions
  ): Promise<USHistoryKline[]> {
    return eastmoney.getUSHistoryKline(this.client, symbol, options);
  }

  getUSMinuteKline(
    symbol: string,
    options?: eastmoney.USMinuteKlineOptions
  ): Promise<USMinuteTimeline[] | USMinuteKline[]> {
    return eastmoney.getUSMinuteKline(this.client, symbol, options);
  }
}
