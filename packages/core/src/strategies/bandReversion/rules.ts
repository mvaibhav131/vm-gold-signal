import type { Side } from '../../domain';
import type { BandReversionFacts, BandReversionParams } from './types';

/** Everything the rule reads, from the two newest closed 5m candles (real prices, never mirrored). */
export interface ReversionInput {
  readonly open: number;
  readonly close: number;
  readonly atr: number;
  /** The bands now, and as they were when the candle before closed. */
  readonly bands: { readonly lower: number; readonly middle: number; readonly upper: number };
  readonly bandsBefore: { readonly lower: number; readonly upper: number };
  readonly closeBefore: number;
  readonly rsi: number;
  readonly rsiBefore: number;
  readonly stochK: number;
  readonly stochD: number;
  readonly adx: number;
  /** The lowest low and the highest high of the last `swingCandles` candles, the trigger included. */
  readonly lowestLow: number;
  readonly highestHigh: number;
}

export interface Reversion {
  readonly stopLoss: number;
  readonly facts: BandReversionFacts;
}

/**
 * Whether the two newest candles are a reversion for `side`: the candle before closed outside the band on the side of the stretch
 * (under the lower band for a BUY), the RSI was stretched on it or on the trigger, the trigger closed back inside the band in the
 * direction of the trade with a body, the Stochastic RSI turns that way and has room, and the ADX says there is no strong trend.
 * A SELL is the exact mirror of a BUY: every comparison is made in the direction of the trade (`dir` is +1 for a BUY, -1 for a SELL).
 */
export function reversionAt(
  side: Side,
  input: ReversionInput,
  params: BandReversionParams,
): Reversion | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close } = input;
  if (!(atr > 0)) return null;
  const edge = dir === 1 ? input.bands.lower : input.bands.upper;
  const edgeBefore = dir === 1 ? input.bandsBefore.lower : input.bandsBefore.upper;
  // the candle before closed outside the band, and this one closes back inside it
  if (!(dir * (input.closeBefore - edgeBefore) < 0) || !(dir * (close - edge) > 0)) return null;
  if (!(dir * (close - input.open) >= params.minBodyAtr * atr)) return null;
  // the RSI was stretched: the lowest of the two for a BUY, the highest for a SELL
  const rsiExtreme =
    dir === 1 ? Math.min(input.rsi, input.rsiBefore) : Math.max(input.rsi, input.rsiBefore);
  if (!(dir * (rsiExtreme - 50) <= -(50 - params.rsiExtreme))) return null;
  // the Stochastic RSI turns the way of the trade and is not already high on that side
  if (!(dir * (input.stochK - input.stochD) > 0)) return null;
  if (!(dir * (input.stochK - 50) <= params.stochRoom)) return null;
  if (!(input.adx <= params.maxAdx)) return null;

  const extreme = dir === 1 ? input.lowestLow : input.highestHigh;
  const beyond = dir * (close - extreme) + params.stopBufferAtr * atr;
  const distance = Math.min(Math.max(beyond, params.minStopAtr * atr), params.maxStopAtr * atr);
  return {
    stopLoss: close - dir * distance,
    facts: {
      band: edgeBefore,
      middle: input.bands.middle,
      outsideAtr: (dir * (edgeBefore - input.closeBefore)) / atr,
      rsiExtreme,
      stochK: input.stochK,
      stochD: input.stochD,
      adx: input.adx,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
