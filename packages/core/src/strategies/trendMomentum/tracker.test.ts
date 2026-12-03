import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { TrendMomentumStrategy } from './tracker';
import {
  TREND_MOMENTUM_DEFAULTS,
  type TrendMomentumParams,
  type TrendMomentumSetup,
} from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const HOUR = 12 * FIVE;
const START = Date.UTC(2026, 0, 6, 0, 0, 0);

/** A market that rises 0.35 a candle with a wave of 6 USD every 60 candles: pullbacks, and the momentum turning up after each. */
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

function aggregate(group: readonly StructureCandle[]): StructureCandle {
  const first = group[0];
  const last = group[group.length - 1];
  if (first === undefined || last === undefined) throw new Error('empty group');
  return {
    openTime: first.openTime,
    o: first.o,
    h: Math.max(...group.map((c) => c.h)),
    l: Math.min(...group.map((c) => c.l)),
    c: last.c,
  };
}

/** Feeds the candles the way the engine does: the 1h candle that closes with a 5m candle comes first. Returns the setups, by candle. */
function run(
  five: readonly StructureCandle[],
  params: TrendMomentumParams = TREND_MOMENTUM_DEFAULTS,
  options: { readonly hours?: boolean } = {},
): TrendMomentumSetup[] {
  const strategy = new TrendMomentumStrategy(params);
  const setups: TrendMomentumSetup[] = [];
  five.forEach((candle, k) => {
    const close = candle.openTime + FIVE;
    if (options.hours !== false && close % HOUR === 0 && k >= 11) {
      strategy.update('1h', aggregate(five.slice(k - 11, k + 1)));
    }
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  });
  return setups;
}

describe('TrendMomentumStrategy', () => {
  const rise = wavyRise(1500);

  it('buys the pullbacks of a market that rises, once for each slot of an hour, with the stop under the Supertrend line', () => {
    const setups = run(rise);
    expect(setups.length).toBeGreaterThan(3);
    for (const setup of setups) {
      expect(setup.side).toBe('BUY');
      expect(setup.strategyKey).toBe('trend_momentum');
      expect(setup.stopLoss).toBeLessThan(setup.close);
      expect(setup.close - setup.stopLoss).toBeCloseTo(setup.facts.stopUsd, 9);
      expect(setup.facts.stopAtr).toBeGreaterThanOrEqual(1.5 - 1e-9);
      expect(setup.facts.stopAtr).toBeLessThanOrEqual(3.5 + 1e-9);
      expect(setup.facts.trend1h).toBe('UP');
      expect(setup.facts.macdHistogram).toBeGreaterThan(0);
      expect(setup.facts.macdHistogramBefore).toBeLessThanOrEqual(0);
      expect(setup.facts.adx).toBeGreaterThanOrEqual(18);
    }
    // the key names the slot of an hour in which the candle closed
    const keys = setups.map((setup) => setup.setupKey);
    for (const [index, setup] of setups.entries()) {
      const closeTime = setup.at + FIVE;
      const slot = new Date(Math.floor(closeTime / HOUR) * HOUR)
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z');
      expect(keys[index]).toBe(`trend_momentum:BUY:${slot}`);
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
      expect(sell.facts.trend1h).toBe('DOWN');
    }
  });

  it('has no setup before every indicator and the 1h chart have what they need, and none without a 1h chart that it is told to read', () => {
    expect(run(rise.slice(0, 60))).toEqual([]);
    expect(run(rise, TREND_MOMENTUM_DEFAULTS, { hours: false })).toEqual([]);
    // told not to read it, it still decides on the 5m readings
    const free = run(
      rise,
      { ...TREND_MOMENTUM_DEFAULTS, requireHourTrend: false },
      { hours: false },
    );
    expect(free.length).toBeGreaterThan(3);
    expect(free.every((setup) => setup.facts.trend1h === null)).toBe(true);
  });

  it('does not decide on a 1h chart that is more than an hour old (the weekend leaves an old candle)', () => {
    const strategy = new TrendMomentumStrategy(TREND_MOMENTUM_DEFAULTS);
    const candles = rise.slice(0, 1200);
    candles.forEach((candle, k) => {
      const close = candle.openTime + FIVE;
      // the 1h candles stop after the first 600 candles
      if (k < 600 && close % HOUR === 0 && k >= 11)
        strategy.update('1h', aggregate(candles.slice(k - 11, k + 1)));
      strategy.update('5m', candle);
    });
    expect(strategy.evaluate()?.setup).toBeNull();
  });

  it('reads the 5m and the 1h candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new TrendMomentumStrategy(TREND_MOMENTUM_DEFAULTS);
    for (const candle of rise.slice(0, 20)) strategy.update('15m', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of rise.slice(0, 20)) strategy.update('5m', candle);
    const first = rise[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = TREND_MOMENTUM_DEFAULTS.periods;
    for (const bad of [
      { ...TREND_MOMENTUM_DEFAULTS, minStopAtr: 4 },
      { ...TREND_MOMENTUM_DEFAULTS, slotMin: 7 },
      { ...TREND_MOMENTUM_DEFAULTS, slotMin: 25 },
      { ...TREND_MOMENTUM_DEFAULTS, supertrendMultiplier: 0 },
      { ...TREND_MOMENTUM_DEFAULTS, minAdx: -1 },
      { ...TREND_MOMENTUM_DEFAULTS, periods: { ...periods, emaFast: 50 } },
      { ...TREND_MOMENTUM_DEFAULTS, periods: { ...periods, macdFast: 26 } },
      { ...TREND_MOMENTUM_DEFAULTS, periods: { ...periods, atr: 0 } },
    ]) {
      expect(() => new TrendMomentumStrategy(bad)).toThrow(RangeError);
    }
  });
});
