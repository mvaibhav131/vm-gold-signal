import { describe, expect, it } from 'vitest';

import { ichimokuAt, type IchimokuInput } from './rules';
import { ICHIMOKU_CLOUD_DEFAULTS } from './types';

const P = ICHIMOKU_CLOUD_DEFAULTS;

/**
 * ATR 2, the close 4 over the cloud (2 ATR). The Tenkan crossed over the Kijun on this candle (it was 0.5 under before). The lagging span
 * and the cloud ahead agree. The nearer of the Kijun (4006) and the top of the cloud (4004) is the top of the cloud.
 */
const BUY_INPUT: IchimokuInput = {
  close: 4008,
  atr: 2,
  tenkan: 4007,
  kijun: 4006,
  tenkanBefore: 4005.5,
  kijunBefore: 4006,
  position: 'ABOVE',
  positionBefore: 'ABOVE',
  cloudTop: 4004,
  cloudBottom: 4000,
  futureSpanA: 4006,
  futureSpanB: 4002,
  chikouDelta: 6,
};

/** The same market with every price negated: the cloud turns over, and above becomes below. */
function mirror(input: IchimokuInput): IchimokuInput {
  const flip = { ABOVE: 'BELOW', BELOW: 'ABOVE', INSIDE: 'INSIDE' } as const;
  return {
    ...input,
    close: -input.close,
    tenkan: -input.tenkan,
    kijun: -input.kijun,
    tenkanBefore: -input.tenkanBefore,
    kijunBefore: -input.kijunBefore,
    position: flip[input.position],
    positionBefore: flip[input.positionBefore],
    cloudTop: -input.cloudBottom,
    cloudBottom: -input.cloudTop,
    futureSpanA: -input.futureSpanA,
    futureSpanB: -input.futureSpanB,
    chikouDelta: -input.chikouDelta,
  };
}

const buy = (change: Partial<IchimokuInput> = {}, params = P) =>
  ichimokuAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('ichimokuAt', () => {
  it('is a BUY on a Tenkan cross over the Kijun, over the cloud, with the stop under the top of the cloud', () => {
    const found = buy();
    // 4 + 0.4 under the close, between the least (3) and the most (7)
    expect(found?.stopLoss).toBeCloseTo(4003.6, 9);
    expect(found?.facts).toMatchObject({
      trigger: 'TK_CROSS',
      tenkan: 4007,
      kijun: 4006,
      cloudTop: 4004,
      cloudBottom: 4000,
      atr5m: 2,
    });
    expect(found?.facts.distanceAtr).toBeCloseTo(2, 9);
    expect(found?.facts.chikouAtr).toBeCloseTo(3, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(2.2, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(4.4, 9);
  });

  it('is the exact mirror for a SELL: under the cloud, the Tenkan crossing under the Kijun', () => {
    const sell = ichimokuAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.facts.trigger).toBe('TK_CROSS');
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.distanceAtr).toBeCloseTo(found?.facts.distanceAtr ?? 0, 9);
    expect(sell?.facts.chikouAtr).toBeCloseTo(found?.facts.chikouAtr ?? 0, 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(ichimokuAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(ichimokuAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('takes the price coming out of the cloud with the Tenkan already over the Kijun, and not a price that was over the cloud already', () => {
    const out = buy({ positionBefore: 'INSIDE', tenkanBefore: 4006.5 });
    expect(out?.facts.trigger).toBe('KUMO_BREAK');
    expect(buy({ positionBefore: 'ABOVE', tenkanBefore: 4006.5 })).toBeNull();
    // under the cloud before, and the lines already crossed: also a break
    expect(buy({ positionBefore: 'BELOW', tenkanBefore: 4006.5 })?.facts.trigger).toBe(
      'KUMO_BREAK',
    );
  });

  it('wants the price over the cloud, with the Tenkan over the Kijun now', () => {
    expect(buy({ position: 'INSIDE' })).toBeNull();
    expect(buy({ position: 'BELOW' })).toBeNull();
    expect(buy({ tenkan: 4006 })).toBeNull();
    expect(buy({ tenkan: 4005.5 })).toBeNull();
  });

  it('wants the lagging span and the cloud ahead to agree, and the close over the Kijun', () => {
    expect(buy({ chikouDelta: 0 })).toBeNull();
    expect(buy({ chikouDelta: -1 })).toBeNull();
    expect(buy({ futureSpanA: 4002, futureSpanB: 4006 })).toBeNull();
    expect(buy({ futureSpanA: 4004, futureSpanB: 4004 })).toBeNull();
    expect(buy({ kijun: 4008, tenkan: 4009, tenkanBefore: 4007.5, kijunBefore: 4008 })).toBeNull();
  });

  it('does not chase a price that is more than 4 ATR beyond the cloud', () => {
    expect(buy({ close: 4012 })).not.toBeNull();
    expect(buy({ close: 4012.125 })).toBeNull();
    expect(buy({ close: 4012.125 }, { ...P, maxCloudDistanceAtr: 5 })).not.toBeNull();
  });

  it('keeps the stop between 1.5 and 3.5 ATR from the close', () => {
    // the Kijun at 4007.5 and the top of the cloud at 4007 are 1 USD under the close: 1 + 0.4 is under the least (3)
    const near = buy({
      kijun: 4007.5,
      kijunBefore: 4007.5,
      tenkan: 4007.75,
      tenkanBefore: 4007,
      cloudTop: 4007,
      cloudBottom: 4003,
    });
    expect(near?.stopLoss).toBeCloseTo(4005, 9);
    expect(near?.facts.stopAtr).toBeCloseTo(1.5, 9);
    // a cloud 18 USD under the close, when the distance is allowed: the most is 7
    const far = buy(
      {
        cloudTop: 3990,
        cloudBottom: 3986,
        kijun: 3995,
        kijunBefore: 3995,
        tenkan: 4001,
        tenkanBefore: 3994,
      },
      { ...P, maxCloudDistanceAtr: 100 },
    );
    expect(far?.stopLoss).toBeCloseTo(4001, 9);
    expect(far?.facts.stopAtr).toBeCloseTo(3.5, 9);
  });

  it('has no setup without a range', () => {
    expect(buy({ atr: 0 })).toBeNull();
  });
});
