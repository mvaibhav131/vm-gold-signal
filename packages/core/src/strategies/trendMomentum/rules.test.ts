import { describe, expect, it } from 'vitest';

import { momentumAt, type MomentumInput } from './rules';
import { TREND_MOMENTUM_DEFAULTS } from './types';

const P = TREND_MOMENTUM_DEFAULTS;

/** Every reading points up: ATR 2, so the body of 0.5 is 0.25 ATR and the stop (3 + 0.4 under the close) is 1.7 ATR. */
const BUY_INPUT: MomentumInput = {
  open: 4007.5,
  close: 4008,
  atr: 2,
  supertrend: { value: 4005, direction: 'UP' },
  macdHistogram: 0.3,
  macdHistogramBefore: -0.1,
  emaFast: 4006,
  emaMid: 4003,
  adx: 25,
  plusDI: 28,
  minusDI: 15,
  hourFast: 4004,
  hourMid: 4000,
};

/** The same market with every price negated: the readings that point up point down. */
function mirror(input: MomentumInput): MomentumInput {
  return {
    ...input,
    open: -input.open,
    close: -input.close,
    supertrend: {
      value: -input.supertrend.value,
      direction: input.supertrend.direction === 'UP' ? 'DOWN' : 'UP',
    },
    macdHistogram: -input.macdHistogram,
    macdHistogramBefore: -input.macdHistogramBefore,
    emaFast: -input.emaFast,
    emaMid: -input.emaMid,
    plusDI: input.minusDI,
    minusDI: input.plusDI,
    hourFast: input.hourFast === null ? null : -input.hourFast,
    hourMid: input.hourMid === null ? null : -input.hourMid,
  };
}

const buy = (change: Partial<MomentumInput> = {}, params = P) =>
  momentumAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('momentumAt', () => {
  it('is a BUY when every reading points up and the histogram turns over zero, with the stop under the Supertrend line', () => {
    const found = buy();
    expect(found?.stopLoss).toBeCloseTo(4008 - 3.4, 9);
    expect(found?.facts).toMatchObject({
      trend1h: 'UP',
      supertrend: 4005,
      macdHistogram: 0.3,
      macdHistogramBefore: -0.1,
      adx: 25,
      plusDI: 28,
      minusDI: 15,
      emaFast5m: 4006,
      emaMid5m: 4003,
      atr5m: 2,
    });
    expect(found?.facts.bodyAtr).toBeCloseTo(0.25, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(3.4, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(1.7, 9);
  });

  it('is the exact mirror for a SELL: the same readings in the negated market', () => {
    const sell = momentumAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(sell?.facts.trend1h).toBe('DOWN');
    expect(sell?.facts.bodyAtr).toBeCloseTo(found?.facts.bodyAtr ?? 0, 9);
    // a BUY is not made in the mirrored market, and a SELL is not made in the market of the BUY
    expect(momentumAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(momentumAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('wants the Supertrend to point the way of the trade', () => {
    expect(buy({ supertrend: { value: 4012, direction: 'DOWN' } })).toBeNull();
  });

  it('wants the histogram over zero now and not over zero on the candle before', () => {
    expect(buy({ macdHistogramBefore: 0 })).not.toBeNull();
    expect(buy({ macdHistogramBefore: 0.01 })).toBeNull();
    expect(buy({ macdHistogram: 0 })).toBeNull();
    expect(buy({ macdHistogram: -0.2 })).toBeNull();
  });

  it('wants the averages and the close on the side of the trade', () => {
    expect(buy({ emaFast: 4002 })).toBeNull();
    expect(buy({ close: 4002.9, open: 4002.2 })).toBeNull();
  });

  it('wants an ADX of at least 18 and the directional lines on the side of the trade', () => {
    expect(buy({ adx: 18 })).not.toBeNull();
    expect(buy({ adx: 17.9 })).toBeNull();
    expect(buy({ plusDI: 15, minusDI: 28 })).toBeNull();
    expect(buy({ plusDI: 20, minusDI: 20 })).toBeNull();
  });

  it('wants a candle that closes at least 0.2 ATR in the direction of the trade', () => {
    expect(buy({ open: 4007.6 })).not.toBeNull();
    expect(buy({ open: 4007.7 })).toBeNull();
    expect(buy({ open: 4008.5 })).toBeNull();
  });

  it('wants the 1h chart to agree, unless it is told not to read it', () => {
    expect(buy({ hourFast: 3999, hourMid: 4000 })).toBeNull();
    expect(buy({ hourFast: null, hourMid: null })).toBeNull();
    const free = { ...P, requireHourTrend: false };
    expect(buy({ hourFast: 3999, hourMid: 4000 }, free)?.facts.trend1h).toBe('DOWN');
    expect(buy({ hourFast: null, hourMid: null }, free)?.facts.trend1h).toBeNull();
  });

  it('keeps the stop between 1.5 and 3.5 ATR from the close', () => {
    // the line is 0.5 under the close: 0.5 + 0.4 = 0.9 USD, the least is 3
    expect(buy({ supertrend: { value: 4007.5, direction: 'UP' } })?.stopLoss).toBeCloseTo(4005, 9);
    // the line is 20 under the close, and the most is 7
    const far = buy({ supertrend: { value: 3988, direction: 'UP' } });
    expect(far?.stopLoss).toBeCloseTo(4001, 9);
    expect(far?.facts.stopAtr).toBeCloseTo(3.5, 9);
  });

  it('has no setup without a range', () => {
    expect(buy({ atr: 0 })).toBeNull();
  });
});
