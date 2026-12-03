import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { SessionBreakoutStrategy } from './tracker';
import {
  SESSION_BREAKOUT_DEFAULTS,
  type SessionBreakoutParams,
  type SessionBreakoutSetup,
} from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const DAY = Date.UTC(2026, 0, 6, 0, 0, 0);
const DATE_KEY = '2026-01-06T00:00:00Z';

/** Candles that open at `from`, each closing at the next value of `closes`, the first one opening at `first`; wicks of 0.3. */
function series(from: number, first: number, closes: readonly number[]): StructureCandle[] {
  let previous = first;
  return closes.map((c, i) => {
    const candle = {
      openTime: from + i * FIVE,
      o: previous,
      h: Math.max(previous, c) + 0.3,
      l: Math.min(previous, c) - 0.3,
      c,
    };
    previous = c;
    return candle;
  });
}

/**
 * A morning of the session that starts at `fromMin`: five hours of a market that rises a little, the opening range of six candles
 * around 4000.5, half an hour inside the range, and then the closes in `after` (the first one is 08:00 for London).
 */
function morning(
  fromMin: number,
  after: readonly number[],
  trend: 'UP' | 'DOWN' = 'UP',
): StructureCandle[] {
  const start = DAY + (fromMin - 300) * MINUTE;
  // both end at 3999, just under the range: a rise from 3990 or a fall from 4008
  const closes = Array.from({ length: 60 }, (_, i) =>
    trend === 'UP' ? 3990 + 0.15 * (i + 1) : 3999 + 0.15 * (59 - i),
  );
  const before = series(start, trend === 'UP' ? 3990 : 4008, closes);
  const lastClose = before.at(-1)?.c ?? 0;
  const range = series(
    DAY + fromMin * MINUTE,
    lastClose,
    [3999.5, 4001, 4000.2, 4001.5, 4000.5, 4001],
  );
  const inside = series(
    DAY + (fromMin + 30) * MINUTE,
    4001,
    [4000.8, 4001.2, 4000.9, 4001.3, 4001.1, 4001],
  );
  const rest = series(DAY + (fromMin + 60) * MINUTE, 4001, after);
  return [...before, ...range, ...inside, ...rest];
}

