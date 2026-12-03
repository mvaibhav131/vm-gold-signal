import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { IchimokuCloudStrategy } from './tracker';
import {
  ICHIMOKU_CLOUD_DEFAULTS,
  type IchimokuCloudParams,
  type IchimokuCloudSetup,
} from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const START = Date.UTC(2026, 0, 6, 0, 0, 0);

/** A market that rises 0.35 a candle with a wave of 6 USD every 60 candles: the cloud rises under it, and the lines cross at every wave. */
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
  params: IchimokuCloudParams = ICHIMOKU_CLOUD_DEFAULTS,
): IchimokuCloudSetup[] {
  const strategy = new IchimokuCloudStrategy(params);
  const setups: IchimokuCloudSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

describe('IchimokuCloudStrategy', () => {
  const rise = wavyRise(1500);

  it('buys the crosses of a market that rises over its cloud, once for each slot of 30 minutes, with the stop under the cloud or the Kijun', () => {
    const setups = run(rise);
    expect(setups.length).toBeGreaterThan(3);
    for (const setup of setups) {
      expect(setup.side).toBe('BUY');
      expect(setup.strategyKey).toBe('ichimoku_cloud');
      expect(setup.stopLoss).toBeLessThan(setup.close);
      expect(setup.close - setup.stopLoss).toBeCloseTo(setup.facts.stopUsd, 9);
      expect(setup.facts.stopAtr).toBeGreaterThanOrEqual(1.5 - 1e-9);
      expect(setup.facts.stopAtr).toBeLessThanOrEqual(3.5 + 1e-9);
      expect(setup.facts.tenkan).toBeGreaterThan(setup.facts.kijun);
      expect(setup.close).toBeGreaterThan(setup.facts.cloudTop);
      expect(setup.facts.distanceAtr).toBeLessThanOrEqual(4 + 1e-9);
      expect(setup.facts.chikouAtr).toBeGreaterThan(0);
      const slot = new Date(Math.floor((setup.at + FIVE) / (30 * MINUTE)) * 30 * MINUTE)
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z');
      expect(setup.setupKey).toBe(`ichimoku_cloud:BUY:${slot}`);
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
      expect(sell.facts.trigger).toBe(buy?.facts.trigger);
    }
  });

  it('has no setup before the cloud exists (78 candles of the 5m chart)', () => {
    expect(run(rise.slice(0, 78))).toEqual([]);
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new IchimokuCloudStrategy(ICHIMOKU_CLOUD_DEFAULTS);
    for (const candle of rise.slice(0, 100)) strategy.update('1h', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of rise.slice(0, 100)) strategy.update('5m', candle);
    const first = rise[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = ICHIMOKU_CLOUD_DEFAULTS.periods;
    for (const bad of [
      { ...ICHIMOKU_CLOUD_DEFAULTS, minStopAtr: 4 },
      { ...ICHIMOKU_CLOUD_DEFAULTS, slotMin: 7 },
      { ...ICHIMOKU_CLOUD_DEFAULTS, maxCloudDistanceAtr: -1 },
      { ...ICHIMOKU_CLOUD_DEFAULTS, periods: { ...periods, tenkan: 26 } },
      { ...ICHIMOKU_CLOUD_DEFAULTS, periods: { ...periods, spanB: 0 } },
    ]) {
      expect(() => new IchimokuCloudStrategy(bad)).toThrow(RangeError);
    }
  });
});
