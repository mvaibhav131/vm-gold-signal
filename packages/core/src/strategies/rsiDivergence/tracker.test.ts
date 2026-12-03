import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { keyTime } from '../types';
import { RsiDivergenceStrategy } from './tracker';
import {
  RSI_DIVERGENCE_DEFAULTS,
  type RsiDivergenceParams,
  type RsiDivergenceSetup,
} from './types';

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
 * A hover, a steep fall to 3995 (the RSI is very low), a bounce, and a slow fall to `second` (the RSI is less low) and a bounce again.
 * With a second low under the first, that is a bullish divergence.
 */
function scenario(second: number): StructureCandle[] {
  const warm = legs(START, 4010, [[4010, 30]]);
  const last = warm[warm.length - 1];
  if (last === undefined) throw new Error('no candle');
  const rest = legs(last.openTime + FIVE, last.c, [
    [3995, 6],
    [4003, 8],
    [second, 14],
    [3999, 5],
  ]);
  return [...warm, ...rest];
}

function run(
  candles: readonly StructureCandle[],
  params: RsiDivergenceParams = RSI_DIVERGENCE_DEFAULTS,
): RsiDivergenceSetup[] {
  const strategy = new RsiDivergenceStrategy(params);
  const setups: RsiDivergenceSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

describe('RsiDivergenceStrategy', () => {
  const candles = scenario(3994.4);
  const lowest = candles.reduce((best, candle) => (candle.l < best.l ? candle : best));
  const confirming = candles[candles.indexOf(lowest) + 2];

  it('buys the candle that confirms a lower low with a higher RSI, with the key of the second low', () => {
    const setups = run(candles);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup).toMatchObject({
      strategyKey: 'rsi_divergence',
      side: 'BUY',
      at: confirming?.openTime,
      close: confirming?.c,
      setupKey: `rsi_divergence:BUY:${keyTime(lowest.openTime)}`,
    });
    expect(setup?.facts.price2).toBeCloseTo(lowest.l, 9);
    expect(setup?.facts.price1).toBeCloseTo(3994.5, 9);
    expect(setup?.facts.price2).toBeLessThan(setup?.facts.price1 ?? 0);
    expect(setup?.facts.rsi2).toBeGreaterThan((setup?.facts.rsi1 ?? 100) + 3);
    expect(setup?.facts.rsi1).toBeLessThanOrEqual(40);
    expect(setup?.facts.gapCandles).toBe(22);
    expect(setup?.stopLoss).toBeLessThan(setup?.close ?? 0);
    expect((setup?.close ?? 0) - (setup?.stopLoss ?? 0)).toBeCloseTo(setup?.facts.stopUsd ?? 0, 9);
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
      setupKey: `rsi_divergence:SELL:${keyTime(lowest.openTime)}`,
    });
    expect(sells[0]?.stopLoss).toBeCloseTo(-(buys[0]?.stopLoss ?? 0), 6);
    expect(sells[0]?.facts.stopUsd).toBeCloseTo(buys[0]?.facts.stopUsd ?? 0, 6);
    expect(sells[0]?.facts.priceDiffAtr).toBeCloseTo(buys[0]?.facts.priceDiffAtr ?? 0, 6);
  });

  it('makes nothing when the second low is higher than the first (no divergence), or the swings are too far apart', () => {
    expect(run(scenario(3997))).toEqual([]);
    expect(run(candles, { ...RSI_DIVERGENCE_DEFAULTS, maxPivotGapCandles: 20 })).toEqual([]);
  });

  it('makes nothing before the indicators are ready, and has no setup on the candles that confirm no swing', () => {
    expect(run(candles.slice(0, 20))).toEqual([]);
    const strategy = new RsiDivergenceStrategy(RSI_DIVERGENCE_DEFAULTS);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of candles.slice(0, 40)) strategy.update('5m', candle);
    expect(strategy.evaluate()).toEqual({ setup: null });
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new RsiDivergenceStrategy(RSI_DIVERGENCE_DEFAULTS);
    for (const candle of candles.slice(0, 40)) strategy.update('15m', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of candles.slice(0, 40)) strategy.update('5m', candle);
    const first = candles[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = RSI_DIVERGENCE_DEFAULTS.periods;
    for (const bad of [
      { ...RSI_DIVERGENCE_DEFAULTS, minStopAtr: 4 },
      { ...RSI_DIVERGENCE_DEFAULTS, minPivotGapCandles: 70 },
      { ...RSI_DIVERGENCE_DEFAULTS, rsiExtreme: 50 },
      { ...RSI_DIVERGENCE_DEFAULTS, swingK: 0 },
      { ...RSI_DIVERGENCE_DEFAULTS, minRsiDiff: -1 },
      { ...RSI_DIVERGENCE_DEFAULTS, periods: { ...periods, atr: 0 } },
    ]) {
      expect(() => new RsiDivergenceStrategy(bad)).toThrow(RangeError);
    }
  });
});