function run(
  candles: readonly StructureCandle[],
  params: SessionBreakoutParams = SESSION_BREAKOUT_DEFAULTS,
): SessionBreakoutSetup[] {
  const strategy = new SessionBreakoutStrategy(params);
  const setups: SessionBreakoutSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

describe('SessionBreakoutStrategy', () => {
  it('buys the first close over the opening range of London, with the stop at the other side of it', () => {
    const candles = morning(420, [4003, 4003.5, 4004]);
    const setups = run(candles);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup).toMatchObject({
      strategyKey: 'session_breakout',
      side: 'BUY',
      setupKey: `session_breakout:LONDON:BUY:${DATE_KEY}`,
      at: DAY + (420 + 60) * MINUTE,
      close: 4003,
    });
    expect(setup?.facts.session).toBe('LONDON');
    expect(setup?.facts.rangeHigh).toBeCloseTo(4001.8, 9);
    expect(setup?.facts.rangeLow).toBeLessThan(3999);
    expect(setup?.facts.breakAtr).toBeGreaterThan(0.1);
    expect(setup?.stopLoss).toBeLessThan(4003);
    expect(4003 - (setup?.stopLoss ?? 0)).toBeCloseTo(setup?.facts.stopUsd ?? 0, 9);
    expect(setup?.facts.stopAtr).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(setup?.facts.stopAtr).toBeLessThanOrEqual(4 + 1e-9);
  });

  it('sells the mirrored market, and trades the range of New York in the same way', () => {
    const london = morning(420, [4003, 4003.5, 4004]);
    const buys = run(london);
    const sells = run(london.map(mirrorCandle));
    expect(sells).toHaveLength(1);
    expect(sells[0]).toMatchObject({
      side: 'SELL',
      setupKey: `session_breakout:LONDON:SELL:${DATE_KEY}`,
    });
    expect(sells[0]?.stopLoss).toBeCloseTo(-(buys[0]?.stopLoss ?? 0), 6);
    expect(sells[0]?.facts.stopUsd).toBeCloseTo(buys[0]?.facts.stopUsd ?? 0, 6);

    const newYork = run(morning(810, [4003, 4003.5, 4004]));
    expect(newYork).toHaveLength(1);
    expect(newYork[0]?.setupKey).toBe(`session_breakout:NEW_YORK:BUY:${DATE_KEY}`);
    expect(newYork[0]?.facts.session).toBe('NEW_YORK');
  });

  it('makes one setup for the first close beyond, and none for the closes that follow it', () => {
    const setups = run(morning(420, [4003, 4003.5, 4004, 4004.5]));
    expect(setups).toHaveLength(1);
    // beyond the range, back inside it, and out again: a second setup with the same key, which the engine takes for the same signal
    const again = run(morning(420, [4003, 4000.5, 4003.2]));
    expect(again.map((setup) => setup.setupKey)).toEqual([
      `session_breakout:LONDON:BUY:${DATE_KEY}`,
      `session_breakout:LONDON:BUY:${DATE_KEY}`,
    ]);
  });

  it('counts the break only in the three hours after the range', () => {
    // the window is from 07:30 to 10:30: the candles after the 08:00 one run to 10:25 (29 more), and one that opens at 10:30 is out
    const inside = (count: number) => Array.from({ length: count }, () => 4001);
    expect(run(morning(420, [...inside(29), 4003]))).toHaveLength(1);
    expect(run(morning(420, [...inside(30), 4003]))).toEqual([]);
  });

  it('does not take a range that is dead or made by a spike, nor a break against the 5m averages', () => {
    const wide = { ...SESSION_BREAKOUT_DEFAULTS, minRangeAtr: 3, maxRangeAtr: 6 };
    expect(run(morning(420, [4003]), wide)).toEqual([]);
    const narrow = { ...SESSION_BREAKOUT_DEFAULTS, minRangeAtr: 0.1, maxRangeAtr: 0.5 };
    expect(run(morning(420, [4003]), narrow)).toEqual([]);
    // a market that fell before the range: the 20 is under the 50, a close over the high is not taken, unless told not to read it
    const falling = morning(420, [4003], 'DOWN');
    expect(run(falling)).toEqual([]);
    expect(run(falling, { ...SESSION_BREAKOUT_DEFAULTS, requireTrend: false })).toHaveLength(1);
  });

  it('has no range before its candles have all been seen, and does nothing before the indicators are ready', () => {
    const candles = morning(420, [4003]);
    // the first range candle is missing: the range is not whole
    const gap = candles.filter((candle) => candle.openTime !== DAY + 420 * MINUTE);
    expect(run(gap)).toEqual([]);
    expect(run(candles.slice(0, 30))).toEqual([]);
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new SessionBreakoutStrategy(SESSION_BREAKOUT_DEFAULTS);
    const candles = morning(420, [4003]);
    for (const candle of candles.slice(0, 20)) strategy.update('1h', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of candles.slice(0, 20)) strategy.update('5m', candle);
    const first = candles[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = SESSION_BREAKOUT_DEFAULTS.periods;
    for (const bad of [
      { ...SESSION_BREAKOUT_DEFAULTS, minStopAtr: 5 },
      { ...SESSION_BREAKOUT_DEFAULTS, minRangeAtr: 7 },
      { ...SESSION_BREAKOUT_DEFAULTS, rangeMin: 7 },
      { ...SESSION_BREAKOUT_DEFAULTS, windowMin: 0 },
      { ...SESSION_BREAKOUT_DEFAULTS, londonFromMin: 1400 },
      { ...SESSION_BREAKOUT_DEFAULTS, newYorkFromMin: 500 },
      { ...SESSION_BREAKOUT_DEFAULTS, minBreakAtr: -1 },
      { ...SESSION_BREAKOUT_DEFAULTS, periods: { ...periods, emaFast: 60 } },
    ]) {
      expect(() => new SessionBreakoutStrategy(bad)).toThrow(RangeError);
    }
  });
});
