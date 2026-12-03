import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { LevelReactionStrategy } from './tracker';
import {
  LEVEL_REACTION_DEFAULTS,
  type LevelReactionParams,
  type LevelReactionSetup,
} from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const DAY = 86_400_000;
/** Trading days start at 22:00 UTC: Monday 5 January 2026 22:00 starts the first one. */
const D0 = Date.UTC(2026, 0, 5, 22, 0, 0);
const D1 = D0 + DAY;
const DAY_KEY_1 = '2026-01-06T22:00:00Z';

/** A market that hovers around `base`: each candle closes 0.6 over or under it, with wicks of 0.3, so no candle has a wick worth a reaction. */
function hover(from: number, count: number, base: number, startClose = base): StructureCandle[] {
  const candles: StructureCandle[] = [];
  let previous = startClose;
  for (let i = 0; i < count; i += 1) {
    const c = base + (i % 2 === 0 ? 0.6 : -0.6);
    candles.push({
      openTime: from + i * FIVE,
      o: previous,
      h: Math.max(previous, c) + 0.3,
      l: Math.min(previous, c) - 0.3,
      c,
    });
    previous = c;
  }
  return candles;
}

/** `count` candles that climb 0.8 each from `from` (the open of the first), ending on a close of `end`. */
function climb(from: number, count: number, end: number): StructureCandle[] {
  const candles: StructureCandle[] = [];
  let previous = end - 0.8 * count;
  for (let i = 0; i < count; i += 1) {
    const c = previous + 0.8;
    candles.push({ openTime: from + i * FIVE, o: previous, h: c + 0.2, l: previous - 0.2, c });
    previous = c;
  }
  return candles;
}

/** The candle that comes up to `level` from below, goes 0.3 through it and closes back down with a long upper wick. */
function rejection(openTime: number, level: number): StructureCandle {
  return { openTime, o: level - 2, h: level + 0.3, l: level - 2.4, c: level - 2.2 };
}

/**
 * The scenarios are made of candles with no noise (a hover has the same high and low every time), where any climb is a trend with an ADX
 * near 100 and the day so far has a high and low at every turn. So the tests of the levels run without the ADX limit and without the
 * high and low of the day; the limit and the age are tested on their own below.
 */
const SCENARIO: LevelReactionParams = {
  ...LEVEL_REACTION_DEFAULTS,
  maxAdx: 100,
  minLevelAgeCandles: 100_000,
};

