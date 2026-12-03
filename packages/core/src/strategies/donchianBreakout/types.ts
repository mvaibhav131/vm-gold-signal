import type { StrategySetup } from '../types';
import type { StopBand } from '../paperShared';

/**
 * The numbers of the Donchian breakout strategy (a hypothesis, no edge shown; a change is a new strategy version). A 5m candle that
 * closes beyond the highest high (or lowest low) of the last `donchian` candles, with a strong body that closes in the outer part
 * of its range, in a market that trends (ADX, and a choppiness index that says it is not going sideways), is a trade with the break.
 */
export interface DonchianBreakoutParams extends StopBand {
  readonly periods: {
    readonly donchian: number;
    readonly atr: number;
    readonly adx: number;
    readonly choppiness: number;
  };
  /** The close must be this many ATR(5m) beyond the channel. */
  readonly minBreakAtr: number;
  /** The candle must close at least this many ATR(5m) away from its open, in the direction of the trade. */
  readonly minBodyAtr: number;
  /** The close must be in the outer part of the range of the candle: 0.3 means the 30 percent of it nearest to the break. */
  readonly closeZone: number;
  /** The ADX must be at least this, with the directional line of the trade over the other. */
  readonly minAdx: number;
  /** The choppiness index must be at most this (near 100 the market goes sideways, near 0 it trends). */
  readonly maxChoppiness: number;
  /** At most one setup for each side in a slot of this many minutes (a multiple of 5 that divides a day). */
  readonly slotMin: number;
}

export const DONCHIAN_BREAKOUT_DEFAULTS: DonchianBreakoutParams = {
  periods: { donchian: 20, atr: 14, adx: 14, choppiness: 14 },
  minBreakAtr: 0.1,
  minBodyAtr: 0.5,
  closeZone: 0.3,
  minAdx: 18,
  maxChoppiness: 55,
  stopBufferAtr: 0.2,
  minStopAtr: 1.5,
  maxStopAtr: 3.5,
  slotMin: 30,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface DonchianBreakoutFacts {
  /** The channel that was broken: the highest high and the lowest low of the candles before this one. */
  readonly channelHigh: number;
  readonly channelLow: number;
  readonly breakAtr: number;
  readonly bodyAtr: number;
  readonly adx: number;
  readonly plusDI: number;
  readonly minusDI: number;
  readonly choppiness: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type DonchianBreakoutSetup = StrategySetup<DonchianBreakoutFacts>;

export interface DonchianBreakoutEvaluation {
  readonly setup: DonchianBreakoutSetup | null;
}
