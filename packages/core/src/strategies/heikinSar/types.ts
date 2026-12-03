import type { StopBand } from '../paperShared';
import type { StrategySetup } from '../types';

/**
 * The numbers of the Heikin-Ashi and Parabolic SAR strategy (a hypothesis, no edge shown; a change is a new strategy version). The
 * Parabolic SAR has flipped to the side of the trade on this 5m candle or just before it, the Heikin-Ashi candle confirms (its colour
 * for a few candles, and a small wick against the trade), and the close is on the side of the 5m average of 50 that the trade is on:
 * the end of a pullback in the direction of the trend. The new SAR, which is the extreme of the move that has just ended, is where
 * the stop belongs.
 */
export interface HeikinSarParams extends StopBand {
  readonly periods: { readonly atr: number; readonly adx: number; readonly ema: number };
  /** The acceleration of the Parabolic SAR: its first step and its limit. */
  readonly sarStep: number;
  readonly sarMax: number;
  /** The SAR must have flipped to the side of the trade on this candle or on one of the `flipWithin` candles before it. */
  readonly flipWithin: number;
  /** The Heikin-Ashi candle must have had the colour of the trade for at least this many candles in a row. */
  readonly minStreak: number;
  /** The wick of the Heikin-Ashi candle on the side against the trade must be at most this share of its range (a flat bottom is 0 for a BUY). */
  readonly maxOpposingWickRatio: number;
  /** The ADX must be at least this: the flip of a market that goes nowhere is noise. */
  readonly minAdx: number;
  /** At most one setup for each side in a slot of this many minutes (a multiple of 5 that divides a day). */
  readonly slotMin: number;
}

export const HEIKIN_SAR_DEFAULTS: HeikinSarParams = {
  periods: { atr: 14, adx: 14, ema: 50 },
  sarStep: 0.02,
  sarMax: 0.2,
  flipWithin: 3,
  minStreak: 2,
  maxOpposingWickRatio: 0.35,
  minAdx: 15,
  stopBufferAtr: 0.2,
  minStopAtr: 1.5,
  maxStopAtr: 3.5,
  slotMin: 30,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface HeikinSarFacts {
  /** The Parabolic SAR now, and how many candles ago it flipped to the side of the trade (0 on this candle). */
  readonly sar: number;
  readonly flippedCandlesAgo: number;
  /** The Heikin-Ashi candles in a row of the colour of the trade, this one included. */
  readonly haStreak: number;
  /** The share of the Heikin-Ashi range that is wick against the trade. */
  readonly haOpposingWick: number;
  readonly ema: number;
  readonly adx: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type HeikinSarSetup = StrategySetup<HeikinSarFacts>;

export interface HeikinSarEvaluation {
  readonly setup: HeikinSarSetup | null;
}
