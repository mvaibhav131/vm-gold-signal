import type { Side } from '../../domain';
import type { CloudPosition } from '../../indicators/directional';
import { stopFrom } from '../paperShared';
import type { IchimokuCloudFacts, IchimokuCloudParams, IchimokuTrigger } from './types';

/** Everything the rule reads, from the newest closed 5m candle and the one before it (real prices, never mirrored). */
export interface IchimokuInput {
  readonly close: number;
  readonly atr: number;
  readonly tenkan: number;
  readonly kijun: number;
  /** The two lines on the candle before. */
  readonly tenkanBefore: number;
  readonly kijunBefore: number;
  readonly position: CloudPosition;
  readonly positionBefore: CloudPosition;
  readonly cloudTop: number;
  readonly cloudBottom: number;
  /** The edges of the cloud ahead (they apply 26 candles from now). */
  readonly futureSpanA: number;
  readonly futureSpanB: number;
  /** The close minus the close `displacement` candles ago. */
  readonly chikouDelta: number;
}

export interface IchimokuHit {
  readonly stopLoss: number;
  readonly facts: IchimokuCloudFacts;
}

/**
 * Whether the candle is an Ichimoku entry for `side`: the price is over the cloud (under it for a SELL), and either the Tenkan has
 * just crossed over the Kijun or the price has just come out of the cloud with the Tenkan over the Kijun; the close is over the Kijun,
 * over the close that the lagging span looks at, the cloud ahead points the same way, and the close is not more than
 * `maxCloudDistanceAtr` beyond the cloud. The stop is beyond the nearer of the Kijun and the edge of the cloud. A SELL is the exact
 * mirror of a BUY: every comparison is made in the direction of the trade (`dir` is +1 for a BUY, -1 for a SELL).
 */
export function ichimokuAt(
  side: Side,
  input: IchimokuInput,
  params: IchimokuCloudParams,
): IchimokuHit | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr, close } = input;
  if (!(atr > 0)) return null;
  const clear: CloudPosition = dir === 1 ? 'ABOVE' : 'BELOW';
  if (input.position !== clear) return null;

  const gap = dir * (input.tenkan - input.kijun);
  const gapBefore = dir * (input.tenkanBefore - input.kijunBefore);
  let trigger: IchimokuTrigger | null = null;
  if (gap > 0 && gapBefore <= 0) trigger = 'TK_CROSS';
  else if (gap > 0 && input.positionBefore !== clear) trigger = 'KUMO_BREAK';
  if (trigger === null) return null;

  if (!(dir * input.chikouDelta > 0)) return null;
  if (!(dir * (input.futureSpanA - input.futureSpanB) > 0)) return null;
  if (!(dir * (close - input.kijun) > 0)) return null;
  const edge = dir === 1 ? input.cloudTop : input.cloudBottom;
  const away = dir * (close - edge);
  if (away > params.maxCloudDistanceAtr * atr) return null;

  // the nearer of the two lines to the price in the market of the trade: the lower one for a BUY, the higher one for a SELL
  const anchor =
    dir === 1 ? Math.min(input.kijun, input.cloudTop) : Math.max(input.kijun, input.cloudBottom);
  const { stopLoss, distance } = stopFrom(dir, close, anchor, atr, params);
  return {
    stopLoss,
    facts: {
      trigger,
      tenkan: input.tenkan,
      kijun: input.kijun,
      cloudTop: input.cloudTop,
      cloudBottom: input.cloudBottom,
      distanceAtr: away / atr,
      chikouAtr: (dir * input.chikouDelta) / atr,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}
