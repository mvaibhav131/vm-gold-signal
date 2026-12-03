import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { keyTime } from '../types';
import { FibPullbackStrategy } from './tracker';
import { FIB_PULLBACK_DEFAULTS, type FibPullbackParams, type FibPullbackSetup } from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const START = Date.UTC(2026, 0, 6, 10, 0, 0);

/**
 * The candles that go from `start` through each `[target, candles]` in a straight line, each with wicks of 0.2. The candle that turns
 * the market has a wick 0.3 longer, so that its extreme is strictly beyond the candles on both sides (a swing needs that).
 */
function legs(
  from: number,
  start: number,
  steps: readonly (readonly [number, number])[],
): StructureCandle[] {
  const candles: StructureCandle[] = [];
  let previous = start;
  for (const [target, count] of steps) {
    const origin = previous;
    for (let k = 1; k <= count; k += 1) {
      const c = origin + ((target - origin) * k) / count;
      const turn = k === count;
      candles.push({
        openTime: from + candles.length * FIVE,
        o: previous,
        h: Math.max(previous, c) + 0.2 + (turn && target > origin ? 0.3 : 0),
        l: Math.min(previous, c) - 0.2 - (turn && target < origin ? 0.3 : 0),
        c,
      });
      previous = c;
    }
  }
  return candles;
}

/**
 * A rising market in zigzag (low 4002, high 4012, higher low 4005, higher high 4018), then a pullback down to 4010.8 and a candle that
 * closes up. The last leg is 4004.5 to 4018.5 (14 with the wicks) and the candle comes back to 61 percent of it.
 */
function pullbackScenario(): StructureCandle[] {
  const warm = legs(START, 4010, [[4010, 30]]);
  const last = warm[warm.length - 1];
  if (last === undefined) throw new Error('no candle');
  const zigzag = legs(last.openTime + FIVE, last.c, [
    [4002, 7],
    [4012, 8],
    [4005, 6],
    [4018, 10],
    [4010.8, 7],
  ]);
  const tail = zigzag[zigzag.length - 1];
  if (tail === undefined) throw new Error('no candle');
  const reversal: StructureCandle = {
    openTime: tail.openTime + FIVE,
    o: 4010.6,
    h: 4011.8,
    l: 4010,
    c: 4011.6,
  };
  return [...warm, ...zigzag, reversal];
}

function run(
  candles: readonly StructureCandle[],
  params: FibPullbackParams = FIB_PULLBACK_DEFAULTS,
): FibPullbackSetup[] {
  const strategy = new FibPullbackStrategy(params);
  const setups: FibPullbackSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

describe('FibPullbackStrategy', () => {
  const candles = pullbackScenario();
  const last = candles[candles.length - 1];
  const peak = candles.reduce((best, candle) => (candle.h > best.h ? candle : best));

  it('buys the candle that pulls back into the zone of the last leg and closes up, with the key of the end of the leg', () => {
    const setups = run(candles);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup).toMatchObject({
      strategyKey: 'fib_pullback',
      side: 'BUY',
      at: last?.openTime,
      close: 4011.6,
      setupKey: `fib_pullback:BUY:${keyTime(peak.openTime)}`,
    });
    expect(setup?.facts.structure).toBe('UP');
    expect(setup?.facts.legEnd).toBeCloseTo(peak.h, 9);
    expect(setup?.facts.legStart).toBeCloseTo(4004.5, 9);
    expect(setup?.facts.legAtr).toBeGreaterThanOrEqual(3);
    expect(setup?.facts.retracement).toBeGreaterThan(0.382);
    expect(setup?.facts.retracement).toBeLessThan(0.705);
    expect(setup?.stopLoss).toBeLessThan(4011.6);
    expect(4011.6 - (setup?.stopLoss ?? 0)).toBeCloseTo(setup?.facts.stopUsd ?? 0, 9);
    expect(setup?.facts.stopAtr).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(setup?.facts.stopAtr).toBeLessThanOrEqual(3.5 + 1e-9);
  });

  it('sells the mirrored market at the same candle, with the same distances', () => {
    const buys = run(candles);
    const sells = run(candles.map(mirrorCandle));
    expect(sells).toHaveLength(1);
    expect(sells[0]).toMatchObject({
      side: 'SELL',
      at: buys[0]?.at,
      setupKey: `fib_pullback:SELL:${keyTime(peak.openTime)}`,
    });
    expect(sells[0]?.stopLoss).toBeCloseTo(-(buys[0]?.stopLoss ?? 0), 6);
    expect(sells[0]?.facts.stopUsd).toBeCloseTo(buys[0]?.facts.stopUsd ?? 0, 6);
    expect(sells[0]?.facts.retracement).toBeCloseTo(buys[0]?.facts.retracement ?? 0, 6);
    expect(sells[0]?.facts.structure).toBe('DOWN');
  });

  it('makes nothing while the market goes up with no pullback, and nothing before the indicators are ready', () => {
    const straight = legs(START, 4000, [[4100, 100]]);
    expect(run(straight)).toEqual([]);
    expect(run(candles.slice(0, 20))).toEqual([]);
  });

  it('does not take a pullback of a leg that is too short, or too old', () => {
    expect(run(candles, { ...FIB_PULLBACK_DEFAULTS, minLegAtr: 20 })).toEqual([]);
    expect(run(candles, { ...FIB_PULLBACK_DEFAULTS, maxLegAgeCandles: 2 })).toEqual([]);
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new FibPullbackStrategy(FIB_PULLBACK_DEFAULTS);
    for (const candle of candles.slice(0, 40)) strategy.update('1h', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of candles.slice(0, 40)) strategy.update('5m', candle);
    const first = candles[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = FIB_PULLBACK_DEFAULTS.periods;
    for (const bad of [
      { ...FIB_PULLBACK_DEFAULTS, minStopAtr: 4 },
      { ...FIB_PULLBACK_DEFAULTS, zoneFrom: 0.7, zoneTo: 0.5 },
      { ...FIB_PULLBACK_DEFAULTS, zoneTo: 1 },
      { ...FIB_PULLBACK_DEFAULTS, minCloseLocation: 2 },
      { ...FIB_PULLBACK_DEFAULTS, swingK: 0 },
      { ...FIB_PULLBACK_DEFAULTS, minLegAtr: -1 },
      { ...FIB_PULLBACK_DEFAULTS, periods: { ...periods, rsi: 0 } },
    ]) {
      expect(() => new FibPullbackStrategy(bad)).toThrow(RangeError);
    }
  });
});
