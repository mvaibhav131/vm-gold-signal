import { describe, expect, it } from 'vitest';

import { flipAt, type HeikinSarInput } from './rules';
import { HEIKIN_SAR_DEFAULTS } from './types';

const P = HEIKIN_SAR_DEFAULTS;

/**
 * ATR 2, the close 3 over the SAR, which flipped up one candle ago. The Heikin-Ashi candle is bullish (the second in a row) with a range
 * of 4 and a lower wick of 0.25 (6 percent of the range); the close is over the EMA 50 and the ADX is 22.
 */
const BUY_INPUT: HeikinSarInput = {
  close: 4008,
  atr: 2,
  sar: { value: 4005, direction: 'UP', sinceFlip: 1 },
  ha: { o: 4005.25, h: 4009, l: 4005, c: 4008.5, streak: 2 },
  ema: 4004,
  adx: 22,
};

/** The same market with every price negated: the Heikin-Ashi candle is bearish, and its upper wick is the one that must be flat. */
function mirror(input: HeikinSarInput): HeikinSarInput {
  return {
    close: -input.close,
    atr: input.atr,
    sar: {
      value: -input.sar.value,
      direction: input.sar.direction === 'UP' ? 'DOWN' : 'UP',
      sinceFlip: input.sar.sinceFlip,
    },
    ha: {
      o: -input.ha.o,
      h: -input.ha.l,
      l: -input.ha.h,
      c: -input.ha.c,
      streak: -input.ha.streak,
    },
    ema: -input.ema,
    adx: input.adx,
  };
}

const buy = (change: Partial<HeikinSarInput> = {}, params = P) =>
  flipAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('flipAt', () => {
  it('is a BUY when the SAR has flipped up with a bullish Heikin-Ashi candle over the EMA, with the stop under the SAR', () => {
    const found = buy();
    // 3 + 0.4 under the close: between the least (3) and the most (7)
    expect(found?.stopLoss).toBeCloseTo(4004.6, 9);
    expect(found?.facts).toMatchObject({
      sar: 4005,
      flippedCandlesAgo: 1,
      haStreak: 2,
      ema: 4004,
      adx: 22,
      atr5m: 2,
    });
    expect(found?.facts.haOpposingWick).toBeCloseTo(0.0625, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(1.7, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(3.4, 9);
  });

  it('is the exact mirror for a SELL: the SAR flips down with a bearish candle under the EMA', () => {
    const sell = flipAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.haStreak).toBe(found?.facts.haStreak);
    expect(sell?.facts.haOpposingWick).toBeCloseTo(found?.facts.haOpposingWick ?? 0, 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(flipAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(flipAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('wants the SAR to point the way of the trade and to have flipped within 3 candles', () => {
    expect(buy({ sar: { value: 4005, direction: 'UP', sinceFlip: 0 } })).not.toBeNull();
    expect(buy({ sar: { value: 4005, direction: 'UP', sinceFlip: 3 } })).not.toBeNull();
    expect(buy({ sar: { value: 4005, direction: 'UP', sinceFlip: 4 } })).toBeNull();
    expect(buy({ sar: { value: 4005, direction: 'UP', sinceFlip: Infinity } })).toBeNull();
    expect(buy({ sar: { value: 4011, direction: 'DOWN', sinceFlip: 0 } })).toBeNull();
    expect(buy({}, { ...P, flipWithin: 0 })).toBeNull();
  });

  it('wants the Heikin-Ashi candle to have the colour of the trade for at least the streak that is asked (2)', () => {
    expect(buy({ ha: { ...BUY_INPUT.ha, streak: 0 } })).toBeNull();
    expect(buy({ ha: { ...BUY_INPUT.ha, streak: -2 } })).toBeNull();
    expect(buy({ ha: { ...BUY_INPUT.ha, streak: 1 } })).toBeNull();
    expect(buy({ ha: { ...BUY_INPUT.ha, streak: 3 } })).not.toBeNull();
    expect(buy({ ha: { ...BUY_INPUT.ha, streak: 1 } }, { ...P, minStreak: 1 })).not.toBeNull();
  });

  it('wants a small wick against the trade on the Heikin-Ashi candle: at most 35 percent of its range', () => {
    // a range of 4: 1.4 is the most
    expect(buy({ ha: { o: 4006.25, h: 4009, l: 4005, c: 4008.5, streak: 2 } })).not.toBeNull();
    expect(buy({ ha: { o: 4006.5, h: 4009, l: 4005, c: 4008.5, streak: 2 } })).toBeNull();
  });

  it('wants the close over the EMA and an ADX of at least 15', () => {
    expect(buy({ ema: 4008 })).toBeNull();
    expect(buy({ ema: 4009 })).toBeNull();
    expect(buy({ adx: 15 })).not.toBeNull();
    expect(buy({ adx: 14.875 })).toBeNull();
  });

  it('keeps the stop between 1.5 and 3.5 ATR from the close', () => {
    // the SAR is 1 under the close: 1 + 0.4 is under the least (3)
    const near = buy({ sar: { value: 4007, direction: 'UP', sinceFlip: 1 } });
    expect(near?.stopLoss).toBeCloseTo(4005, 9);
    expect(near?.facts.stopAtr).toBeCloseTo(1.5, 9);
    // the SAR is 15 under the close: the most is 7
    const far = buy({ sar: { value: 3993, direction: 'UP', sinceFlip: 1 } });
    expect(far?.stopLoss).toBeCloseTo(4001, 9);
    expect(far?.facts.stopAtr).toBeCloseTo(3.5, 9);
  });

  it('has no setup without a range', () => {
    expect(buy({ atr: 0 })).toBeNull();
    expect(buy({ ha: { o: 4005, h: 4005, l: 4005, c: 4005, streak: 2 } })).toBeNull();
  });
});
