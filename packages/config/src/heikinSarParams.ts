import type { HeikinSarParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the Heikin-Ashi and Parabolic SAR strategy of one strategy version, as the strategy reads them (`HeikinSarParams` of core). */
export function heikinSarParamsOf(config: StrategyConfig): HeikinSarParams {
  if (config.strategyKey !== 'heikin_sar') {
    throw new TypeError(`expected a heikin_sar config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: { atr: params.atrPeriod, adx: params.adxPeriod, ema: params.emaPeriod },
    sarStep: params.sarStep,
    sarMax: params.sarMax,
    flipWithin: params.flipWithin,
    minStreak: params.minStreak,
    maxOpposingWickRatio: params.maxOpposingWickRatio,
    minAdx: params.minAdx,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
    slotMin: params.slotMin,
  };
}
