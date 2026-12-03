import type { SessionBreakoutParams } from '@vmgs/core';

import type { StrategyConfig } from './strategy';

/** The numbers of the session breakout strategy of one strategy version, as the strategy reads them (`SessionBreakoutParams` of core). */
export function sessionBreakoutParamsOf(config: StrategyConfig): SessionBreakoutParams {
  if (config.strategyKey !== 'session_breakout') {
    throw new TypeError(`expected a session_breakout config, got ${config.strategyKey}`);
  }
  const { params } = config;
  return {
    periods: { atr: params.atrPeriod, emaFast: params.emaFast, emaMid: params.emaMid },
    londonFromMin: params.londonFromMin,
    newYorkFromMin: params.newYorkFromMin,
    rangeMin: params.rangeMin,
    windowMin: params.windowMin,
    minRangeAtr: params.minRangeAtr,
    maxRangeAtr: params.maxRangeAtr,
    minBreakAtr: params.minBreakAtr,
    requireTrend: params.requireTrend,
    stopBufferAtr: params.stopBufferAtr,
    minStopAtr: params.minStopAtr,
    maxStopAtr: params.maxStopAtr,
  };
}
