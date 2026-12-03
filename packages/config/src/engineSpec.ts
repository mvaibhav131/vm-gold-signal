import type { StrategySpec, StrategyStatus } from '@vmgs/core';

import { advisoryModesOf, gateParamsOf, requiredTimeframes } from './gateParams';
import { bandReversionParamsOf } from './bandReversionParams';
import { confluenceParamsOf } from './confluenceParams';
import { donchianBreakoutParamsOf } from './donchianBreakoutParams';
import { fibPullbackParamsOf } from './fibPullbackParams';
import { heikinSarParamsOf } from './heikinSarParams';
import { hourlyTrendParamsOf } from './hourlyTrendParams';
import { ichimokuCloudParamsOf } from './ichimokuCloudParams';
import { levelReactionParamsOf } from './levelReactionParams';
import { patternBreakoutParamsOf } from './patternBreakoutParams';
import { qualityWeightsOf, riskParamsOf } from './riskParams';
import { rsiDivergenceParamsOf } from './rsiDivergenceParams';
import { sessionBreakoutParamsOf } from './sessionBreakoutParams';
import { squeezeRetestParamsOf } from './squeezeRetestParams';
import type { StrategyConfig } from './strategy';
import { sweepReversalParamsOf } from './sweepReversalParams';
import { trendMomentumParamsOf } from './trendMomentumParams';
import { trendPullbackParamsOf } from './trendPullbackParams';
import { trendlineRetestParamsOf } from './trendlineRetestParams';

/**
 * Everything the decision engine reads of a strategy version, in the shapes the code uses: the gates, the
 * risk and exit model, the quality weights, the news window, the advisory modes and the rules of the strategy.
 * The status is not part of the config (it changes as the forward test goes on): it comes from the stored version.
 */
export function strategySpecOf(config: StrategyConfig, status: StrategyStatus): StrategySpec {
  const common = {
    version: config.version,
    status,
    acceptedRegimes: config.acceptedRegimes,
    gates: gateParamsOf(config),
    requiredTimeframes: requiredTimeframes(config),
    modes: advisoryModesOf(config),
    risk: riskParamsOf(config),
    weights: qualityWeightsOf(config),
    newsWindow: config.gates.newsWindow,
  };
  switch (config.strategyKey) {
    case 'trend_pullback':
      return { ...common, strategyKey: config.strategyKey, params: trendPullbackParamsOf(config) };
    case 'sweep_reversal':
      return { ...common, strategyKey: config.strategyKey, params: sweepReversalParamsOf(config) };
    case 'squeeze_retest':
      return { ...common, strategyKey: config.strategyKey, params: squeezeRetestParamsOf(config) };
    case 'trendline_retest':
      return {
        ...common,
        strategyKey: config.strategyKey,
        params: trendlineRetestParamsOf(config),
      };
    case 'pattern_breakout':
      return {
        ...common,
        strategyKey: config.strategyKey,
        params: patternBreakoutParamsOf(config),
      };
    case 'hourly_trend':
      return { ...common, strategyKey: config.strategyKey, params: hourlyTrendParamsOf(config) };
    case 'confluence':
      return { ...common, strategyKey: config.strategyKey, params: confluenceParamsOf(config) };
    case 'level_reaction':
      return { ...common, strategyKey: config.strategyKey, params: levelReactionParamsOf(config) };
    case 'trend_momentum':
      return { ...common, strategyKey: config.strategyKey, params: trendMomentumParamsOf(config) };
    case 'band_reversion':
      return { ...common, strategyKey: config.strategyKey, params: bandReversionParamsOf(config) };
    case 'session_breakout':
      return {
        ...common,
        strategyKey: config.strategyKey,
        params: sessionBreakoutParamsOf(config),
      };
    case 'donchian_breakout':
      return {
        ...common,
        strategyKey: config.strategyKey,
        params: donchianBreakoutParamsOf(config),
      };
    case 'ichimoku_cloud':
      return { ...common, strategyKey: config.strategyKey, params: ichimokuCloudParamsOf(config) };
    case 'heikin_sar':
      return { ...common, strategyKey: config.strategyKey, params: heikinSarParamsOf(config) };
    case 'fib_pullback':
      return { ...common, strategyKey: config.strategyKey, params: fibPullbackParamsOf(config) };
    case 'rsi_divergence':
      return { ...common, strategyKey: config.strategyKey, params: rsiDivergenceParamsOf(config) };
  }
}
