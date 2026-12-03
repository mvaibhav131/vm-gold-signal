import type { IchimokuCloudParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the Ichimoku cloud strategy of one strategy version, as the strategy reads them (`IchimokuCloudParams` of core). */
export function ichimokuCloudParamsOf(config: StrategyConfig): IchimokuCloudParams {
  if (config.strategyKey !== 'ichimoku_cloud') {
    throw new TypeError(`expected an ichimoku_cloud config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: {
      tenkan: params.tenkanPeriod,
      kijun: params.kijunPeriod,
      spanB: params.spanBPeriod,
      displacement: params.displacement,
      atr: params.atrPeriod,
    },
    maxCloudDistanceAtr: params.maxCloudDistanceAtr,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
    slotMin: params.slotMin,
  };
}
