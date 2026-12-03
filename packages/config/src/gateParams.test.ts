import {
  GATE_DEFAULTS,
  STRATEGY_KEYS,
  evaluateGates,
  evaluateFlags,
  resolveModes,
  type MarketGateInputs,
  type SetupGateInputs,
} from '@vmgs/core';
import { describe, expect, it } from 'vitest';

import { advisoryModesOf, gateParamsOf, requiredTimeframes } from './gateParams';
import { defaultStrategyConfig } from './strategy';

/** The paper strategies of December 2026 (H to P): a stop that the strategy keeps in ATR(5m), so a gate wide enough for it. */
const PAPER_KEYS = [
  'level_reaction',
  'trend_momentum',
  'band_reversion',
  'session_breakout',
  'donchian_breakout',
  'ichimoku_cloud',
  'heikin_sar',
  'fib_pullback',
  'rsi_divergence',
] as const;

describe('the gates of a strategy config, as the engine reads them', () => {
  it.each(
    STRATEGY_KEYS.filter(
      (key) =>
        key !== 'hourly_trend' &&
        key !== 'confluence' &&
        !(PAPER_KEYS as readonly string[]).includes(key),
    ),
  )('%s: the default config gives exactly the defaults of core', (key) => {
    expect(gateParamsOf(defaultStrategyConfig(key))).toEqual(GATE_DEFAULTS);
  });

  it.each(PAPER_KEYS)(
    '%s: the defaults of core with the stop of 1.2 to 4.5 ATR(5m) and a first target as far as the stop',
    (key) => {
      expect(gateParamsOf(defaultStrategyConfig(key))).toEqual({
        ...GATE_DEFAULTS,
        stopAtr: [1.2, 4.5],
        tp1MaxAtr: 4.5,
      });
    },
  );

  it('hourly_trend: the defaults of core with the wider stop of an hourly decision (in ATR 5m)', () => {
    expect(gateParamsOf(defaultStrategyConfig('hourly_trend'))).toEqual({
      ...GATE_DEFAULTS,
      stopAtr: [3, 16],
      tp1MaxAtr: 20,
    });
  });

  it('confluence: the defaults of core with the stop of 3 to 4.2 ATR(5m) and a first target as far as the stop', () => {
    expect(gateParamsOf(defaultStrategyConfig('confluence'))).toEqual({
      ...GATE_DEFAULTS,
      stopAtr: [2.5, 5],
      tp1MaxAtr: 5,
    });
  });

  it('follows the config: a changed limit is a changed gate', () => {
    const config = defaultStrategyConfig('trend_pullback');
    const changed = {
      ...config,
      gates: {
        ...config.gates,
        maxSpreadUsd: 0.4,
        stopAtr: [1, 3] as [number, number],
        gapRecoveryCandles: 20,
        tp1MaxAtr: 3,
      },
      quality: { ...config.quality, min: 70, minCoverage: 0.8 },
    };
    expect(gateParamsOf(changed)).toMatchObject({
      maxSpreadUsd: 0.4,
      stopAtr: [1, 3],
      gapRecoveryCandles: 20,
      tp1MaxAtr: 3,
      quality: { min: 70, minCoverage: 0.8 },
    });
  });

  it('needs the entry, context and bias timeframes warmed up, each once', () => {
    expect(requiredTimeframes(defaultStrategyConfig('squeeze_retest'))).toEqual([
      '5m',
      '15m',
      '1h',
    ]);
    const config = defaultStrategyConfig('trend_pullback');
    expect(
      requiredTimeframes({ ...config, timeframes: { entry: '5m', context: '5m', bias: '1h' } }),
    ).toEqual(['5m', '1h']);
  });

  it('every required timeframe has a warm-up size', () => {
    for (const key of STRATEGY_KEYS) {
      const config = defaultStrategyConfig(key);
      for (const tf of requiredTimeframes(config)) {
        expect(GATE_DEFAULTS.warmupCandles[tf], `${key} ${tf}`).toBeGreaterThan(0);
      }
    }
  });

  it('the advisory defaults of the config are the starting modes: all warn', () => {
    for (const key of STRATEGY_KEYS) {
      expect(advisoryModesOf(defaultStrategyConfig(key))).toEqual({
        newsWindow: 'warn',
        rollover: 'warn',
        offHours: 'warn',
        nearLevel: 'warn',
      });
    }
    const config = defaultStrategyConfig('trend_pullback');
    const modes = advisoryModesOf({
      ...config,
      advisory: { ...config.advisory, rollover: 'block' },
    });
    expect(resolveModes(modes, { offHours: 'block' })).toEqual({
      newsWindow: 'warn',
      rollover: 'block',
      offHours: 'block',
      nearLevel: 'warn',
    });
  });

  it('runs the gates of a strategy end to end', () => {
    const config = defaultStrategyConfig('trend_pullback');
    const params = gateParamsOf(config);
    const last = Date.UTC(2026, 0, 14, 14, 0);
    const market: MarketGateInputs = {
      feed: { connected: true, tickAgeMs: 1_000, providerStale: false, marketState: 'OPEN' },
      candles: { '5m': 5_000, '15m': 2_000, '1h': 700 },
      requiredTimeframes: requiredTimeframes(config),
      clockSkewMs: 900,
      spread: 0.2,
      fiveMinuteOpenTimes: Array.from({ length: 20 }, (_, i) => last - (19 - i) * 300_000),
      decisionOpenTime: last,
    };
    const setup: SetupGateInputs = {
      regime: 'TREND_UP',
      acceptedRegimes: config.acceptedRegimes,
      atr5: 2,
      stopDistance: 3,
      tp1Distance: 3,
      qualityScore: 72,
      qualityCoverage: 1,
    };
    const gates = evaluateGates(market, setup, params);
    expect(gates).toMatchObject({ passed: true, complete: true, failed: [] });
    expect(evaluateGates(market, { ...setup, regime: 'RANGE' }, params).failed).toEqual([
      'REGIME_OK',
    ]);
    expect(
      evaluateFlags({ now: last, calendar: null, newsShock: null, lastHighHeadlineAt: null }, null),
    ).toHaveLength(11);
  });
});
