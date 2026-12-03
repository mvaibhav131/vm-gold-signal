import type { BandReversionParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the band reversion strategy of one strategy version, as the strategy reads them (`BandReversionParams` of core). */
export function bandReversionParamsOf(config: StrategyConfig): BandReversionParams {
  if (config.strategyKey !== 'band_reversion') {
    throw new TypeError(`expected a band_reversion config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: {
      bollinger: params.bollingerPeriod,
      rsi: params.rsiPeriod,
      stoch: params.stochPeriod,
      stochK: params.stochKPeriod,
      stochD: params.stochDPeriod,
      atr: params.atrPeriod,
      adx: params.adxPeriod,
    },
    bandMultiplier: params.bandMultiplier,
    rsiExtreme: params.rsiExtreme,
    stochRoom: params.stochRoom,
    maxAdx: params.maxAdx,
    minBodyAtr: params.minBodyAtr,
    swingCandles: params.swingCandles,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
    slotMin: params.slotMin,
  };
}
