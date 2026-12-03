import type { Side } from '../../domain';
import { stopFrom } from '../paperShared';
import type { RsiDivergenceFacts, RsiDivergenceParams } from './types';

/** Everything the rule reads: the two swings and the candle that confirmed the second (real prices, never mirrored). */
export interface DivergenceInput {
  readonly open: number;
  readonly close: number;
  readonly atr: number;
  /** The older swing and the newer one: a swing low each for a BUY, a swing high each for a SELL. */
  readonly price1: number;
  readonly price2: number;
  readonly rsi1: number;
  readonly rsi2: number;
  /** How many candles apart the two swings are. */
  readonly gapCandles: number;
}

export interface DivergenceHit {
  readonly stopLoss: number;
  readonly facts: RsiDivergenceFacts;
}

/**
 * Whether two swings are a divergence for `side`: the second is beyond the first (lower for a BUY) by at least `minPriceDiffAtr`, the RSI
 * at the second is better by at least `minRsiDiff` points, the RSI at the first was stretched, the swings are not too near or too far
 * apart, and the candle that confirmed the second swing closed in the direction of the trade. The stop is beyond the second swing. A SELL
 * is the exact mirror of a BUY: every comparison is made in the direction of the trade (`dir` is +1 for a BUY, -1 for a SELL).
 */
export function divergenceAt(
  side: Side,
  input: DivergenceInput,
  params: RsiDivergenceParams,
): DivergenceHit | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close } = input;
  if (!(atr > 0)) return null;
  if (
    input.gapCandles < params.minPivotGapCandles ||
    input.gapCandles > params.maxPivotGapCandles
  ) {
    return null;
  }
  const priceDiff = dir * (input.price1 - input.price2);
  if (!(priceDiff >= params.minPriceDiffAtr * atr)) return null;
  if (!(dir * (input.rsi2 - input.rsi1) >= params.minRsiDiff)) return null;
  const stretched =
    dir === 1 ? input.rsi1 <= params.rsiExtreme : input.rsi1 >= 100 - params.rsiExtreme;
  if (!stretched) return null;
  if (!(dir * (close - input.open) > 0)) return null;

  const { stopLoss, distance } = stopFrom(dir, close, input.price2, atr, params);
  return {
    stopLoss,
    facts: {
      price1: input.price1,
      price2: input.price2,
      rsi1: input.rsi1,
      rsi2: input.rsi2,
      gapCandles: input.gapCandles,
      priceDiffAtr: priceDiff / atr,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
