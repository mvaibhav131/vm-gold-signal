import { describe, expect, it } from 'vitest';

import { reversionAt, type ReversionInput } from './rules';
import { BAND_REVERSION_DEFAULTS } from './types';

const P = BAND_REVERSION_DEFAULTS;

/** ATR 2. The candle before closed 2 under its lower band (1 ATR) with an RSI of 30; this one closes 1 over the band with a body of 1.5. */
const BUY_INPUT: ReversionInput = {
  open: 3999.5,
  close: 4001,
  atr: 2,
  bands: { lower: 4000, middle: 4010, upper: 4020 },
  bandsBefore: { lower: 4001, upper: 4021 },
  closeBefore: 3999,
  rsi: 38,
  rsiBefore: 30,
  stochK: 25,
  stochD: 20,
  adx: 22,
  lowestLow: 3997,
  highestHigh: 4002,
};

/** The same market with every price negated: the lower band is the upper one, the RSI and the stochastic are 100 minus themselves. */
function mirror(input: ReversionInput): ReversionInput {
  return {
    ...input,
    open: -input.open,
    close: -input.close,
    bands: { lower: -input.bands.upper, middle: -input.bands.middle, upper: -input.bands.lower },
    bandsBefore: { lower: -input.bandsBefore.upper, upper: -input.bandsBefore.lower },
    closeBefore: -input.closeBefore,
    rsi: 100 - input.rsi,
    rsiBefore: 100 - input.rsiBefore,
    stochK: 100 - input.stochK,
    stochD: 100 - input.stochD,
    lowestLow: -input.highestHigh,
    highestHigh: -input.lowestLow,
  };
}

const buy = (change: Partial<ReversionInput> = {}, params = P) =>
  reversionAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('reversionAt', () => {
  it('is a BUY when the candle before closed under the lower band and this one closes back over it, with the stop under the lows', () => {
    const found = buy();
    // beyond = 4001 - 3997 + 0.6 = 4.6 USD, between the least (3) and the most (7)
    expect(found?.stopLoss).toBeCloseTo(3996.4, 9);
    expect(found?.facts).toMatchObject({
      band: 4001,
      middle: 4010,
      rsiExtreme: 30,
      stochK: 25,
      stochD: 20,
      adx: 22,
      atr5m: 2,
    });
    expect(found?.facts.outsideAtr).toBeCloseTo(1, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(4.6, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(2.3, 9);
  });

  it('is the exact mirror for a SELL: the same candles in the negated market', () => {
    const sell = reversionAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.band).toBeCloseTo(-(found?.facts.band ?? 0), 9);
    expect(sell?.facts.outsideAtr).toBeCloseTo(found?.facts.outsideAtr ?? 0, 9);
    expect(sell?.facts.rsiExtreme).toBeCloseTo(100 - (found?.facts.rsiExtreme ?? 0), 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(reversionAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(reversionAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('wants the candle before outside the band, and this one back inside it', () => {
    // the bands of the candle before are the ones its close is measured against
    expect(buy({ closeBefore: 4001 })).toBeNull();
    expect(buy({ closeBefore: 4001.1 })).toBeNull();
    expect(buy({ close: 4000, open: 3999 })).toBeNull();
    expect(buy({ close: 3999.9, open: 3999 })).toBeNull();
  });

  it('wants a body of at least 0.2 ATR in the direction of the trade', () => {
    expect(buy({ open: 4000.6 })).not.toBeNull();
    expect(buy({ open: 4000.7 })).toBeNull();
    expect(buy({ open: 4002 })).toBeNull();
  });

  it('wants the RSI of the candle before or of this one to be 35 or less', () => {
    expect(buy({ rsi: 35, rsiBefore: 50 })).not.toBeNull();
    expect(buy({ rsi: 50, rsiBefore: 35 })).not.toBeNull();
    expect(buy({ rsi: 36, rsiBefore: 36 })).toBeNull();
  });

  it('wants the Stochastic RSI to turn up (K over D) and not to be more than 10 over 50 already', () => {
    expect(buy({ stochK: 20, stochD: 20 })).toBeNull();
    expect(buy({ stochK: 15, stochD: 20 })).toBeNull();
    expect(buy({ stochK: 60, stochD: 55 })).not.toBeNull();
    expect(buy({ stochK: 60.1, stochD: 55 })).toBeNull();
  });

  it('is not made in a strong trend', () => {
    expect(buy({ adx: 30 })).not.toBeNull();
    expect(buy({ adx: 30.1 })).toBeNull();
  });

  it('keeps the stop between 1.5 and 3.5 ATR from the close', () => {
    // the lows are 1 under the close: 1 + 0.6 = 1.6 USD, the least is 3
    expect(buy({ lowestLow: 4000 })?.stopLoss).toBeCloseTo(3998, 9);
    // the lows are 12 under the close, and the most is 7
    const far = buy({ lowestLow: 3989 });
    expect(far?.stopLoss).toBeCloseTo(3994, 9);
    expect(far?.facts.stopAtr).toBeCloseTo(3.5, 9);
  });

  it('has no setup without a range', () => {
    expect(buy({ atr: 0 })).toBeNull();
  });
});
