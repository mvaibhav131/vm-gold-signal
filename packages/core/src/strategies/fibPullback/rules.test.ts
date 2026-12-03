import { describe, expect, it } from 'vitest';

import { pullbackAt, type FibPullbackInput } from './rules';
import { FIB_PULLBACK_DEFAULTS } from './types';

const P = FIB_PULLBACK_DEFAULTS;

/**
 * ATR 2. The leg went from 4000 to 4020 (10 ATR) and ended 10 candles ago, the swings point up. The candle came down to 4009 (55 percent
 * of the leg), and closed at 4012 with a body of 2 in the upper part of its range (86 percent); the RSI is 45.
 */
const BUY_INPUT: FibPullbackInput = {
  open: 4010,
  high: 4012.5,
  low: 4009,
  close: 4012,
  atr: 2,
  rsi: 45,
  legStart: 4000,
  legEnd: 4020,
  legAgeCandles: 10,
  structure: 'UP',
};

/** The same market with every price negated: the leg goes down, the swings point down, and the RSI is 100 minus itself. */
function mirror(input: FibPullbackInput): FibPullbackInput {
  const flip = { UP: 'DOWN', DOWN: 'UP', RANGE: 'RANGE' } as const;
  return {
    ...input,
    open: -input.open,
    high: -input.low,
    low: -input.high,
    close: -input.close,
    rsi: 100 - input.rsi,
    legStart: -input.legStart,
    legEnd: -input.legEnd,
    structure: input.structure === null ? null : flip[input.structure],
  };
}

/** A zone of 25 to 75 percent of the leg of 20: the retracements 5 and 15 are exact numbers. */
const WIDE = { ...P, zoneFrom: 0.25, zoneTo: 0.75 };

const buy = (change: Partial<FibPullbackInput> = {}, params = P) =>
  pullbackAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('pullbackAt', () => {
  it('is a BUY on a candle that pulled back into the zone of an up leg and closed up, with the stop under its low', () => {
    const found = buy();
    // 3 + 0.4 under the close: between the least (3) and the most (7)
    expect(found?.stopLoss).toBeCloseTo(4008.6, 9);
    expect(found?.facts).toMatchObject({
      legStart: 4000,
      legEnd: 4020,
      rsi: 45,
      structure: 'UP',
      atr5m: 2,
    });
    expect(found?.facts.legAtr).toBeCloseTo(10, 9);
    expect(found?.facts.retracement).toBeCloseTo(0.55, 9);
    expect(found?.facts.wickRatio).toBeCloseTo(1 / 3.5, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(1.7, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(3.4, 9);
  });

  it('is the exact mirror for a SELL: a down leg, the candle pulled up into the zone and closed down', () => {
    const sell = pullbackAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.structure).toBe('DOWN');
    expect(sell?.facts.retracement).toBeCloseTo(found?.facts.retracement ?? 0, 9);
    expect(sell?.facts.wickRatio).toBeCloseTo(found?.facts.wickRatio ?? 0, 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(pullbackAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(pullbackAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('wants the low to retrace between the two ends of the zone', () => {
    // 25 percent is a retracement of 5: the low at 4015
    expect(buy({ open: 4015.5, low: 4015, high: 4017.5, close: 4017 }, WIDE)).not.toBeNull();
    expect(buy({ open: 4015.5, low: 4015.125, high: 4017.5, close: 4017 }, WIDE)).toBeNull();
    expect(buy({ open: 4005.5, low: 4005, high: 4007.5, close: 4007 }, WIDE)).not.toBeNull();
    expect(buy({ open: 4005.5, low: 4004.875, high: 4007.5, close: 4007 }, WIDE)).toBeNull();
    // the real zone is 38.2 to 70.5 percent
    expect(buy({ low: 4017, open: 4017.5, high: 4018.5, close: 4018 })).toBeNull();
    expect(buy({ low: 4004, open: 4004.5, high: 4007, close: 4006.5 })).toBeNull();
  });

  it('is not made when the candle went beyond the end of the leg or broke its start', () => {
    const topped = { open: 4010, low: 4009, high: 4020, close: 4019 };
    expect(buy(topped)).not.toBeNull();
    expect(buy({ ...topped, high: 4020.125 })).toBeNull();
    expect(buy({ low: 4000 })).toBeNull();
  });

  it('wants a leg of at least 3 ATR that ended at most 60 candles ago', () => {
    expect(buy({}, { ...P, minLegAtr: 10 })).not.toBeNull();
    expect(buy({}, { ...P, minLegAtr: 10.125 })).toBeNull();
    expect(buy({ legAgeCandles: 60 })).not.toBeNull();
    expect(buy({ legAgeCandles: 61 })).toBeNull();
  });

  it('wants the swings not to point against the trade', () => {
    expect(buy({ structure: 'RANGE' })).not.toBeNull();
    expect(buy({ structure: 'DOWN' })).toBeNull();
    expect(buy({ structure: null })).toBeNull();
  });

  it('wants a candle that closes up, in the upper half of its range', () => {
    expect(buy({ open: 4012, close: 4012 })).toBeNull();
    expect(buy({ open: 4012.25, close: 4012 })).toBeNull();
    // the close at 4010.5 is 43 percent up a range of 3.5
    expect(buy({ open: 4009.5, close: 4010.5 })).toBeNull();
    expect(buy({ open: 4009.25, close: 4010.75 })).not.toBeNull();
  });

  it('wants the RSI at most 60 on the side of the trade', () => {
    expect(buy({ rsi: 60 })).not.toBeNull();
    expect(buy({ rsi: 60.125 })).toBeNull();
  });

  it('keeps the stop between 1.5 and 3.5 ATR from the close', () => {
    // the low is 1 under the close: 1.4 is under the least (3)
    const near = buy({
      legStart: 4010,
      legEnd: 4030,
      low: 4021.5,
      open: 4021.75,
      high: 4023,
      close: 4022.5,
    });
    expect(near?.stopLoss).toBeCloseTo(4022.5 - 3, 9);
    expect(near?.facts.stopAtr).toBeCloseTo(1.5, 9);
    // the low is 12 under the close, with a leg of 40: the most is 7
    const far = buy({
      legStart: 3980,
      legEnd: 4020,
      low: 4000,
      open: 4001,
      high: 4013,
      close: 4012,
    });
    expect(far?.stopLoss).toBeCloseTo(4005, 9);
    expect(far?.facts.stopAtr).toBeCloseTo(3.5, 9);
  });

  it('has no setup without a range', () => {
    expect(buy({ atr: 0 })).toBeNull();
    expect(buy({ high: 4010, low: 4010, open: 4010, close: 4010 })).toBeNull();
  });
});
