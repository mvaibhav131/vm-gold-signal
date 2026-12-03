import type { StrategySetup } from '../types';

/**
 * The numbers of the band reversion strategy (a hypothesis, no edge shown; a change is a new strategy version). A 5m candle that
 * closed outside the Bollinger band with the RSI stretched, followed by a candle that closes back inside the band in the other
 * direction while the Stochastic RSI turns, is a bet that the stretch is over. Not in a strong trend (ADX).
 */
export interface BandReversionParams {
  readonly periods: {
    readonly bollinger: number;
    readonly rsi: number;
    readonly stoch: number;
    readonly stochK: number;
    readonly stochD: number;
    readonly atr: number;
    readonly adx: number;
  };
  /** The band is this many standard deviations from the middle. */
  readonly bandMultiplier: number;
  /** The RSI of the candle that was outside the band, or of the trigger, was at most this (a BUY) or at least 100 minus it (a SELL). */
  readonly rsiExtreme: number;
  /** The Stochastic RSI line K must not be further over 50 than this on the side of the trade, so that it has room to run. */
  readonly stochRoom: number;
  /** No setup in a trend as strong as this ADX: a band is not a limit in a trend. */
  readonly maxAdx: number;
  /** The trigger candle must close this many ATR(5m) in the direction of the trade, at least. */
  readonly minBodyAtr: number;
  /** The stop is beyond the extreme of the last `swingCandles` candles by this many ATR(5m), between the least and the most distance. */
  readonly swingCandles: number;
  readonly stopBufferAtr: number;
  readonly minStopAtr: number;
  readonly maxStopAtr: number;
  /** At most one setup for each side in a slot of this many minutes (a multiple of 5 that divides a day). */
  readonly slotMin: number;
}

export const BAND_REVERSION_DEFAULTS: BandReversionParams = {
  periods: { bollinger: 20, rsi: 14, stoch: 14, stochK: 3, stochD: 3, atr: 14, adx: 14 },
  bandMultiplier: 2,
  rsiExtreme: 35,
  stochRoom: 10,
  maxAdx: 30,
  minBodyAtr: 0.2,
  swingCandles: 3,
  stopBufferAtr: 0.3,
  minStopAtr: 1.5,
  maxStopAtr: 3.5,
  slotMin: 30,
};

/** The numbers behind a setup, in real prices, for the explanation. */
export interface BandReversionFacts {
  /** The band that the candle before closed outside of: the lower one for a BUY, the upper one for a SELL. */
  readonly band: number;
  /** The middle of the bands, where the price is pulled back to. */
  readonly middle: number;
  /** How far outside the band the candle before closed, in ATR(5m). */
  readonly outsideAtr: number;
  /** The most stretched RSI of the candle before and of the trigger (the lowest for a BUY, the highest for a SELL). */
  readonly rsiExtreme: number;
  readonly stochK: number;
  readonly stochD: number;
  readonly adx: number;
  readonly atr5m: number;
  /** The distance from the close to the stop, in ATR(5m) and in dollars. */
  readonly stopAtr: number;
  readonly stopUsd: number;
}

export type BandReversionSetup = StrategySetup<BandReversionFacts>;

export interface BandReversionEvaluation {
  readonly setup: BandReversionSetup | null;
}
