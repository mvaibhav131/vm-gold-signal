import type { LevelReactionParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the level reaction strategy of one strategy version, as the strategy reads them (`LevelReactionParams` of core). */
export function levelReactionParamsOf(config: StrategyConfig): LevelReactionParams {
  if (config.strategyKey !== 'level_reaction') {
    throw new TypeError(`expected a level_reaction config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: { atr: params.atrPeriod, rsi: params.rsiPeriod, adx: params.adxPeriod },
    touchAtr: params.touchAtr,
    maxPenetrationAtr: params.maxPenetrationAtr,
    minWickRatio: params.minWickRatio,
    closeZone: params.closeZone,
    minRangeAtr: params.minRangeAtr,
    rsiRoom: params.rsiRoom,
    maxAdx: params.maxAdx,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
    roundStep: params.roundStep,
    minLevelAgeCandles: params.minLevelAgeCandles,
    dayStartMin: params.dayStartMin,
    asianToMin: params.asianToMin,
  };
}
