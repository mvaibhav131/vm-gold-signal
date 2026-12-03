import type { FibPullbackParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the Fibonacci pullback strategy of one strategy version, as the strategy reads them (`FibPullbackParams` of core). */
export function fibPullbackParamsOf(config: StrategyConfig): FibPullbackParams {
  if (config.strategyKey !== 'fib_pullback') {
    throw new TypeError(`expected a fib_pullback config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: { atr: params.atrPeriod, rsi: params.rsiPeriod },
    swingK: params.swingK,
    minLegAtr: params.minLegAtr,
    zoneFrom: params.zoneFrom,
    zoneTo: params.zoneTo,
    maxLegAgeCandles: params.maxLegAgeCandles,
    minCloseLocation: params.minCloseLocation,
    maxRsi: params.maxRsi,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
  };
}
