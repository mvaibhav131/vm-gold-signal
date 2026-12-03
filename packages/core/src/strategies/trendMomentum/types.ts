import type { StrategySetup } from '../types';

/**
 * The numbers of the trend momentum strategy (a hypothesis, no edge shown; a change is a new strategy version). It joins five
 * readings that each follow the trend: the Supertrend of the 5m chart, the MACD histogram turning over the zero line, the 5m
 * averages, the ADX with its directional lines, and the trend of the 1h chart. When they all point one way on the close of a 5m
 * candle that moves the same way, it is a trade with the trend, at the moment its momentum turns.
 */
export interface TrendMomentumParams {
  readonly periods: {
    readonly emaFast: number;
    readonly emaMid: number;
    readonly atr: number;
    readonly adx: number;
    readonly supertrend: number;
    readonly macdFast: number;
    readonly macdSlow: number;
    readonly macdSignal: number;
  };
  /** The Supertrend band is this many ATR from the candle midpoint. */
  readonly supertrendMultiplier: number;
  /** The ADX must be at least this: below it there is no trend to follow. */
  readonly minAdx: number;
  /** The trigger candle must close this many ATR(5m) in the direction of the trade, at least. */
  readonly minBodyAtr: number;
  /** The 1h chart must agree (the 20 over the 50 for a BUY); with false it is not read. */
  readonly requireHourTrend: boolean;
  /** The stop is the Supertrend line plus this many ATR(5m), and between the least and the most distance below. */
  readonly stopBufferAtr: number;
  readonly minStopAtr: number;
  readonly maxStopAtr: number;
  /** At most one setup for each side in a slot of this many minutes (a multiple of 5 that divides a day). */
  readonly slotMin: number;
}

export const TREND_MOMENTUM_DEFAULTS: TrendMomentumParams = {
  periods: {
    emaFast: 20,
    emaMid: 50,
    atr: 14,
    adx: 14,
    supertrend: 10,
    macdFast: 12,
    macdSlow: 26,
    macdSignal: 9,
  },
  supertrendMultiplier: 3,
  minAdx: 18,
  minBodyAtr: 0.2,
  requireHourTrend: true,
  stopBufferAtr: 0.2,
  minStopAtr: 1.5,
  maxStopAtr: 3.5,
  slotMin: 60,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface TrendMomentumFacts {
  /** The trend of the 1h chart, or null when it is not read or has no direction. */
  readonly trend1h: 'UP' | 'DOWN' | null;
  readonly supertrend: number;
  readonly macdHistogram: number;
  /** The MACD histogram of the candle before: it was on the other side of zero. */
  readonly macdHistogramBefore: number;
  readonly adx: number;
  readonly plusDI: number;
  readonly minusDI: number;
  readonly emaFast5m: number;
  readonly emaMid5m: number;
  readonly bodyAtr: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type TrendMomentumSetup = StrategySetup<TrendMomentumFacts>;

export interface TrendMomentumEvaluation {
  readonly setup: TrendMomentumSetup | null;
}
