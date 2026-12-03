import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { bestReaction, reactionAt, roundLevels, type Level, type ReactionInput } from './rules';
import { LEVEL_REACTION_DEFAULTS } from './types';

const P = LEVEL_REACTION_DEFAULTS;
const LEVEL: Level = { id: 'PDL', kind: 'PDL', price: 4000 };
/** ATR 2: the touch is 0.3, the deepest wick 3, the least range 1.2, the stop between 3 and 6. */
const INPUT: ReactionInput = { atr: 2, prevClose: 4003, rsi: 40, adx: 20 };

/** A candle that came down to 4000, went 0.2 under it, and closed back at 4002.6 with a long lower wick. */
const CANDLE: StructureCandle = { openTime: 0, o: 4002, h: 4003, l: 3999.8, c: 4002.6 };

const buy = (change: Partial<StructureCandle> = {}, input: Partial<ReactionInput> = {}) =>
  reactionAt('BUY', { ...CANDLE, ...change }, LEVEL, { ...INPUT, ...input }, P);

describe('reactionAt: a rejection at a support', () => {
  it('is a BUY with the stop under the wick, and the numbers of the reaction', () => {
    const reaction = buy();
    // beyond = 4002.6 - (3999.8 - 0.6) = 3.4 USD, between the least (3) and the most (6)
    expect(reaction?.side).toBe('BUY');
    expect(reaction?.stopLoss).toBeCloseTo(3999.2, 9);
    expect(reaction?.facts).toMatchObject({ kind: 'PDL', level: 4000, atr5m: 2, rsi: 40, adx: 20 });
    expect(reaction?.facts.penetrationAtr).toBeCloseTo(0.1, 9);
    expect(reaction?.facts.wickRatio).toBeCloseTo(2.2 / 3.2, 9);
    expect(reaction?.facts.closeAwayAtr).toBeCloseTo(1.3, 9);
    expect(reaction?.facts.stopUsd).toBeCloseTo(3.4, 9);
    expect(reaction?.facts.stopAtr).toBeCloseTo(1.7, 9);
  });

  it('is the exact mirror for a SELL at a resistance: the same candle in the market of negated prices', () => {
    const sell = reactionAt(
      'SELL',
      mirrorCandle(CANDLE),
      { ...LEVEL, price: -4000 },
      { ...INPUT, prevClose: -4003, rsi: 100 - 40 },
      P,
    );
    const reaction = buy();
    expect(sell?.side).toBe('SELL');
    expect(sell?.stopLoss).toBeCloseTo(-(reaction?.stopLoss ?? 0), 9);
    expect(sell?.facts.stopUsd).toBeCloseTo(reaction?.facts.stopUsd ?? 0, 9);
    expect(sell?.facts.penetrationAtr).toBeCloseTo(reaction?.facts.penetrationAtr ?? 0, 9);
    expect(sell?.facts.wickRatio).toBeCloseTo(reaction?.facts.wickRatio ?? 0, 9);
    expect(sell?.facts.closeAwayAtr).toBeCloseTo(reaction?.facts.closeAwayAtr ?? 0, 9);
    // a SELL needs the RSI at or over 45, a BUY at or under 55
    expect(
      reactionAt(
        'SELL',
        mirrorCandle(CANDLE),
        { ...LEVEL, price: -4000 },
        { ...INPUT, prevClose: -4003, rsi: 100 - 56 },
        P,
      ),
    ).toBeNull();
  });

  it('wants the wick to come within 0.15 ATR of the level, and not to go more than 1.5 ATR through it', () => {
    // the low 0.3 over the level is exactly 0.15 ATR: reached; 0.4 over it is not
    expect(buy({ l: 4000.3, o: 4002, c: 4002.6 })).not.toBeNull();
    expect(buy({ l: 4000.4 })).toBeNull();
    // 3 under the level is exactly 1.5 ATR: a reaction; 3.2 under it is a break
    expect(buy({ l: 3997, h: 4003, o: 4002, c: 4002.6 })).not.toBeNull();
    expect(buy({ l: 3996.8 })).toBeNull();
  });

  it('wants the price to have come from above and to close above the level', () => {
    expect(buy({}, { prevClose: 3999 })).toBeNull();
    expect(buy({ c: 3999.9, o: 3999.5 })).toBeNull();
  });

  it('wants a wick of at least 40 percent of the range and a close in the upper 60 percent of it', () => {
    // range 4 (low 3999.75, high 4003.75): the wick must be 1.6, the close at least 2.4 over the low
    const shape = { l: 3999.75, h: 4003.75 };
    expect(buy({ ...shape, o: 4001.5, c: 4003.5 })).not.toBeNull();
    expect(buy({ ...shape, o: 4001.25, c: 4003.5 })).toBeNull();
    // a long wick but a close only 50 percent up the range
    expect(buy({ ...shape, o: 4001.75, c: 4001.75 })).toBeNull();
    expect(buy({ ...shape, o: 4001.75, c: 4002.25 })).not.toBeNull();
  });

  it('wants a candle that is at least 0.6 ATR high', () => {
    expect(buy({ h: 4001, l: 3999.9, o: 4000.2, c: 4000.9 })).toBeNull();
  });

  it('is not made when the RSI is far beyond the middle, or in a strong trend', () => {
    expect(buy({}, { rsi: 55 })).not.toBeNull();
    expect(buy({}, { rsi: 55.1 })).toBeNull();
    expect(buy({}, { adx: 35 })).not.toBeNull();
    expect(buy({}, { adx: 35.1 })).toBeNull();
    expect(buy({}, { atr: 0 })).toBeNull();
  });

  it('keeps the stop between 1.5 and 3 ATR, and does not pull in a stop that the wick needs', () => {
    // the wick is 1.0 under the body and the stop it needs is 1.2 + 0.6 = 1.8 USD, the least is 3
    const near = buy({ o: 4000.9, c: 4001.1, l: 3999.9, h: 4001.3 });
    expect(near?.stopLoss).toBeCloseTo(4001.1 - 3, 9);
    expect(near?.facts.stopAtr).toBeCloseTo(1.5, 9);
    // a wick of 12 USD under the close needs 12.6, and the most is 6
    const far = reactionAt(
      'BUY',
      { openTime: 0, o: 4010, h: 4011, l: 3990, c: 4010.5 },
      LEVEL,
      { ...INPUT, prevClose: 4008 },
      { ...P, maxPenetrationAtr: 10 },
    );
    expect(far?.stopLoss).toBeCloseTo(4010.5 - 6, 9);
    expect(far?.facts.stopAtr).toBeCloseTo(3, 9);
  });
});

