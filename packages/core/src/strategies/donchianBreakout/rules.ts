import type { Side } from '../../domain';
import { stopFrom } from '../paperShared';
import type { DonchianBreakoutFacts, DonchianBreakoutParams } from './types';

/** Everything the rule reads, from the newest closed 5m candle and the channel of the candles before it (real prices, never mirrored). */
export interface DonchianInput {
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly atr: number;
  readonly priorUpper: number;
  readonly priorLower: number;
  readonly adx: number;
  readonly plusDI: number;
  readonly minusDI: number;
  readonly choppiness: number;
}

export interface DonchianHit {
  readonly stopLoss: number;
  readonly facts: DonchianBreakoutFacts;
}

/**
 * Whether the candle breaks the channel on the side of `side` (above the highest high of the candles before it for a BUY) with a
 * strong body that closes in the outer part of its range, in a trending market. The stop is the middle of the channel and a buffer
 * beyond it. A SELL is the exact mirror of a BUY: every comparison is made in the direction of the trade (`dir` is +1 for a BUY, -1
 * for a SELL).
 */
export function breakoutAt(
  side: Side,
  input: DonchianInput,
  params: DonchianBreakoutParams,
): DonchianHit | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close } = input;
  if (!(atr > 0)) return null;
  const edge = dir === 1 ? input.priorUpper : input.priorLower;
  const beyond = dir * (close - edge);
  if (!(beyond >= params.minBreakAtr * atr)) return null;
  const body = dir * (close - input.open);
  if (!(body >= params.minBodyAtr * atr)) return null;
  const range = input.high - input.low;
  if (!(range > 0)) return null;
  const position = dir === 1 ? (close - input.low) / range : (input.high - close) / range;
  if (position < 1 - params.closeZone) return null;
  if (!(input.adx >= params.minAdx) || !(dir * (input.plusDI - input.minusDI) > 0)) return null;
  if (!(input.choppiness <= params.maxChoppiness)) return null;

  const middle = (input.priorUpper + input.priorLower) / 2;
  const { stopLoss, distance } = stopFrom(dir, close, middle, atr, params);
  return {
    stopLoss,
    facts: {
      channelHigh: input.priorUpper,
      channelLow: input.priorLower,
      breakAtr: beyond / atr,
      bodyAtr: body / atr,
      adx: input.adx,
      plusDI: input.plusDI,
      minusDI: input.minusDI,
      choppiness: input.choppiness,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
