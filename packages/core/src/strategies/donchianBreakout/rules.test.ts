import { describe, expect, it } from 'vitest';

import { breakoutAt, type DonchianInput } from './rules';
import { DONCHIAN_BREAKOUT_DEFAULTS } from './types';

const P = DONCHIAN_BREAKOUT_DEFAULTS;

/** ATR 2, a channel of 4010 over 3996: the candle closes 5 over the top with a body of 5 (2.5 ATR) at the top of its range. */
const BUY_INPUT: DonchianInput = {
  open: 4010,
  high: 4015.5,
  low: 4009.5,
  close: 4015,
  atr: 2,
  priorUpper: 4010,
  priorLower: 3996,
  adx: 25,
  plusDI: 30,
  minusDI: 10,
  choppiness: 40,
};

/** The same market with every price negated: the top of the channel is its bottom, and the directional lines swap. */
function mirror(input: DonchianInput): DonchianInput {
  return {
    ...input,
    open: -input.open,
    high: -input.low,
    low: -input.high,
    close: -input.close,
    priorUpper: -input.priorLower,
    priorLower: -input.priorUpper,
    plusDI: input.minusDI,
    minusDI: input.plusDI,
  };
}

const buy = (change: Partial<DonchianInput> = {}, params = P) =>
  breakoutAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('breakoutAt', () => {
  it('is a BUY on a close over the channel, with the stop at the middle of the channel less the most of 3.5 ATR', () => {
    const found = buy();
    // the middle is 4003: 12 + 0.4 under the close is over the most (7), so the stop is 4008
    expect(found?.stopLoss).toBeCloseTo(4008, 9);
    expect(found?.facts).toMatchObject({
      channelHigh: 4010,
      channelLow: 3996,
      adx: 25,
      plusDI: 30,
      minusDI: 10,
      choppiness: 40,
      atr5m: 2,
    });
    expect(found?.facts.breakAtr).toBeCloseTo(2.5, 9);
    expect(found?.facts.bodyAtr).toBeCloseTo(2.5, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(3.5, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(7, 9);
  });

  it('is the exact mirror for a SELL: the same candle in the negated market', () => {
    const sell = breakoutAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.breakAtr).toBeCloseTo(found?.facts.breakAtr ?? 0, 9);
    expect(sell?.facts.bodyAtr).toBeCloseTo(found?.facts.bodyAtr ?? 0, 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(breakoutAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(breakoutAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('wants the close at least 0.1 ATR beyond the channel', () => {
    const shape = { open: 4009, low: 4009, high: 4010.5 };
    expect(buy({ ...shape, close: 4010.25 })).not.toBeNull();
    expect(buy({ ...shape, close: 4010.125 })).toBeNull();
  });

  it('wants a body of at least 0.5 ATR in the direction of the trade', () => {
    expect(buy({ open: 4014 })).not.toBeNull();
    expect(buy({ open: 4014.125 })).toBeNull();
  });

  it('wants the close in the outer 30 percent of the range of the candle', () => {
    expect(buy({ high: 4019 })).toBeNull();
    expect(buy({ low: 4014.25, high: 4015.25, open: 4014 })).not.toBeNull();
  });

  it('wants an ADX of at least 18 with the directional line of the trade over the other', () => {
    expect(buy({ adx: 18 })).not.toBeNull();
    expect(buy({ adx: 17.875 })).toBeNull();
    expect(buy({ plusDI: 10, minusDI: 30 })).toBeNull();
    expect(buy({ plusDI: 20, minusDI: 20 })).toBeNull();
  });

  it('wants a choppiness index of at most 55', () => {
    expect(buy({ choppiness: 55 })).not.toBeNull();
    expect(buy({ choppiness: 55.125 })).toBeNull();
  });

  it('keeps the stop at least 1.5 ATR from the close when the channel is narrow', () => {
    // the middle is 4009: 6 + 0.4 under the close, then a narrow channel of 4010 over 4008 and a close 0.5 over it
    const narrow = buy({
      priorLower: 4008,
      open: 4009.5,
      low: 4009.25,
      high: 4010.75,
      close: 4010.5,
    });
    expect(narrow?.stopLoss).toBeCloseTo(4010.5 - 3, 9);
    expect(narrow?.facts.stopAtr).toBeCloseTo(1.5, 9);
  });

  it('has no setup without a range', () => {
    expect(buy({ atr: 0 })).toBeNull();
    expect(buy({ high: 4015, low: 4015, open: 4015 })).toBeNull();
  });
});
