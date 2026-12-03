import { describe, expect, it } from 'vitest';

import { divergenceAt, type DivergenceInput } from './rules';
import { RSI_DIVERGENCE_DEFAULTS } from './types';

const P = RSI_DIVERGENCE_DEFAULTS;

/**
 * ATR 2. Two swing lows 22 candles apart: 3995 with an RSI of 20, then 3994 (1 USD lower, half an ATR) with an RSI of 32. The candle that
 * confirmed the second swing closed up, at 3998 from 3996.
 */
const BUY_INPUT: DivergenceInput = {
  open: 3996,
  close: 3998,
  atr: 2,
  price1: 3995,
  price2: 3994,
  rsi1: 20,
  rsi2: 32,
  gapCandles: 22,
};

/** The same market with every price negated: two swing highs, the second higher, and the RSI is 100 minus itself. */
function mirror(input: DivergenceInput): DivergenceInput {
  return {
    ...input,
    open: -input.open,
    close: -input.close,
    price1: -input.price1,
    price2: -input.price2,
    rsi1: 100 - input.rsi1,
    rsi2: 100 - input.rsi2,
  };
}

const buy = (change: Partial<DivergenceInput> = {}, params = P) =>
  divergenceAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('divergenceAt', () => {
  it('is a BUY on a lower low with a higher RSI, with the stop under the second low', () => {
    const found = buy();
    // 4 + 0.4 under the close: between the least (3) and the most (7)
    expect(found?.stopLoss).toBeCloseTo(3993.6, 9);
    expect(found?.facts).toMatchObject({
      price1: 3995,
      price2: 3994,
      rsi1: 20,
      rsi2: 32,
      gapCandles: 22,
      atr5m: 2,
    });
    expect(found?.facts.priceDiffAtr).toBeCloseTo(0.5, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(2.2, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(4.4, 9);
  });

  it('is the exact mirror for a SELL: a higher high with a lower RSI', () => {
    const sell = divergenceAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.priceDiffAtr).toBeCloseTo(found?.facts.priceDiffAtr ?? 0, 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(divergenceAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(divergenceAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('wants the second swing to be beyond the first by at least 0.15 ATR', () => {
    const wide = { ...P, minPriceDiffAtr: 0.25 };
    expect(buy({ price2: 3994.5 }, wide)).not.toBeNull();
    expect(buy({ price2: 3994.625 }, wide)).toBeNull();
    expect(buy({ price2: 3995 })).toBeNull();
    expect(buy({ price2: 3996 })).toBeNull();
  });

  it('wants the RSI of the second swing to be at least 3 points better', () => {
    expect(buy({ rsi2: 23 })).not.toBeNull();
    expect(buy({ rsi2: 22.875 })).toBeNull();
    expect(buy({ rsi2: 15 })).toBeNull();
  });

  it('wants the RSI of the first swing to have been at most 40', () => {
    expect(buy({ rsi1: 40, rsi2: 50 })).not.toBeNull();
    expect(buy({ rsi1: 40.125, rsi2: 50 })).toBeNull();
  });

  it('wants the swings 6 to 60 candles apart', () => {
    expect(buy({ gapCandles: 6 })).not.toBeNull();
    expect(buy({ gapCandles: 5 })).toBeNull();
    expect(buy({ gapCandles: 60 })).not.toBeNull();
    expect(buy({ gapCandles: 61 })).toBeNull();
  });

  it('wants the confirming candle to close up', () => {
    expect(buy({ open: 3998 })).toBeNull();
    expect(buy({ open: 3999 })).toBeNull();
  });

  it('keeps the stop between 1.5 and 3.5 ATR from the close', () => {
    // the second low is 1 under the close: 1.4 is under the least (3)
    const near = buy({ price2: 3997, price1: 3998, close: 3998, open: 3997 });
    expect(near?.stopLoss).toBeCloseTo(3995, 9);
    expect(near?.facts.stopAtr).toBeCloseTo(1.5, 9);
    // the second low is 15 under the close: the most is 7
    const far = buy({ price2: 3983, price1: 3984, close: 3998, open: 3990 });
    expect(far?.stopLoss).toBeCloseTo(3991, 9);
    expect(far?.facts.stopAtr).toBeCloseTo(3.5, 9);
  });

  it('has no setup without a range', () => {
    expect(buy({ atr: 0 })).toBeNull();
  });
});
