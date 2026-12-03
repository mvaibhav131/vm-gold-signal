import type { DonchianBreakoutParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the Donchian breakout strategy of one strategy version, as the strategy reads them (`DonchianBreakoutParams` of core). */
export function donchianBreakoutParamsOf(config: StrategyConfig): DonchianBreakoutParams {
  if (config.strategyKey !== 'donchian_breakout') {
    throw new TypeError(`expected a donchian_breakout config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: {
      donchian: params.donchianPeriod,
      atr: params.atrPeriod,
      adx: params.adxPeriod,
      choppiness: params.choppinessPeriod,
    },
    minBreakAtr: params.minBreakAtr,
    minBodyAtr: params.minBodyAtr,
    closeZone: params.closeZone,
    minAdx: params.minAdx,
    maxChoppiness: params.maxChoppiness,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
    slotMin: params.slotMin,
  };
}
