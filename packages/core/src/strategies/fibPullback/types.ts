import type { StopBand } from '../paperShared';
import type { StrategySetup } from '../types';

/**
 * The numbers of the Fibonacci pullback strategy (a hypothesis, no edge shown; a change is a new strategy version). In a 5m market whose
 * swings do not go against the trade, the last leg (from a swing low to the swing high after it, for a BUY) is at least a few ATR long;
 * the price pulls back into the zone between two Fibonacci retracements of that leg (without breaking it), and a 5m candle that closes
 * up, in the upper half of its range, shows that the pullback is over.
 */
export interface FibPullbackParams extends StopBand {
  readonly periods: { readonly atr: number; readonly rsi: number };
  /** A swing is a candle that is the highest (or lowest) of this many candles on each side. */
  readonly swingK: number;
  /** The leg must be at least this many ATR(5m) long. */
  readonly minLegAtr: number;
  /** The low of the candle (the high for a SELL) must have retraced at least `zoneFrom` of the leg, and not more than `zoneTo`. */
  readonly zoneFrom: number;
  readonly zoneTo: number;
  /** The end of the leg must be at most this many candles old. */
  readonly maxLegAgeCandles: number;
  /** The close must be in the upper part of the range of the candle: 0.5 means the upper half (the lower half for a SELL). */
  readonly minCloseLocation: number;
  /** The RSI must not be beyond this on the side of the trade: a BUY needs RSI at most this, a SELL at least 100 minus it. */
  readonly maxRsi: number;
}

export const FIB_PULLBACK_DEFAULTS: FibPullbackParams = {
  periods: { atr: 14, rsi: 14 },
  swingK: 3,
  minLegAtr: 3,
  zoneFrom: 0.382,
  zoneTo: 0.705,
  maxLegAgeCandles: 60,
  minCloseLocation: 0.5,
  maxRsi: 60,
  stopBufferAtr: 0.2,
  minStopAtr: 1.5,
  maxStopAtr: 3.5,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface FibPullbackFacts {
  /** The start and the end of the leg that was pulled back: a swing low and the swing high after it for a BUY. */
  readonly legStart: number;
  readonly legEnd: number;
  readonly legAtr: number;
  /** How much of the leg the candle retraced: 0.5 is half. */
  readonly retracement: number;
  /** The share of the range of the candle that is wick on the side of the pullback. */
  readonly wickRatio: number;
  readonly rsi: number;
  readonly structure: 'UP' | 'DOWN' | 'RANGE';
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type FibPullbackSetup = StrategySetup<FibPullbackFacts>;

export interface FibPullbackEvaluation {
  readonly setup: FibPullbackSetup | null;
}
