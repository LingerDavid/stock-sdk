import { describe, it, expect } from 'vitest';
import StockSDK from '../../../../src/index';
import { getHistoryKline } from '../../../../src/providers/tencent/aShareKline';
import { RequestClient } from '../../../../src/core';

const sdk = new StockSDK();

describe('TencentStockSDK - A-share history kline', () => {
  it('fqkline 直连：茅台周 K 有数据', async () => {
    const client = new RequestClient();
    const bars = await getHistoryKline(client, 'sh600519', {
      period: 'weekly',
      adjust: 'qfq',
      startDate: '20240101',
      endDate: '20260714',
    });
    expect(bars.length).toBeGreaterThan(10);
    const last = bars[bars.length - 1];
    expect(last.code).toBe('600519');
    expect(last.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof last.close).toBe('number');
    expect(last.close).toBeGreaterThan(0);
  });

  it('sdk.kline.cn 在东财失败时可落到腾讯', async () => {
    // 正常路径：东财若通则直接东财；不通则腾讯。两端任一侧通即可。
    const bars = await sdk.kline.cn('sh600519', {
      period: 'weekly',
      adjust: 'qfq',
      startDate: '20260101',
      endDate: '20260714',
    });
    expect(bars.length).toBeGreaterThan(0);
    expect(bars[0].code).toBe('600519');
  });
});
