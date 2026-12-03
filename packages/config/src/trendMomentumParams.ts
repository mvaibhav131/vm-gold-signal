import type { TrendMomentumParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the trend momentum strategy of one strategy version, as the strategy reads them (`TrendMomentumParams` of core). */
export function trendMomentumParamsOf(config: StrategyConfig): TrendMomentumParams {
  if (config.strategyKey !== 'trend_momentum') {
    throw new TypeError(`expected a trend_momentum config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: {
      emaFast: params.emaFast,
      emaMid: params.emaMid,
      atr: params.atrPeriod,
      adx: params.adxPeriod,
      supertrend: params.supertrendPeriod,
      macdFast: params.macdFast,
      macdSlow: params.macdSlow,
      macdSignal: params.macdSignal,
    },
    supertrendMultiplier: params.supertrendMultiplier,
    minAdx: params.minAdx,
    minBodyAtr: params.minBodyAtr,
    requireHourTrend: params.requireHourTrend,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
    slotMin: params.slotMin,
  };
}
