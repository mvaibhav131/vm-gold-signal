import { describe, expect, it } from 'vitest';

import { mirrorCandle } from '../mirror';
import type { StructureCandle } from '../../structure/types';
import { BandReversionStrategy } from './tracker';
import {
  BAND_REVERSION_DEFAULTS,
  type BandReversionParams,
  type BandReversionSetup,
} from './types';

const MINUTE = 60_000;
const FIVE = 5 * MINUTE;
const START = Date.UTC(2026, 0, 6, 10, 0, 0);

/** A market around 4000 with a noise of about 1 USD that is the same every run (a fixed generator), no trend. */
function noisy(count: number): StructureCandle[] {
  let seed = 12345;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const candles: StructureCandle[] = [];
  let previous = 4000;
  for (let i = 0; i < count; i += 1) {
    const c = 4000 + (random() - 0.5) * 2.4;
    candles.push({
      openTime: START + i * FIVE,
      o: previous,
      h: Math.max(previous, c) + random() * 0.5,
      l: Math.min(previous, c) - random() * 0.5,
      c,
    });
    previous = c;
  }
  return candles;
}

/** The noise, then a fall of three candles of 2.5 USD that closes far under the lower band, then a candle that goes back up. */
function dropAndBounce(): StructureCandle[] {
  const base = noisy(80);
  const last = base[base.length - 1];
  if (last === undefined) throw new Error('no candle');
  const candles: StructureCandle[] = [...base];
  let previous = last.c;
  const closes = [previous - 2.5, previous - 5, previous - 7.5, previous - 4.8];
  closes.forEach((c, i) => {
    candles.push({
      openTime: last.openTime + (i + 1) * FIVE,
      o: previous,
      h: Math.max(previous, c) + 0.2,
      l: Math.min(previous, c) - 0.3,
      c,
    });
    previous = c;
  });
  return candles;
}

function run(
  candles: readonly StructureCandle[],
  params: BandReversionParams = BAND_REVERSION_DEFAULTS,
): BandReversionSetup[] {
  const strategy = new BandReversionStrategy(params);
  const setups: BandReversionSetup[] = [];
  for (const candle of candles) {
    strategy.update('5m', candle);
    const setup = strategy.evaluate()?.setup;
    if (setup !== undefined && setup !== null) setups.push(setup);
  }
  return setups;
}

describe('BandReversionStrategy', () => {
  const candles = dropAndBounce();
  const last = candles[candles.length - 1];

  it('buys the candle that closes back inside the band after a stretched fall, with the stop under the lows', () => {
    const setups = run(candles);
    expect(setups).toHaveLength(1);
    const [setup] = setups;
    expect(setup).toMatchObject({
      strategyKey: 'band_reversion',
      side: 'BUY',
      at: last?.openTime,
      close: last?.c,
      setupKey: `band_reversion:BUY:${slotOf(last?.openTime ?? 0)}`,
    });
    expect(setup?.stopLoss).toBeLessThan(setup?.close ?? 0);
    expect((setup?.close ?? 0) - (setup?.stopLoss ?? 0)).toBeCloseTo(setup?.facts.stopUsd ?? 0, 9);
    expect(setup?.facts.stopAtr).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(setup?.facts.stopAtr).toBeLessThanOrEqual(3.5 + 1e-9);
    expect(setup?.facts.outsideAtr).toBeGreaterThan(0);
    expect(setup?.facts.rsiExtreme).toBeLessThanOrEqual(35);
    // the close is under the middle that it is pulled back to
    expect(setup?.facts.middle).toBeGreaterThan(setup?.close ?? Infinity);
  });

  it('sells the mirrored market at the same candle, with the same distances', () => {
    const buys = run(candles);
    const sells = run(candles.map(mirrorCandle));
    expect(sells).toHaveLength(1);
    expect(sells[0]).toMatchObject({ side: 'SELL', at: buys[0]?.at });
    expect(sells[0]?.stopLoss).toBeCloseTo(-(buys[0]?.stopLoss ?? 0), 6);
    expect(sells[0]?.facts.stopUsd).toBeCloseTo(buys[0]?.facts.stopUsd ?? 0, 6);
    expect(sells[0]?.facts.band).toBeCloseTo(-(buys[0]?.facts.band ?? 0), 6);
  });

  it('makes nothing in a market with no stretch, and nothing before the indicators are ready', () => {
    expect(run(noisy(300))).toEqual([]);
    expect(run(candles.slice(0, 30))).toEqual([]);
  });

  it('does not bet against a strong trend: the same fall with an ADX limit under the 21 that it reaches', () => {
    expect(run(candles, { ...BAND_REVERSION_DEFAULTS, maxAdx: 20 })).toEqual([]);
    expect(run(candles, { ...BAND_REVERSION_DEFAULTS, maxAdx: 22 })).toHaveLength(1);
  });

  it('reads the 5m candles only, and refuses candles out of order and parameters that make no sense', () => {
    const strategy = new BandReversionStrategy(BAND_REVERSION_DEFAULTS);
    for (const candle of candles.slice(0, 20)) strategy.update('15m', candle);
    expect(strategy.evaluate()).toBeNull();
    for (const candle of candles.slice(0, 30)) strategy.update('5m', candle);
    const first = candles[0];
    if (first === undefined) throw new Error('no candle');
    expect(() => {
      strategy.update('5m', first);
    }).toThrow();
    const periods = BAND_REVERSION_DEFAULTS.periods;
    for (const bad of [
      { ...BAND_REVERSION_DEFAULTS, minStopAtr: 4 },
      { ...BAND_REVERSION_DEFAULTS, slotMin: 7 },
      { ...BAND_REVERSION_DEFAULTS, bandMultiplier: 0 },
      { ...BAND_REVERSION_DEFAULTS, rsiExtreme: 50 },
      { ...BAND_REVERSION_DEFAULTS, swingCandles: 0 },
      { ...BAND_REVERSION_DEFAULTS, maxAdx: -1 },
      { ...BAND_REVERSION_DEFAULTS, periods: { ...periods, bollinger: 0 } },
    ]) {
      expect(() => new BandReversionStrategy(bad)).toThrow(RangeError);
    }
  });
});

/** `2026-01-06T10:30:00Z`: the slot of 30 minutes in which the candle that opens at `openTime` closed. */
function slotOf(openTime: number): string {
  const slot = 30 * MINUTE;
  return new Date(Math.floor((openTime + FIVE) / slot) * slot)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
}
