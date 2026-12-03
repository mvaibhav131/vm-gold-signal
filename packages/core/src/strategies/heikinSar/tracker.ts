import { TIMEFRAME_MS } from '../../domain';
import type { Side } from '../../domain';
import { Ema } from '../../indicators/averages';
import { Adx } from '../../indicators/directional';
import { HeikinAshi, ParabolicSar } from '../../indicators/trend';
import { assertFinite, assertPeriod } from '../../indicators/types';
import { Atr } from '../../indicators/volatility';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { assertNonNegative, assertSlotMin, assertStopBand, slotKeyTime } from '../paperShared';
import type { StrategyTimeframe } from '../types';
import { flipAt, type HeikinSarInput } from './rules';
import type { HeikinSarEvaluation, HeikinSarParams } from './types';

const FIVE_MS = TIMEFRAME_MS['5m'];
const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: HeikinSarParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  assertNonNegative(params, ['maxOpposingWickRatio', 'minAdx']);
  assertStopBand(params);
  assertSlotMin(params.slotMin);
  assertFinite(params.sarStep, 'sarStep');
  assertFinite(params.sarMax, 'sarMax');
  if (!(params.sarStep > 0) || !(params.sarMax >= params.sarStep)) {
    throw new RangeError('the SAR needs 0 < sarStep <= sarMax');
  }
  if (!Number.isInteger(params.minStreak) || params.minStreak < 1) {
    throw new RangeError('minStreak must be a whole number above zero');
  }
  if (!Number.isInteger(params.flipWithin) || params.flipWithin < 0) {
    throw new RangeError('flipWithin must be a whole number of candles, zero or more');
  }
  if (!(params.maxOpposingWickRatio <= 1)) {
    throw new RangeError('maxOpposingWickRatio is a share of the range');
  }
}

interface Reading {
  readonly candle: StructureCandle;
  readonly input: Omit<HeikinSarInput, 'close' | 'atr'> | null;
  readonly atr: number | null;
}

/**
 * Strategy N, the Heikin-Ashi and Parabolic SAR flip: the SAR (0.02, 0.2) flips to the side of the trade on a 5m candle or within the
 * 3 candles before it, the Heikin-Ashi candle has had the colour of the trade for 2 candles and a wick against it of at most 35 percent
 * of its range, the close is on the trade's side of the EMA 50 and the ADX is at least 15. The stop is beyond the SAR (the extreme of
 * the move that just ended), between 1.5 and 3.5 ATR(5m); the first target is as far as the stop. At most one setup for each side in a
 * slot of `slotMin` minutes. It reads the 5m candles only. SELL is the exact mirror of BUY.
 */
export class HeikinSarStrategy {
  private readonly sar: ParabolicSar;
  private readonly heikin = new HeikinAshi();
  private readonly ema: Ema;
  private readonly adx: Adx;
  private readonly atr: Atr;
  private now: Reading | null = null;
  /** Candles since the SAR last flipped (0 on the candle of the flip); it is infinite until a flip has been seen. */
  private sinceFlip = Number.POSITIVE_INFINITY;

  constructor(readonly params: HeikinSarParams) {
    assertParams(params);
    this.sar = new ParabolicSar(params.sarStep, params.sarMax);
    this.ema = new Ema(params.periods.ema);
    this.adx = new Adx(params.periods.adx);
    this.atr = new Atr(params.periods.atr);
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.now?.candle.openTime ?? null, candle);
    const sar = this.sar.update(candle);
    const ha = this.heikin.update(candle);
    const ema = this.ema.update(candle.c);
    const adx = this.adx.update(candle);
    this.sinceFlip = sar?.reversed === true ? 0 : this.sinceFlip + 1;
    this.now = {
      candle,
      atr: this.atr.update(candle),
      input:
        sar === null || ema === null || adx === null
          ? null
          : {
              sar: { value: sar.sar, direction: sar.direction, sinceFlip: this.sinceFlip },
              ha: { o: ha.o, h: ha.h, l: ha.l, c: ha.c, streak: ha.streak },
              ema,
              adx: adx.adx,
            },
    };
  }

  /** The setup of the newest 5m candle, if it has one. Null before every indicator has what it needs. */
  evaluate(): HeikinSarEvaluation | null {
    const { now, params } = this;
    if (now === null) return null;
    const { candle, atr, input: reading } = now;
    if (atr === null || reading === null) return null;
    const input: HeikinSarInput = { ...reading, close: candle.c, atr };
    for (const side of SIDES) {
      const found = flipAt(side, input, params);
      if (found === null) continue;
      return {
        setup: {
          strategyKey: 'heikin_sar',
          side,
          setupKey: `heikin_sar:${side}:${slotKeyTime(now.candle.openTime + FIVE_MS, params.slotMin)}`,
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
