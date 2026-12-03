import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { DonchianBreakoutStrategy } from './tracker';
import {
  DONCHIAN_BREAKOUT_DEFAULTS,
  type DonchianBreakoutParams,
  type DonchianBreakoutSetup,
} from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const START = Date.UTC(2026, 0, 6, 10, 0, 0);

/** A market that hovers around `base`: each candle closes 0.6 over or under it, with wicks of 0.3. */
function hover(from: number, count: number, base: number): StructureCandle[] {
  const candles: StructureCandle[] = [];
  let previous = base;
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

/** A hover of 60 candles and then a strong candle that closes 3 USD over the top of it. */
function breakoutScenario(): StructureCandle[] {
  const base = hover(START, 60, 4000);
  const last = base[base.length - 1];
  if (last === undefined) throw new Error('no candle');
  return [...base, { openTime: last.openTime + FIVE, o: 4000.4, h: 4004.2, l: 4000.2, c: 4004 }];
}

/** The hover has a directional movement of its own that no real market has; the checks of the ADX and of the choppiness are tested on their own. */
const SCENARIO: DonchianBreakoutParams = {
  ...DONCHIAN_BREAKOUT_DEFAULTS,
  minAdx: 0,
  maxChoppiness: 100,
};

function run(
  candles: readonly StructureCandle[],
  params: DonchianBreakoutParams = SCENARIO,
): DonchianBreakoutSetup[] {
  const strategy = new DonchianBreakoutStrategy(params);
  const setups: DonchianBreakoutSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

describe('DonchianBreakoutStrategy', () => {
  const candles = breakoutScenario();
  const last = candles[candles.length - 1];

  it('buys the strong candle that closes over the channel of the last 20 candles, with the key of its slot of 30 minutes', () => {
    const setups = run(candles);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup).toMatchObject({
      strategyKey: 'donchian_breakout',
      side: 'BUY',
      at: last?.openTime,
      close: 4004,
      // 15:00 to 15:05: the slot of 15:00
      setupKey: 'donchian_breakout:BUY:2026-01-06T15:00:00Z',
    });
    expect(setup?.facts.breakAtr).toBeGreaterThan(0.1);
    expect(setup?.facts.bodyAtr).toBeGreaterThan(0.5);
    expect(setup?.stopLoss).toBeLessThan(4004);
    expect(4004 - (setup?.stopLoss ?? 0)).toBeCloseTo(setup?.facts.stopUsd ?? 0, 9);
    expect(setup?.facts.stopAtr).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(setup?.facts.stopAtr).toBeLessThanOrEqual(3.5 + 1e-9);
    expect(setup?.facts.channelHigh).toBeCloseTo(4000.9, 9);
  });

  it('sells the mirrored market at the same candle, with the same distances', () => {
    const buys = run(candles);
    const sells = run(candles.map(mirrorCandle));
    expect(sells).toHaveLength(1);
    expect(sells[0]).toMatchObject({
      side: 'SELL',
      at: buys[0]?.at,
      setupKey: 'donchian_breakout:SELL:2026-01-06T15:00:00Z',
    });
    expect(sells[0]?.stopLoss).toBeCloseTo(-(buys[0]?.stopLoss ?? 0), 6);
    expect(sells[0]?.facts.stopUsd).toBeCloseTo(buys[0]?.facts.stopUsd ?? 0, 6);
    expect(sells[0]?.facts.breakAtr).toBeCloseTo(buys[0]?.facts.breakAtr ?? 0, 6);
  });

  it('makes nothing while the price stays inside its channel, and nothing before the indicators are ready', () => {
    expect(run(hover(START, 120, 4000))).toEqual([]);
    expect(run(candles.slice(0, 10))).toEqual([]);
  });

  it('does not take a break in a market that is going sideways: the choppiness limit', () => {
    // the break candle comes after a hover that is all noise: the index is high
    const strict = { ...SCENARIO, maxChoppiness: 10 };
    expect(run(candles, strict)).toEqual([]);
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new DonchianBreakoutStrategy(DONCHIAN_BREAKOUT_DEFAULTS);
    for (const candle of candles.slice(0, 30)) strategy.update('15m', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of candles.slice(0, 30)) strategy.update('5m', candle);
    const first = candles[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = DONCHIAN_BREAKOUT_DEFAULTS.periods;
    for (const bad of [
      { ...DONCHIAN_BREAKOUT_DEFAULTS, minStopAtr: 4 },
      { ...DONCHIAN_BREAKOUT_DEFAULTS, slotMin: 7 },
      { ...DONCHIAN_BREAKOUT_DEFAULTS, closeZone: 0 },
      { ...DONCHIAN_BREAKOUT_DEFAULTS, minAdx: -1 },
      { ...DONCHIAN_BREAKOUT_DEFAULTS, periods: { ...periods, donchian: 0 } },
      { ...DONCHIAN_BREAKOUT_DEFAULTS, periods: { ...periods, choppiness: 1 } },
    ]) {
      expect(() => new DonchianBreakoutStrategy(bad)).toThrow(RangeError);
    }
  });
});
