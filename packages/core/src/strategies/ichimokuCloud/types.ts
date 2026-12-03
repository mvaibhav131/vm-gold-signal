import type { StopBand } from '../paperShared';
import type { StrategySetup } from '../types';

/** What made the setup: the Tenkan crossed over the Kijun, or the price came out of the cloud with the Tenkan already over the Kijun. */
export type IchimokuTrigger = 'TK_CROSS' | 'KUMO_BREAK';

/**
 * The numbers of the Ichimoku cloud strategy (a hypothesis, no edge shown; a change is a new strategy version). The classic reading of
 * the cloud on the 5m chart: the price is over the cloud (under it for a SELL), the Tenkan crosses over the Kijun or the price breaks out
 * of the cloud, the lagging span agrees (the close is over the close `displacement` candles ago), the cloud ahead points the same way,
 * and the price has not run far from the cloud already.
 */
export interface IchimokuCloudParams extends StopBand {
  readonly periods: {
    readonly tenkan: number;
    readonly kijun: number;
    readonly spanB: number;
    readonly displacement: number;
    readonly atr: number;
  };
  /** The close must be at most this many ATR(5m) beyond the near edge of the cloud: a trade that is later than that is a chase. */
  readonly maxCloudDistanceAtr: number;
  /** At most one setup for each side in a slot of this many minutes (a multiple of 5 that divides a day). */
  readonly slotMin: number;
}

export const ICHIMOKU_CLOUD_DEFAULTS: IchimokuCloudParams = {
  periods: { tenkan: 9, kijun: 26, spanB: 52, displacement: 26, atr: 14 },
  maxCloudDistanceAtr: 4,
  stopBufferAtr: 0.2,
  minStopAtr: 1.5,
  maxStopAtr: 3.5,
  slotMin: 30,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface IchimokuCloudFacts {
  readonly trigger: IchimokuTrigger;
  readonly tenkan: number;
  readonly kijun: number;
  readonly cloudTop: number;
  readonly cloudBottom: number;
  /** How far the close is beyond the near edge of the cloud, in ATR(5m). */
  readonly distanceAtr: number;
  /** The close minus the close `displacement` candles ago, in ATR(5m), in the direction of the trade. */
  readonly chikouAtr: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type IchimokuCloudSetup = StrategySetup<IchimokuCloudFacts>;

export interface IchimokuCloudEvaluation {
  readonly setup: IchimokuCloudSetup | null;
}
