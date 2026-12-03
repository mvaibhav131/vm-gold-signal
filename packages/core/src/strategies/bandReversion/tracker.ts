import type { Side } from '../../domain';
import { Adx } from '../../indicators/directional';
import { Rsi, StochRsi } from '../../indicators/momentum';
import { assertFinite, assertPeriod } from '../../indicators/types';
import { Atr, Bollinger } from '../../indicators/volatility';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { keyTime, type StrategyTimeframe } from '../types';
import { reversionAt } from './rules';
import type { BandReversionEvaluation, BandReversionParams } from './types';

const FIVE_MS = 300_000;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: BandReversionParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  for (const name of [
    'bandMultiplier',
    'rsiExtreme',
    'stochRoom',
    'maxAdx',
    'minBodyAtr',
    'stopBufferAtr',
    'minStopAtr',
    'maxStopAtr',
  ] as const) {
    assertFinite(params[name], name);
    if (!(params[name] >= 0)) throw new RangeError(`${name} must not be negative`);
  }
  if (!(params.bandMultiplier > 0)) throw new RangeError('bandMultiplier must be above zero');
  if (!(params.rsiExtreme < 50)) throw new RangeError('rsiExtreme must be under 50');
  if (!Number.isInteger(params.swingCandles) || params.swingCandles < 1) {
    throw new RangeError('swingCandles must be a whole number above zero');
  }
  if (!(params.minStopAtr < params.maxStopAtr)) {
    throw new RangeError('minStopAtr must be below maxStopAtr');
  }
  if (
    !Number.isInteger(params.slotMin) ||
    params.slotMin % 5 !== 0 ||
    DAY_MS % (params.slotMin * MINUTE_MS) !== 0
  ) {
    throw new RangeError('slotMin must be a multiple of 5 that divides a day');
  }
}

interface Reading {
  readonly candle: StructureCandle;
  readonly atr: number | null;
  readonly bands: {
    readonly lower: number;
    readonly middle: number;
    readonly upper: number;
  } | null;
  readonly rsi: number | null;
  readonly stoch: { readonly k: number; readonly d: number } | null;
  readonly adx: number | null;
}

/**
 * Strategy I, the band reversion: a 5m candle closes outside the Bollinger band with the RSI stretched, and the next candle closes
 * back inside the band the other way with a body while the Stochastic RSI turns: a bet that the stretch is over, against the move of
 * the candle before. Not in a strong trend (ADX over 30). The stop is beyond the extreme of the last three candles and a buffer, between
 * 1.5 and 3.5 ATR(5m); the first target is as far as the stop. At most one setup for each side in a slot of `slotMin` minutes.
 *
 * It reads the 5m candles only. SELL is the exact mirror of BUY.
 */
export class BandReversionStrategy {
  private readonly bollinger: Bollinger;
  private readonly rsi: Rsi;
  private readonly stoch: StochRsi;
  private readonly atr: Atr;
  private readonly adx: Adx;
  private now: Reading | null = null;
  private before: Reading | null = null;
  private recent: StructureCandle[] = [];

  constructor(readonly params: BandReversionParams) {
    assertParams(params);
    const p = params.periods;
    this.bollinger = new Bollinger(p.bollinger, params.bandMultiplier);
    this.rsi = new Rsi(p.rsi);
    this.stoch = new StochRsi(p.rsi, p.stoch, p.stochK, p.stochD);
    this.atr = new Atr(p.atr);
    this.adx = new Adx(p.adx);
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.now?.candle.openTime ?? null, candle);
    const bands = this.bollinger.update(candle.c);
    const stoch = this.stoch.update(candle.c);
    this.before = this.now;
    this.now = {
      candle,
      atr: this.atr.update(candle),
      bands:
        bands === null ? null : { lower: bands.lower, middle: bands.middle, upper: bands.upper },
      rsi: this.rsi.update(candle.c),
      stoch: stoch === null ? null : { k: stoch.k, d: stoch.d },
      adx: this.adx.update(candle)?.adx ?? null,
    };
    this.recent.push(candle);
    if (this.recent.length > this.params.swingCandles) this.recent.shift();
  }

  /** The setup of the newest 5m candle, if it has one. Null before every indicator has what it needs. */
  evaluate(): BandReversionEvaluation | null {
    const { now, before, params } = this;
    if (now === null || before === null) return null;
    if (now.atr === null || now.bands === null || now.rsi === null || now.stoch === null)
      return null;
    if (now.adx === null || before.bands === null || before.rsi === null) return null;
    if (this.recent.length < params.swingCandles) return null;

    const input = {
      open: now.candle.o,
      close: now.candle.c,
      atr: now.atr,
      bands: now.bands,
      bandsBefore: before.bands,
      closeBefore: before.candle.c,
      rsi: now.rsi,
      rsiBefore: before.rsi,
      stochK: now.stoch.k,
      stochD: now.stoch.d,
      adx: now.adx,
      lowestLow: Math.min(...this.recent.map((c) => c.l)),
      highestHigh: Math.max(...this.recent.map((c) => c.h)),
    };
    for (const side of SIDES) {
      const found = reversionAt(side, input, params);
      if (found === null) continue;
      const closeTime = now.candle.openTime + FIVE_MS;
      const slotMs = params.slotMin * MINUTE_MS;
      return {
        setup: {
          strategyKey: 'band_reversion',
          side,
          setupKey: `band_reversion:${side}:${keyTime(Math.floor(closeTime / slotMs) * slotMs)}`,
          at: now.candle.openTime,
          close: now.candle.c,
          stopLoss: found.stopLoss,
          facts: found.facts,
        },
      };
    }
    return { setup: null };
  }
}
