import type { Side } from '../../domain';
import type { BreakoutSession, SessionBreakoutFacts, SessionBreakoutParams } from './types';

/** Everything the rule reads: the newest closed 5m candle and the opening range of the session (real prices, never mirrored). */
export interface SessionBreakoutInput {
  readonly session: BreakoutSession;
  readonly close: number;
  /** The close of the candle before: the break counts on the first close beyond the range. */
  readonly closeBefore: number;
  readonly atr: number;
  readonly rangeHigh: number;
  readonly rangeLow: number;
  readonly emaFast: number;
  readonly emaMid: number;
}

export interface SessionBreakoutHit {
  readonly stopLoss: number;
  readonly facts: SessionBreakoutFacts;
}

/**
 * Whether the candle is the first close beyond the opening range on the side of `side` (above the high for a BUY), with a range that
 * is neither dead nor made by a spike, and the 5m averages agreeing. A SELL is the exact mirror of a BUY: every comparison is made in
 * the direction of the trade (`dir` is +1 for a BUY and -1 for a SELL).
 */
export function breakoutAt(
  side: Side,
  input: SessionBreakoutInput,
  params: SessionBreakoutParams,
): SessionBreakoutHit | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close } = input;
  if (!(atr > 0)) return null;
  const width = input.rangeHigh - input.rangeLow;
  if (!(width >= params.minRangeAtr * atr) || !(width <= params.maxRangeAtr * atr)) return null;
  const edge = dir === 1 ? input.rangeHigh : input.rangeLow;
  const trigger = params.minBreakAtr * atr;
  // the first close beyond: this one is over the edge by the margin, the one before was not
  if (!(dir * (close - edge) >= trigger) || !(dir * (input.closeBefore - edge) < trigger))
    return null;
  if (params.requireTrend && !(dir * (input.emaFast - input.emaMid) > 0)) return null;

  const far = dir === 1 ? input.rangeLow : input.rangeHigh;
  const beyond = dir * (close - far) + params.stopBufferAtr * atr;
  const distance = Math.min(Math.max(beyond, params.minStopAtr * atr), params.maxStopAtr * atr);
  return {
    stopLoss: close - dir * distance,
    facts: {
      session: input.session,
      rangeHigh: input.rangeHigh,
      rangeLow: input.rangeLow,
      rangeAtr: width / atr,
      breakAtr: (dir * (close - edge)) / atr,
      emaFast5m: input.emaFast,
      emaMid5m: input.emaMid,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