describe('roundLevels', () => {
  it('lists the multiples of the step between one ATR under the low and one ATR over the high', () => {
    expect(roundLevels(3953, 4003, 2, 50).map((level) => level.price)).toEqual([4000]);
    expect(roundLevels(3949, 4003, 2, 50).map((level) => level.id)).toEqual(['R3950', 'R4000']);
    expect(roundLevels(3960, 3990, 2, 50)).toEqual([]);
  });

  it('works in the negated market too', () => {
    expect(roundLevels(-4003, -3953, 2, 50).map((level) => level.price)).toEqual([-4000]);
  });
});

describe('bestReaction', () => {
  const reaction = (kind: Level['kind'], wickRatio: number) => {
    const found = reactionAt('BUY', CANDLE, { id: kind, kind, price: 4000 }, INPUT, P);
    if (found === null) throw new Error('no reaction');
    return { ...found, facts: { ...found.facts, wickRatio } };
  };

  it('takes the kind that comes first (the day before, then the Asian range, the day, the round number), and then the longer wick', () => {
    expect(bestReaction([])).toBeNull();
    expect(bestReaction([reaction('ROUND', 0.9), reaction('DL', 0.5)])?.level.kind).toBe('DL');
    expect(
      bestReaction([reaction('DL', 0.5), reaction('PDL', 0.4), reaction('AL', 0.9)])?.level.kind,
    ).toBe('PDL');
    expect(bestReaction([reaction('ROUND', 0.5), reaction('ROUND', 0.7)])?.facts.wickRatio).toBe(
      0.7,
    );
  });
});
