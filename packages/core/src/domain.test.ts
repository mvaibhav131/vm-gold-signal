import { describe, expect, it } from 'vitest';

import * as domain from './domain';

describe('domain vocabularies', () => {
  it('has no duplicate values in any tuple', () => {
    for (const [name, value] of Object.entries(domain)) {
      if (!Array.isArray(value)) continue;
      expect(new Set(value).size, name).toBe(value.length);
    }
  });

  it('has one strategy per doc strategy (A to E), the two that were added later (F retired, G) and the nine paper strategies H to P', () => {
    expect(domain.STRATEGY_KEYS).toHaveLength(16);
  });

  it('retires the strategies that showed no edge: their keys stay (old signals read), but they are not active', () => {
    expect(domain.RETIRED_STRATEGY_KEYS).toEqual([
      'hourly_trend',
      'level_reaction',
      'donchian_breakout',
      'heikin_sar',
      'fib_pullback',
      'rsi_divergence',
    ]);
    expect(domain.ACTIVE_STRATEGY_KEYS).toEqual([
      'trend_pullback',
      'sweep_reversal',
      'squeeze_retest',
      'trendline_retest',
      'pattern_breakout',
      'confluence',
      'trend_momentum',
      'band_reversion',
      'session_breakout',
      'ichimoku_cloud',
    ]);
    expect(domain.isRetiredStrategy('hourly_trend')).toBe(true);
    expect(domain.isRetiredStrategy('heikin_sar')).toBe(true);
    expect(domain.isRetiredStrategy('trend_pullback')).toBe(false);
    expect(domain.isRetiredStrategy('confluence')).toBe(false);
    for (const key of domain.RETIRED_STRATEGY_KEYS) expect(domain.STRATEGY_KEYS).toContain(key);
  });

  it('starts the alerts on for every active strategy but the two in shadow mode (D and E)', () => {
    expect(domain.SHADOW_STRATEGY_KEYS).toEqual(['trendline_retest', 'pattern_breakout']);
    expect(domain.STRATEGY_KEYS.filter((key) => !domain.alertsOnByDefault(key))).toEqual([
      'trendline_retest',
      'pattern_breakout',
      'hourly_trend',
      'level_reaction',
      'donchian_breakout',
      'heikin_sar',
      'fib_pullback',
      'rsi_divergence',
    ]);
  });

  it('has the nine blocking gates of the signal engine', () => {
    expect(domain.GATE_CODES).toHaveLength(9);
  });

  it('has the seven quality groups whose weights are defined in the config', () => {
    expect(domain.QUALITY_GROUPS).toHaveLength(7);
  });

  it('gives every cause code a category, and the market-event and execution ones are the external and cost causes', () => {
    expect(Object.keys(domain.CAUSE_CATEGORY_OF).sort()).toEqual([...domain.CAUSE_CODES].sort());
    for (const code of domain.CAUSE_CODES) {
      expect(domain.CAUSE_CATEGORIES).toContain(domain.causeCategory(code));
    }
    expect(domain.causeCategory('NEWS_SHOCK')).toBe('MARKET_EVENT');
    expect(domain.causeCategory('REGIME_SHIFT')).toBe('MARKET_EVENT');
    expect(domain.causeCategory('LIQUIDITY_DROP')).toBe('MARKET_EVENT');
    expect(domain.causeCategory('SPREAD_COST')).toBe('EXECUTION');
    expect(domain.causeCategory('NO_FOLLOW_THROUGH')).toBe('SETUP_FAILURE');
  });
});
