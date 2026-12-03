import type { Side } from '../../domain';
import { stopFrom } from '../paperShared';
import type { FibPullbackFacts, FibPullbackParams } from './types';

/** Everything the rule reads: the newest closed 5m candle, the leg that was pulled back and the structure (real prices, never mirrored). */
export interface FibPullbackInput {
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly atr: number;
  readonly rsi: number;
  /** The leg: for a BUY a swing low and the swing high after it; for a SELL a swing high and the swing low after it. */
  readonly legStart: number;
  readonly legEnd: number;
  /** How many candles ago the leg ended. */
  readonly legAgeCandles: number;
  /** The structure of the last swings: `null` until there are two swing highs and two swing lows. */
  readonly structure: 'UP' | 'DOWN' | 'RANGE' | null;
}

export interface FibPullbackHit {
  readonly stopLoss: number;
  readonly facts: FibPullbackFacts;
}

/**
 * Whether the candle ends a pullback of the leg for `side`. The leg is long enough and young enough, the structure is not against the
 * trade, the candle did not go beyond the end of the leg nor break its start, its low (high for a SELL) retraced between `zoneFrom` and
 * `zoneTo` of the leg, it closed up with a body and in the upper part of its range, and the RSI is not stretched against the trade.
 * The stop is beyond the extreme of the candle. A SELL is the exact mirror of a BUY: every comparison is made in the direction of the
 * trade (`dir` is +1 for a BUY, -1 for a SELL).
 */
export function pullbackAt(
  side: Side,
  input: FibPullbackInput,
  params: FibPullbackParams,
): FibPullbackHit | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close, open } = input;
  if (!(atr > 0)) return null;
  const leg = dir * (input.legEnd - input.legStart);
  if (!(leg >= params.minLegAtr * atr)) return null;
  if (!(input.legAgeCandles <= params.maxLegAgeCandles)) return null;
  if (input.structure === null || input.structure === (dir === 1 ? 'DOWN' : 'UP')) return null;

  const toward = dir === 1 ? input.low : input.high;
  const away = dir === 1 ? input.high : input.low;
  if (dir * (away - input.legEnd) > 0) return null;
  if (!(dir * (toward - input.legStart) > 0)) return null;
  const retracement = (dir * (input.legEnd - toward)) / leg;
  if (retracement < params.zoneFrom || retracement > params.zoneTo) return null;

  const range = input.high - input.low;
  if (!(range > 0) || !(dir * (close - open) > 0)) return null;
  const location = dir === 1 ? (close - input.low) / range : (input.high - close) / range;
  if (location < params.minCloseLocation) return null;
  const rsi = dir === 1 ? input.rsi : 100 - input.rsi;
  if (rsi > params.maxRsi) return null;

  const { stopLoss, distance } = stopFrom(dir, close, toward, atr, params);
  const wick = dir === 1 ? Math.min(open, close) - input.low : input.high - Math.max(open, close);
  return {
    stopLoss,
    facts: {
      legStart: input.legStart,
      legEnd: input.legEnd,
      legAtr: leg / atr,
      retracement,
      wickRatio: wick / range,
      rsi: input.rsi,
      structure: input.structure,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
