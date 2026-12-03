import type { RsiDivergenceParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the RSI divergence strategy of one strategy version, as the strategy reads them (`RsiDivergenceParams` of core). */
export function rsiDivergenceParamsOf(config: StrategyConfig): RsiDivergenceParams {
  if (config.strategyKey !== 'rsi_divergence') {
    throw new TypeError(`expected an rsi_divergence config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: { atr: params.atrPeriod, rsi: params.rsiPeriod },
    swingK: params.swingK,
    minPivotGapCandles: params.minPivotGapCandles,
    maxPivotGapCandles: params.maxPivotGapCandles,
    minPriceDiffAtr: params.minPriceDiffAtr,
    minRsiDiff: params.minRsiDiff,
    rsiExtreme: params.rsiExtreme,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
  };
}
