import { describe, expect, it } from 'vitest';

import { breakoutAt, type SessionBreakoutInput } from './rules';
import { SESSION_BREAKOUT_DEFAULTS } from './types';

const P = SESSION_BREAKOUT_DEFAULTS;

/** ATR 2, a range of 8 (4 ATR). The close is 1 over the high, the close before 1 under it, the 20 is over the 50. */
const BUY_INPUT: SessionBreakoutInput = {
  session: 'LONDON',
  close: 4005,
  closeBefore: 4003,
  atr: 2,
  rangeHigh: 4004,
  rangeLow: 3996,
  emaFast: 4002,
  emaMid: 4000,
};

/** The same market with every price negated: the high of the range is the low, and the averages swap sides. */
function mirror(input: SessionBreakoutInput): SessionBreakoutInput {
  return {
    ...input,
    close: -input.close,
    closeBefore: -input.closeBefore,
    rangeHigh: -input.rangeLow,
    rangeLow: -input.rangeHigh,
    emaFast: -input.emaFast,
    emaMid: -input.emaMid,
  };
}

const buy = (change: Partial<SessionBreakoutInput> = {}, params = P) =>
  breakoutAt('BUY', { ...BUY_INPUT, ...change }, params);

describe('breakoutAt', () => {
  it('is a BUY on the first close over the high of the range, with the stop at the other side of it', () => {
    const found = buy();
    // beyond = 4005 - 3996 + 0.4 = 9.4 USD, and the most is 4 ATR = 8
    expect(found?.stopLoss).toBeCloseTo(4005 - 8, 9);
    expect(found?.facts).toMatchObject({
      session: 'LONDON',
      rangeHigh: 4004,
      rangeLow: 3996,
      emaFast5m: 4002,
      emaMid5m: 4000,
      atr5m: 2,
    });
    expect(found?.facts.rangeAtr).toBeCloseTo(4, 9);
    expect(found?.facts.breakAtr).toBeCloseTo(0.5, 9);
    expect(found?.facts.stopAtr).toBeCloseTo(4, 9);
    expect(found?.facts.stopUsd).toBeCloseTo(8, 9);
  });

  it('is the exact mirror for a SELL: the first close under the low of the range', () => {
    const sell = breakoutAt('SELL', mirror(BUY_INPUT), P);
    const found = buy();
    expect(sell).not.toBeNull();
    expect(sell?.stopLoss).toBeCloseTo(-(found?.stopLoss ?? 0), 9);
    expect(sell?.facts.breakAtr).toBeCloseTo(found?.facts.breakAtr ?? 0, 9);
    expect(sell?.facts.rangeAtr).toBeCloseTo(found?.facts.rangeAtr ?? 0, 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(found?.facts.stopUsd ?? 0, 9);
    expect(breakoutAt('BUY', mirror(BUY_INPUT), P)).toBeNull();
    expect(breakoutAt('SELL', BUY_INPUT, P)).toBeNull();
  });

  it('wants the close at least 0.1 ATR over the edge, and the close before not to be', () => {
    // the margin is 0.2: a close 0.25 over the edge is enough, 0.125 is not
    expect(buy({ close: 4004.25 })).not.toBeNull();
    expect(buy({ close: 4004.125 })).toBeNull();
    // a second close over the edge is not the first
    expect(buy({ closeBefore: 4004.25 })).toBeNull();
    expect(buy({ closeBefore: 4004.125 })).not.toBeNull();
  });

  it('wants a range between 0.8 and 6 ATR wide', () => {
    // ATR 2: from 1.6 to 12 USD
    expect(buy({ rangeLow: 4002 })).not.toBeNull();
    expect(buy({ rangeLow: 4002.5 })).toBeNull();
    expect(buy({ rangeLow: 3992 })).not.toBeNull();
    expect(buy({ rangeLow: 3991.5 })).toBeNull();
  });

  it('wants the 5m averages to agree, unless it is told not to read them', () => {
    expect(buy({ emaFast: 3999, emaMid: 4000 })).toBeNull();
    expect(buy({ emaFast: 4000, emaMid: 4000 })).toBeNull();
    expect(buy({ emaFast: 3999, emaMid: 4000 }, { ...P, requireTrend: false })).not.toBeNull();
  });

  it('keeps the stop between 1.5 and 4 ATR from the close', () => {
    // a range of 2 and a close 0.4 over it: 2.4 + 0.4 = 2.8 USD, the least is 3
    const narrow = buy({ rangeLow: 4002, close: 4004.5, closeBefore: 4004 });
    expect(narrow?.stopLoss).toBeCloseTo(4004.5 - 3, 9);
    expect(narrow?.facts.stopAtr).toBeCloseTo(1.5, 9);
  });

  it('has no setup without a range of the market', () => {
    expect(buy({ atr: 0 })).toBeNull();
  });
});
