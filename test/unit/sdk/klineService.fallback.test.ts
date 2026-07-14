import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  SdkError,
  InvalidArgumentError,
  type RequestClient,
} from '../../../src/core';
import { KlineService } from '../../../src/sdk/klineService';
import { eastmoney, tencent } from '../../../src/providers';
import type { HistoryKline } from '../../../src/types';

const sampleBar: HistoryKline = {
  date: '2026-07-14',
  timestamp: 0,
  tz: 'Asia/Shanghai',
  code: '600519',
  open: 1,
  close: 2,
  high: 3,
  low: 1,
  volume: 10,
  amount: null,
  amplitude: null,
  changePercent: null,
  change: null,
  turnoverRate: null,
};

describe('KlineService.getHistoryKline fallback', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('东财 NETWORK_ERROR 时降级腾讯', async () => {
    vi.spyOn(eastmoney, 'getHistoryKline').mockRejectedValue(
      new SdkError({
        code: 'NETWORK_ERROR',
        message: 'fetch failed',
        provider: 'eastmoney',
      })
    );
    const tc = vi
      .spyOn(tencent, 'getHistoryKline')
      .mockResolvedValue([sampleBar]);

    const svc = new KlineService({} as RequestClient);
    const bars = await svc.getHistoryKline('sh600519', { period: 'weekly' });
    expect(bars).toHaveLength(1);
    expect(tc).toHaveBeenCalledOnce();
  });

  it('东财 INVALID_ARGUMENT 不降级', async () => {
    vi.spyOn(eastmoney, 'getHistoryKline').mockRejectedValue(
      new InvalidArgumentError('bad period')
    );
    const tc = vi.spyOn(tencent, 'getHistoryKline');
    const svc = new KlineService({} as RequestClient);
    await expect(svc.getHistoryKline('sh600519')).rejects.toBeInstanceOf(
      InvalidArgumentError
    );
    expect(tc).not.toHaveBeenCalled();
  });

  it('provider=tencent 跳过东财', async () => {
    const em = vi.spyOn(eastmoney, 'getHistoryKline');
    const tc = vi
      .spyOn(tencent, 'getHistoryKline')
      .mockResolvedValue([sampleBar]);

    const svc = new KlineService({} as RequestClient);
    const bars = await svc.getHistoryKline('sh600519', {
      period: 'weekly',
      provider: 'tencent',
    });
    expect(bars).toHaveLength(1);
    expect(em).not.toHaveBeenCalled();
    expect(tc).toHaveBeenCalledOnce();
  });
});
