/**
 * 腾讯 A 股历史 K 线 provider 单测（mock RequestClient）。
 */
import { describe, it, expect, vi } from 'vitest';
import type { RequestClient } from '../../../../src/core';
import { TENCENT_FQKLINE_URL } from '../../../../src/core';
import { getHistoryKline } from '../../../../src/providers/tencent/aShareKline';

function fakeClient(pages: unknown[]) {
  let i = 0;
  const get = vi.fn(async () => {
    const page = pages[Math.min(i, pages.length - 1)];
    i += 1;
    return page;
  });
  return { client: { get } as unknown as RequestClient, get };
}

describe('tencent.getHistoryKline', () => {
  it('解析 qfqday 并推算涨跌', async () => {
    const { client, get } = fakeClient([
      {
        code: 0,
        msg: '',
        data: {
          sh600519: {
            qfqday: [
              ['2026-07-13', '1190.00', '1200.00', '1210.00', '1180.00', '100'],
              ['2026-07-14', '1200.00', '1210.00', '1220.00', '1195.00', '200'],
            ],
          },
        },
      },
    ]);

    const bars = await getHistoryKline(client, 'sh600519', {
      period: 'daily',
      adjust: 'qfq',
      startDate: '20260701',
      endDate: '20260714',
    });

    expect(get).toHaveBeenCalledTimes(1);
    const url = String(get.mock.calls[0][0]);
    expect(url.startsWith(TENCENT_FQKLINE_URL)).toBe(true);
    expect(url).toContain(encodeURIComponent('sh600519,day,2026-07-01,2026-07-14,640,qfq'));

    expect(bars).toHaveLength(2);
    expect(bars[0]).toMatchObject({
      date: '2026-07-13',
      code: '600519',
      open: 1190,
      close: 1200,
      high: 1210,
      low: 1180,
      volume: 100,
      amount: null,
      turnoverRate: null,
    });
    expect(bars[1].change).toBeCloseTo(10);
    expect(bars[1].changePercent).toBeCloseTo((10 / 1200) * 100);
    expect(bars[1].amplitude).toBeCloseTo(((1220 - 1195) / 1200) * 100);
  });

  it('上游 code!=0 抛 UpstreamError', async () => {
    const { client } = fakeClient([{ code: 1, msg: 'fail', data: {} }]);
    await expect(
      getHistoryKline(client, '600519', { startDate: '20260701', endDate: '20260714' })
    ).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });

  it('空序列返回 []', async () => {
    const { client } = fakeClient([
      { code: 0, msg: '', data: { sh600519: { version: '1' } } },
    ]);
    await expect(
      getHistoryKline(client, 'sh600519', {
        startDate: '20260701',
        endDate: '20260714',
      })
    ).resolves.toEqual([]);
  });
});
