import type { StopBand } from '../paperShared';
import type { StrategySetup } from '../types';

/**
 * The numbers of the RSI divergence strategy (a hypothesis, no edge shown; a change is a new strategy version). Two swing lows of the 5m
 * chart where the second is lower than the first while the RSI at the second is higher (the selling has less force: a bullish divergence),
 * seen on the candle that confirms the second swing, which closes up. A SELL is the same with two swing highs and the RSI lower at the
 * second one.
 */
export interface RsiDivergenceParams extends StopBand {
  readonly periods: { readonly atr: number; readonly rsi: number };
  /** A swing is a candle that is the lowest (or highest) of this many candles on each side. */
  readonly swingK: number;
  /** The two swings must be at least and at most this many candles apart. */
  readonly minPivotGapCandles: number;
  readonly maxPivotGapCandles: number;
  /** The second swing must be this many ATR(5m) beyond the first. */
  readonly minPriceDiffAtr: number;
  /** The RSI at the second swing must be at least this many points better than at the first. */
  readonly minRsiDiff: number;
  /** The RSI at the first swing must have been stretched: at most this for a BUY, at least 100 minus it for a SELL. */
  readonly rsiExtreme: number;
}

export const RSI_DIVERGENCE_DEFAULTS: RsiDivergenceParams = {
  periods: { atr: 14, rsi: 14 },
  swingK: 2,
  minPivotGapCandles: 6,
  maxPivotGapCandles: 60,
  minPriceDiffAtr: 0.15,
  minRsiDiff: 3,
  rsiExtreme: 40,
  stopBufferAtr: 0.2,
  minStopAtr: 1.5,
  maxStopAtr: 3.5,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface RsiDivergenceFacts {
  /** The two swings: the price and the RSI at each (the first is the older one). */
  readonly price1: number;
  readonly price2: number;
  readonly rsi1: number;
  readonly rsi2: number;
  readonly gapCandles: number;
  /** How far the second swing is beyond the first, in ATR(5m). */
  readonly priceDiffAtr: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type RsiDivergenceSetup = StrategySetup<RsiDivergenceFacts>;

export interface RsiDivergenceEvaluation {
  readonly setup: RsiDivergenceSetup | null;
}
