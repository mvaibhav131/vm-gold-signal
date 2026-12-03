import type { StrategySetup } from '../types';

/** The kinds of level that strategy H reacts to, in the order of their priority when several are touched by one candle. */
export const LEVEL_KINDS = ['PDH', 'PDL', 'AH', 'AL', 'DH', 'DL', 'ROUND'] as const;
export type LevelKind = (typeof LEVEL_KINDS)[number];

/**
 * The numbers of the level reaction strategy (a hypothesis, no edge shown; a change is a new strategy version). A candle that reaches
 * a level of the day (the high or low of the day before, of the Asian session, of the day so far, or a round number) and closes back
 * on the side it came from, with a wick that shows the rejection, is a setup against the level.
 */
export interface LevelReactionParams {
  readonly periods: { readonly atr: number; readonly rsi: number; readonly adx: number };
  /** The wick must come within this many ATR(5m) of the level (it may go through it). */
  readonly touchAtr: number;
  /** A wick that goes deeper than this through the level is a break, not a reaction. */
  readonly maxPenetrationAtr: number;
  /** The wick on the side of the level must be at least this share of the range of the candle. */
  readonly minWickRatio: number;
  /** The close must be in the far part of the range, away from the level: 0.4 means the 40 percent of the range that is furthest from it. */
  readonly closeZone: number;
  /** The candle must be at least this many ATR(5m) high. */
  readonly minRangeAtr: number;
  /** The RSI must not be beyond 50 plus this against the trade (a BUY needs RSI at most 50 + this, a SELL at least 50 - this). */
  readonly rsiRoom: number;
  /** No setup in a trend as strong as this ADX: a level is not a wall in a trend. */
  readonly maxAdx: number;
  /** The stop is this many ATR(5m) beyond the extreme of the rejection candle, and between the least and the most distance below. */
  readonly stopBufferAtr: number;
  readonly minStopAtr: number;
  readonly maxStopAtr: number;
  /** The round numbers are the multiples of this many dollars. */
  readonly roundStep: number;
  /** A high or low of the day so far must be at least this many candles old to be a level. */
  readonly minLevelAgeCandles: number;
  /** The trading day starts at this minute of the UTC day (the daily break of the market, 22:00 UTC = 1320). */
  readonly dayStartMin: number;
  /** The Asian range is the high and low of the UTC day from 00:00 to this minute (07:00 = 420), and it is a level from then on. */
  readonly asianToMin: number;
}

export const LEVEL_REACTION_DEFAULTS: LevelReactionParams = {
  periods: { atr: 14, rsi: 14, adx: 14 },
  touchAtr: 0.15,
  maxPenetrationAtr: 1.5,
  minWickRatio: 0.4,
  closeZone: 0.4,
  minRangeAtr: 0.6,
  rsiRoom: 5,
  maxAdx: 35,
  stopBufferAtr: 0.3,
  minStopAtr: 1.5,
  maxStopAtr: 3,
  roundStep: 50,
  minLevelAgeCandles: 6,
  dayStartMin: 22 * 60,
  asianToMin: 7 * 60,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface LevelReactionFacts {
  readonly kind: LevelKind;
  readonly level: number;
  /** How far the wick went through the level, in ATR(5m): negative when it stopped short of it. */
  readonly penetrationAtr: number;
  /** The share of the range of the candle that is wick on the side of the level. */
  readonly wickRatio: number;
  /** How far the close is from the level, in ATR(5m). */
  readonly closeAwayAtr: number;
  readonly rsi: number;
  readonly adx: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type LevelReactionSetup = StrategySetup<LevelReactionFacts>;

export interface LevelReactionEvaluation {
  readonly setup: LevelReactionSetup | null;
}
