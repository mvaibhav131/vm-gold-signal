import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { HeikinSarStrategy } from './tracker';
import { HEIKIN_SAR_DEFAULTS, type HeikinSarParams, type HeikinSarSetup } from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const START = Date.UTC(2026, 0, 6, 0, 0, 0);

/** A market that rises 0.35 a candle with a wave of 6 USD every 60 candles: the SAR flips up at the bottom of each wave. */
function wavyRise(count: number): StructureCandle[] {
  const candles: StructureCandle[] = [];
  let previous = 3000;
  for (let i = 0; i < count; i += 1) {
    const c = 3000 + 0.35 * i + 6 * Math.sin((2 * Math.PI * i) / 60);
    candles.push({
      openTime: START + i * FIVE,
      o: previous,
      h: Math.max(previous, c) + 0.4,
      l: Math.min(previous, c) - 0.4,
      c,
    });
    previous = c;
  }
  return candles;
}

function run(
  candles: readonly StructureCandle[],
  params: HeikinSarParams = HEIKIN_SAR_DEFAULTS,
): HeikinSarSetup[] {
  const strategy = new HeikinSarStrategy(params);
  const setups: HeikinSarSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

describe('HeikinSarStrategy', () => {
  const rise = wavyRise(1500);

  it('buys the flips up of a market that rises over its EMA, once for each slot of 30 minutes, with the stop under the new SAR', () => {
    const setups = run(rise);
    expect(setups.length).toBeGreaterThan(3);
    for (const setup of setups) {
      expect(setup.side).toBe('BUY');
      expect(setup.strategyKey).toBe('heikin_sar');
      expect(setup.stopLoss).toBeLessThan(setup.close);
      expect(setup.close - setup.stopLoss).toBeCloseTo(setup.facts.stopUsd, 9);
      expect(setup.facts.stopAtr).toBeGreaterThanOrEqual(1.5 - 1e-9);
      expect(setup.facts.stopAtr).toBeLessThanOrEqual(3.5 + 1e-9);
      expect(setup.facts.haStreak).toBeGreaterThanOrEqual(2);
      expect(setup.facts.flippedCandlesAgo).toBeLessThanOrEqual(3);
      expect(setup.facts.haOpposingWick).toBeLessThanOrEqual(0.35 + 1e-9);
      expect(setup.close).toBeGreaterThan(setup.facts.ema);
      expect(setup.facts.adx).toBeGreaterThanOrEqual(15);
      const slot = new Date(Math.floor((setup.at + FIVE) / (30 * MINUTE)) * 30 * MINUTE)
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z');
      expect(setup.setupKey).toBe(`heikin_sar:BUY:${slot}`);
    }
  });

  it('sells the mirrored market at the same candles, with the same distances', () => {
    const buys = run(rise);
    const sells = run(rise.map(mirrorCandle));
    expect(sells.map((setup) => setup.at)).toEqual(buys.map((setup) => setup.at));
    for (const [index, sell] of sells.entries()) {
      const buy = buys[index];
      expect(sell.side).toBe('SELL');
      expect(sell.stopLoss).toBeCloseTo(-(buy?.stopLoss ?? 0), 6);
      expect(sell.facts.stopUsd).toBeCloseTo(buy?.facts.stopUsd ?? 0, 6);
      expect(sell.facts.haStreak).toBe(buy?.facts.haStreak);
    }
  });

  it('makes nothing in a market that goes straight up (no flip), and nothing before the indicators are ready', () => {
    const straight: StructureCandle[] = Array.from({ length: 200 }, (_, i) => ({
      openTime: START + i * FIVE,
      o: 3000 + i,
      h: 3001.2 + i,
      l: 2999.8 + i,
      c: 3001 + i,
    }));
    expect(run(straight)).toEqual([]);
    expect(run(rise.slice(0, 20))).toEqual([]);
  });

  it('does not take a flip of a market whose ADX is under the limit', () => {
    expect(run(rise, { ...HEIKIN_SAR_DEFAULTS, minAdx: 100 })).toEqual([]);
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new HeikinSarStrategy(HEIKIN_SAR_DEFAULTS);
    for (const candle of rise.slice(0, 100)) strategy.update('15m', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of rise.slice(0, 100)) strategy.update('5m', candle);
    const first = rise[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = HEIKIN_SAR_DEFAULTS.periods;
    for (const bad of [
      { ...HEIKIN_SAR_DEFAULTS, minStopAtr: 4 },
      { ...HEIKIN_SAR_DEFAULTS, slotMin: 7 },
      { ...HEIKIN_SAR_DEFAULTS, sarStep: 0 },
      { ...HEIKIN_SAR_DEFAULTS, sarStep: 0.3 },
      { ...HEIKIN_SAR_DEFAULTS, minStreak: 0 },
      { ...HEIKIN_SAR_DEFAULTS, flipWithin: -1 },
      { ...HEIKIN_SAR_DEFAULTS, maxOpposingWickRatio: 2 },
      { ...HEIKIN_SAR_DEFAULTS, minAdx: -1 },
      { ...HEIKIN_SAR_DEFAULTS, periods: { ...periods, ema: 0 } },
    ]) {
      expect(() => new HeikinSarStrategy(bad)).toThrow(RangeError);
    }
  });
});
