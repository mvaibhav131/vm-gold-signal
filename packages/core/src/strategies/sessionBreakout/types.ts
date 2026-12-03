import type { StrategySetup } from '../types';

/** The sessions of the day whose opening range this strategy trades. */
export const BREAKOUT_SESSIONS = ['LONDON', 'NEW_YORK'] as const;
export type BreakoutSession = (typeof BREAKOUT_SESSIONS)[number];

/**
 * The numbers of the session breakout strategy (a hypothesis, no edge shown; a change is a new strategy version). The high and low of
 * the first minutes of a session (its opening range) are where the day's first orders meet; the first 5m close beyond them, in the
 * direction of the 5m averages, within a few hours, is a trade with the break. The clock times are UTC and do not follow the summer
 * time of London and New York: in the other half of the year the real open is an hour later than the range.
 */
export interface SessionBreakoutParams {
  readonly periods: { readonly atr: number; readonly emaFast: number; readonly emaMid: number };
  /** The opening range of London starts at this minute of the UTC day (07:00 = 420), the one of New York at the second (13:30 = 810). */
  readonly londonFromMin: number;
  readonly newYorkFromMin: number;
  /** How long the opening range lasts, in minutes (a multiple of 5). */
  readonly rangeMin: number;
  /** How long after the range the break counts, in minutes (a multiple of 5). */
  readonly windowMin: number;
  /** The range must be at least and at most this many ATR(5m) wide: not dead, not made by a news spike. */
  readonly minRangeAtr: number;
  readonly maxRangeAtr: number;
  /** The close must be this many ATR(5m) beyond the range. */
  readonly minBreakAtr: number;
  /** The 5m averages (the fast over the middle for a BUY) must agree; with false they are not read. */
  readonly requireTrend: boolean;
  /** The stop is the other side of the range plus this many ATR(5m), between the least and the most distance. */
  readonly stopBufferAtr: number;
  readonly minStopAtr: number;
  readonly maxStopAtr: number;
}

export const SESSION_BREAKOUT_DEFAULTS: SessionBreakoutParams = {
  periods: { atr: 14, emaFast: 20, emaMid: 50 },
  londonFromMin: 7 * 60,
  newYorkFromMin: 13 * 60 + 30,
  rangeMin: 30,
  windowMin: 180,
  minRangeAtr: 0.8,
  maxRangeAtr: 6,
  minBreakAtr: 0.1,
  requireTrend: true,
  stopBufferAtr: 0.2,
  minStopAtr: 1.5,
  maxStopAtr: 4,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface SessionBreakoutFacts {
  readonly session: BreakoutSession;
  readonly rangeHigh: number;
  readonly rangeLow: number;
  /** The width of the range in ATR(5m). */
  readonly rangeAtr: number;
  /** How far the close is beyond the range, in ATR(5m). */
  readonly breakAtr: number;
  readonly emaFast5m: number;
  readonly emaMid5m: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type SessionBreakoutSetup = StrategySetup<SessionBreakoutFacts>;

export interface SessionBreakoutEvaluation {
  readonly setup: SessionBreakoutSetup | null;
}
