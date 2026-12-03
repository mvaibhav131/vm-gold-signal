import type { Regime, StrategyKey } from '../domain';
import { STRATEGY_NAMES } from '../explain/names';
import type { SetupSource } from '../explain/setupFacts';
import type { ConfluenceSkip } from '../strategies/confluence/types';
import { BandReversionStrategy } from '../strategies/bandReversion/tracker';
import { ConfluenceStrategy } from '../strategies/confluence/tracker';
import { DonchianBreakoutStrategy } from '../strategies/donchianBreakout/tracker';
import { FibPullbackStrategy } from '../strategies/fibPullback/tracker';
import { HeikinSarStrategy } from '../strategies/heikinSar/tracker';
import { HourlyTrendStrategy } from '../strategies/hourlyTrend/tracker';
import { IchimokuCloudStrategy } from '../strategies/ichimokuCloud/tracker';
import { LevelReactionStrategy } from '../strategies/levelReaction/tracker';
import { PatternBreakoutStrategy } from '../strategies/patternBreakout/tracker';
import { RsiDivergenceStrategy } from '../strategies/rsiDivergence/tracker';
import { SessionBreakoutStrategy } from '../strategies/sessionBreakout/tracker';
import { SqueezeRetestStrategy } from '../strategies/squeezeRetest/tracker';
import { SweepReversalStrategy } from '../strategies/sweepReversal/tracker';
import { TrendMomentumStrategy } from '../strategies/trendMomentum/tracker';
import { TrendPullbackStrategy } from '../strategies/trendPullback/tracker';
import { TrendlineRetestStrategy } from '../strategies/trendlineRetest/tracker';
import type { StrategySetup } from '../strategies/types';
import type { LiquidityLevel } from '../structure/sweeps';
import type { EngineCandle, EngineTimeframe, SkippedSetup, StrategySpec } from './types';

/** What a strategy found on the newest 5m candle. */
export interface Found {
  readonly setup: StrategySetup;
  readonly source: SetupSource;
  readonly sweptLevelId: string | null;
  readonly structureTarget: number | null;
}

/** A strategy and the way the engine feeds it: every strategy reads the timeframes it needs and ignores the others. */
export interface StrategyRunner {
  readonly key: StrategyKey;
  /** `levels` are the liquidity levels that apply to a 5m candle (only strategy B reads them). */
  push(tf: EngineTimeframe, candle: EngineCandle, levels: readonly LiquidityLevel[]): void;
  find(regime: Regime | null): Found | null;
  /** A setup that the strategy gave up on the newest 5m candle, if it says so (only strategy G does). */
  skipped?(): SkippedSetup | null;
}

const usd = (value: number): string => value.toFixed(1);

/** The words of a confluence skip, in the style of the other wait reasons ("Stop too wide: 5.1 ATR (at most 4.2)"). */
function confluenceSkipLabel(skip: ConfluenceSkip): string {
  const name = `${STRATEGY_NAMES.confluence} ${skip.side}`;
  return skip.reason === 'STOP_OVER_USD_LIMIT'
    ? `${name} skipped: stop too wide, ${usd(skip.stopUsd)} USD (${usd(skip.stopAtr)} ATR), at most ${usd(skip.limit)} USD`
    : `${name} skipped: the swing is too far, ${usd(skip.stopAtr)} ATR (at most ${usd(skip.limit)})`;
}

/** The strategy of a spec, as a runner. */
export function runnerOf(spec: StrategySpec): StrategyRunner {
  switch (spec.strategyKey) {
    case 'trend_pullback': {
      const strategy = new TrendPullbackStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'trend_pullback', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'sweep_reversal': {
      const strategy = new SweepReversalStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle, levels) => {
          if (tf === '15m') strategy.updateQuarter(candle);
          else if (tf === '5m') strategy.updateFive(candle, levels);
        },
        find: (regime) => {
          const setup = strategy.evaluate(regime)?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'sweep_reversal', facts: setup.facts },
                sweptLevelId: setup.facts.levelId,
                structureTarget: null,
              };
        },
      };
    }
    case 'squeeze_retest': {
      const strategy = new SqueezeRetestStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          if (tf === '15m') strategy.updateQuarter(candle);
          else if (tf === '5m') strategy.updateFive(candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'squeeze_retest', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'trendline_retest': {
      const strategy = new TrendlineRetestStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          if (tf === '1h') strategy.updateHour(candle);
          else if (tf === '15m') strategy.updateQuarter(candle);
          else strategy.updateFive(candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'trendline_retest', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'pattern_breakout': {
      const strategy = new PatternBreakoutStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          if (tf === '15m') strategy.updateQuarter(candle);
          else if (tf === '5m') strategy.updateFive(candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'pattern_breakout', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: setup.facts.target,
              };
        },
      };
    }
    case 'hourly_trend': {
      const strategy = new HourlyTrendStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          if (tf !== '15m') strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'hourly_trend', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'confluence': {
      const strategy = new ConfluenceStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'confluence', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
        skipped: () => {
          const skip = strategy.evaluate()?.skipped;
          return skip === undefined
            ? null
            : {
                strategyKey: 'confluence',
                side: skip.side,
                setupKey: skip.setupKey,
                code: 'STOP_OK',
                label: confluenceSkipLabel(skip),
                detail: {
                  reason: skip.reason,
                  stopUsd: skip.stopUsd,
                  stopAtr: skip.stopAtr,
                  limit: skip.limit,
                  votes: skip.votes,
                  atr5m: skip.atr5m,
                },
              };
        },
      };
    }
    case 'level_reaction': {
      const strategy = new LevelReactionStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'level_reaction', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'trend_momentum': {
      const strategy = new TrendMomentumStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'trend_momentum', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'band_reversion': {
      const strategy = new BandReversionStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'band_reversion', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'session_breakout': {
      const strategy = new SessionBreakoutStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'session_breakout', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'donchian_breakout': {
      const strategy = new DonchianBreakoutStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'donchian_breakout', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'ichimoku_cloud': {
      const strategy = new IchimokuCloudStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'ichimoku_cloud', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'heikin_sar': {
      const strategy = new HeikinSarStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'heikin_sar', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'fib_pullback': {
      const strategy = new FibPullbackStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'fib_pullback', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
    case 'rsi_divergence': {
      const strategy = new RsiDivergenceStrategy(spec.params);
      return {
        key: spec.strategyKey,
        push: (tf, candle) => {
          strategy.update(tf, candle);
        },
        find: () => {
          const setup = strategy.evaluate()?.setup ?? null;
          return setup === null
            ? null
            : {
                setup,
                source: { strategyKey: 'rsi_divergence', facts: setup.facts },
                sweptLevelId: null,
                structureTarget: null,
              };
        },
      };
    }
  }
}
