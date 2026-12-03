import type { Side } from '../../domain';
import type { TrendMomentumFacts, TrendMomentumParams } from './types';

/** Everything the rule reads, from the newest closed 5m candle and the 1h chart (real prices, never mirrored). */
export interface MomentumInput {
  readonly open: number;
  readonly close: number;
  readonly atr: number;
  /** The Supertrend of the 5m chart: its line and its direction. */
  readonly supertrend: { readonly value: number; readonly direction: 'UP' | 'DOWN' };
  readonly macdHistogram: number;
  /** The histogram of the candle before. */
  readonly macdHistogramBefore: number;
  readonly emaFast: number;
  readonly emaMid: number;
  readonly adx: number;
  readonly plusDI: number;
  readonly minusDI: number;
  /** The 20 and the 50 of the 1h chart, or null when they do not exist yet. */
  readonly hourFast: number | null;
  readonly hourMid: number | null;
}

export interface Momentum {
  readonly stopLoss: number;
  readonly facts: TrendMomentumFacts;
}

/**
 * Whether the readings point the way of `side` and the candle turns the histogram over zero in that direction. A SELL is the exact
 * mirror of a BUY: every comparison is made in the direction of the trade (`dir` is +1 for a BUY and -1 for a SELL).
 */
export function momentumAt(
  side: Side,
  input: MomentumInput,
  params: TrendMomentumParams,
): Momentum | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close } = input;
  if (!(atr > 0)) return null;
  const direction = side === 'BUY' ? 'UP' : 'DOWN';
  if (input.supertrend.direction !== direction) return null;
  // the momentum turns: the histogram is over zero in the direction of the trade now, and was not on the candle before
  if (!(dir * input.macdHistogram > 0) || !(dir * input.macdHistogramBefore <= 0)) return null;
  if (!(dir * (input.emaFast - input.emaMid) > 0) || !(dir * (close - input.emaMid) > 0))
    return null;
  if (!(input.adx >= params.minAdx) || !(dir * (input.plusDI - input.minusDI) > 0)) return null;
  const body = dir * (close - input.open);
  if (!(body >= params.minBodyAtr * atr)) return null;
  let trend1h: 'UP' | 'DOWN' | null = null;
  if (input.hourFast !== null && input.hourMid !== null) {
    if (input.hourFast > input.hourMid) trend1h = 'UP';
    else if (input.hourFast < input.hourMid) trend1h = 'DOWN';
  }
  if (params.requireHourTrend && trend1h !== direction) return null;

  // the stop is the trailing line of the Supertrend and a buffer beyond it, never nearer than the least and never further than the most
  const beyond = dir * (close - input.supertrend.value) + params.stopBufferAtr * atr;
  const distance = Math.min(Math.max(beyond, params.minStopAtr * atr), params.maxStopAtr * atr);
  return {
    stopLoss: close - dir * distance,
    facts: {
      trend1h,
      supertrend: input.supertrend.value,
      macdHistogram: input.macdHistogram,
      macdHistogramBefore: input.macdHistogramBefore,
      adx: input.adx,
      plusDI: input.plusDI,
      minusDI: input.minusDI,
      emaFast5m: input.emaFast,
      emaMid5m: input.emaMid,
      bodyAtr: body / atr,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