function run(
  candles: readonly StructureCandle[],
  params: LevelReactionParams = SCENARIO,
): LevelReactionSetup[] {
  const strategy = new LevelReactionStrategy(params);
  const setups: LevelReactionSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

/** A full trading day around 4020 with one spike to 4030 (candle 50), then the next day: a warm-up, a climb to just under 4030 and a rejection at it. */
function previousDayHighScenario(spike = 4030, tail = 12): StructureCandle[] {
  const day0 = hover(D0, 288, 4020);
  day0[50] = { openTime: D0 + 50 * FIVE, o: 4020, h: spike, l: 4019.4, c: 4020.4 };
  const day1 = hover(D1, 60, 4020);
  const up = climb(D1 + 60 * FIVE, tail, 4028.4);
  const last = up.at(-1);
  if (last === undefined) throw new Error('no climb');
  return [...day0, ...day1, ...up, rejection(last.openTime + FIVE, spike)];
}

describe('LevelReactionStrategy', () => {
  it('sells the rejection at the high of the day before, with the stop over its wick', () => {
    const candles = previousDayHighScenario();
    const setups = run(candles);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    const last = candles.at(-1);
    expect(setup).toMatchObject({
      strategyKey: 'level_reaction',
      side: 'SELL',
      setupKey: `level_reaction:SELL:PDH:${DAY_KEY_1}`,
      at: last?.openTime,
      close: last?.c,
    });
    expect(setup?.facts).toMatchObject({ kind: 'PDH', level: 4030 });
    expect(setup?.facts.penetrationAtr).toBeGreaterThan(0);
    expect(setup?.facts.wickRatio).toBeGreaterThan(0.4);
    // the stop is over the wick, between 1.5 and 3 ATR, and the facts say how far it is
    expect(setup?.stopLoss).toBeGreaterThan(last?.c ?? Infinity);
    expect((setup?.stopLoss ?? 0) - (last?.c ?? 0)).toBeCloseTo(setup?.facts.stopUsd ?? 0, 9);
    expect(setup?.facts.stopAtr).toBeGreaterThanOrEqual(1.5);
    expect(setup?.facts.stopAtr).toBeLessThanOrEqual(3);
  });

  it('buys the mirrored market: the rejection at the low of the day before', () => {
    const candles = previousDayHighScenario();
    const buys = run(candles.map(mirrorCandle));
    const sells = run(candles);
    expect(buys).toHaveLength(1);
    expect(buys[0]).toMatchObject({ side: 'BUY', setupKey: `level_reaction:BUY:PDL:${DAY_KEY_1}` });
    expect(buys[0]?.stopLoss).toBeCloseTo(-(sells[0]?.stopLoss ?? 0), 9);
    expect(buys[0]?.facts.stopUsd).toBeCloseTo(sells[0]?.facts.stopUsd ?? 0, 9);
    expect(buys[0]?.facts.penetrationAtr).toBeCloseTo(sells[0]?.facts.penetrationAtr ?? 0, 9);
  });

  it('makes nothing while the price hovers away from every level, and nothing before the indicators are ready', () => {
    expect(run(hover(D0, 288, 4020))).toEqual([]);
    expect(run(hover(D0, 20, 4020))).toEqual([]);
  });

  it('reacts at a round number of the step, and names it', () => {
    const day0 = hover(D0, 288, 4020);
    const day1 = hover(D1, 60, 4020);
    const up = climb(D1 + 60 * FIVE, 12, 4048.4);
    const last = up.at(-1);
    if (last === undefined) throw new Error('no climb');
    const setups = run([...day0, ...day1, ...up, rejection(last.openTime + FIVE, 4050)]);
    expect(setups).toHaveLength(1);
    expect(setups[0]).toMatchObject({
      side: 'SELL',
      setupKey: `level_reaction:SELL:R4050:${DAY_KEY_1}`,
    });
    expect(setups[0]?.facts.kind).toBe('ROUND');
    // a step of 100 has no level at 4050
    expect(
      run([...day0, ...day1, ...up, rejection(last.openTime + FIVE, 4050)], {
        ...SCENARIO,
        roundStep: 100,
      }),
    ).toEqual([]);
  });

  it('does not fade a strong trend, and takes the high and low of the day so far as levels once they are old enough', () => {
    const candles = previousDayHighScenario();
    // the climb is a straight line: ADX is far over 35
    expect(run(candles, { ...SCENARIO, maxAdx: 35 })).toEqual([]);
    // the day so far: the first hour of the day is a hover with a spike up to 4026 after 40 candles, then the rejection of it
    const day0 = hover(D0, 288, 4020);
    const day1 = hover(D1, 60, 4020);
    day1[40] = { openTime: D1 + 40 * FIVE, o: 4020, h: 4026, l: 4019.4, c: 4020.4 };
    const up = climb(D1 + 60 * FIVE, 12, 4024.4);
    const end = up.at(-1);
    if (end === undefined) throw new Error('no climb');
    const day = [...day0, ...day1, ...up, rejection(end.openTime + FIVE, 4026)];
    const withDay = run(day, { ...SCENARIO, minLevelAgeCandles: 6 });
    expect(withDay.map((setup) => setup.facts.kind)).toEqual(['DH']);
    // a level that is only 6 candles old is too new when the age wanted is 40
    expect(run(day, { ...SCENARIO, minLevelAgeCandles: 40 })).toEqual([]);
  });

  it('gives the same key again when the same level is hit again in the same trading day, so that the engine makes one signal', () => {
    const candles = previousDayHighScenario();
    const last = candles.at(-1);
    if (last === undefined) throw new Error('no candle');
    const again = [...hover(last.openTime + FIVE, 30, 4020, last.c)];
    const secondClimb = climb(again.at(-1)?.openTime ?? 0 + FIVE, 12, 4028.4).map((candle, i) => ({
      ...candle,
      openTime: (again.at(-1)?.openTime ?? 0) + (i + 1) * FIVE,
    }));
    const end = secondClimb.at(-1);
    if (end === undefined) throw new Error('no climb');
    const setups = run([
      ...candles,
      ...again,
      ...secondClimb,
      rejection(end.openTime + FIVE, 4030),
    ]);
    expect(setups.map((setup) => setup.setupKey)).toEqual([
      `level_reaction:SELL:PDH:${DAY_KEY_1}`,
      `level_reaction:SELL:PDH:${DAY_KEY_1}`,
    ]);
  });

  it('has no level from a day that was short of candles (a start after a weekend, a restart)', () => {
    const day0 = hover(D0, 288, 4020).slice(0, 80);
    day0[50] = { openTime: D0 + 50 * FIVE, o: 4020, h: 4030, l: 4019.4, c: 4020.4 };
    const day1 = hover(D1, 60, 4020);
    const up = climb(D1 + 60 * FIVE, 12, 4028.4);
    const last = up.at(-1);
    if (last === undefined) throw new Error('no climb');
    expect(run([...day0, ...day1, ...up, rejection(last.openTime + FIVE, 4030)])).toEqual([]);
  });

  it('uses the Asian range from its end (07:00 UTC) on, and the Asian range comes before the day so far when both are the same price', () => {
    // from 22:00 to 00:00 a warm-up, then the Asian session around 4020 with a spike to 4030, then the morning
    const evening = hover(D1, 24, 4020);
    const asianStart = D1 + 2 * 60 * MINUTE;
    const asian = hover(asianStart, 84, 4020);
    asian[30] = { openTime: asianStart + 30 * FIVE, o: 4020, h: 4030, l: 4019.4, c: 4020.4 };
    const morning = hover(asianStart + 84 * FIVE, 24, 4020);
    const up = climb(asianStart + 108 * FIVE, 12, 4028.4);
    const end = up.at(-1);
    if (end === undefined) throw new Error('no climb');
    const candles = [
      ...hover(D0, 288, 4020),
      ...evening,
      ...asian,
      ...morning,
      ...up,
      rejection(end.openTime + FIVE, 4030),
    ];
    const setups = run(candles);
    expect(setups).toHaveLength(1);
    expect(setups[0]?.facts.kind).toBe('AH');
    expect(setups[0]?.setupKey).toBe(`level_reaction:SELL:AH:${DAY_KEY_1}`);
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new LevelReactionStrategy(LEVEL_REACTION_DEFAULTS);
    const candles = hover(D0, 40, 4020);
    for (const candle of candles) strategy.update('15m', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of candles) strategy.update('5m', candle);
    const first = candles[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    for (const bad of [
      { ...LEVEL_REACTION_DEFAULTS, minStopAtr: 5 },
      { ...LEVEL_REACTION_DEFAULTS, roundStep: 0 },
      { ...LEVEL_REACTION_DEFAULTS, closeZone: 0 },
      { ...LEVEL_REACTION_DEFAULTS, minWickRatio: 1.5 },
      { ...LEVEL_REACTION_DEFAULTS, dayStartMin: 1440 },
      { ...LEVEL_REACTION_DEFAULTS, asianToMin: 0 },
      { ...LEVEL_REACTION_DEFAULTS, touchAtr: -1 },
      { ...LEVEL_REACTION_DEFAULTS, periods: { atr: 0, rsi: 14, adx: 14 } },
    ]) {
      expect(() => new LevelReactionStrategy(bad)).toThrow(RangeError);
    }
  });
});
