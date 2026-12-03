import type { Side } from '../../domain';
import { stopFrom } from '../paperShared';
import type { HeikinSarFacts, HeikinSarParams } from './types';

/** Everything the rule reads, from the newest closed 5m candle (real prices, never mirrored). */
export interface HeikinSarInput {
  readonly close: number;
  readonly atr: number;
  /** The SAR, its direction, and how many candles ago it flipped to that direction (0 on the candle of the flip). */
  readonly sar: {
    readonly value: number;
    readonly direction: 'UP' | 'DOWN';
    readonly sinceFlip: number;
  };
  /** The Heikin-Ashi candle, and the candles in a row of its colour (negative for bearish ones). */
  readonly ha: {
    readonly o: number;
    readonly h: number;
    readonly l: number;
    readonly c: number;
    readonly streak: number;
  };
  readonly ema: number;
  readonly adx: number;
}

export interface HeikinSarHit {
  readonly stopLoss: number;
  readonly facts: HeikinSarFacts;
}

/**
 * Whether the candle is the end of a pullback for `side`: the Parabolic SAR has flipped to the side of the trade on this candle or
 * within `flipWithin` candles before it, the Heikin-Ashi candle has its colour for `minStreak` candles and a small wick against the
 * trade, the close is on the side of the average that the trade is on, and the ADX is not flat. The stop is beyond the SAR. A SELL is
 * the exact mirror of a BUY: every comparison is made in the direction of the trade (`dir` is +1 for a BUY, -1 for a SELL).
 */
export function flipAt(
  side: Side,
  input: HeikinSarInput,
  params: HeikinSarParams,
): HeikinSarHit | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close, ha } = input;
  if (!(atr > 0)) return null;
  if (input.sar.direction !== (dir === 1 ? 'UP' : 'DOWN')) return null;
  if (!(input.sar.sinceFlip <= params.flipWithin)) return null;
  if (!(dir * ha.streak >= params.minStreak)) return null;
  const range = ha.h - ha.l;
  if (!(range > 0)) return null;
  const against = dir === 1 ? Math.min(ha.o, ha.c) - ha.l : ha.h - Math.max(ha.o, ha.c);
  if (against > params.maxOpposingWickRatio * range) return null;
  if (!(dir * (close - input.ema) > 0)) return null;
  if (!(input.adx >= params.minAdx)) return null;

  const { stopLoss, distance } = stopFrom(dir, close, input.sar.value, atr, params);
  return {
    stopLoss,
    facts: {
      sar: input.sar.value,
      flippedCandlesAgo: input.sar.sinceFlip,
      haStreak: dir * ha.streak,
      haOpposingWick: against / range,
      ema: input.ema,
      adx: input.adx,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
