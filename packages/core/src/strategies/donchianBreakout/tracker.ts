import { TIMEFRAME_MS } from '../../domain';
import type { Side } from '../../domain';
import { Adx } from '../../indicators/directional';
import { assertPeriod } from '../../indicators/types';
import { Atr, Choppiness, Donchian } from '../../indicators/volatility';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { assertNonNegative, assertSlotMin, assertStopBand, slotKeyTime } from '../paperShared';
import type { StrategyTimeframe } from '../types';
import { breakoutAt } from './rules';
import type { DonchianBreakoutEvaluation, DonchianBreakoutParams } from './types';

const FIVE_MS = TIMEFRAME_MS['5m'];
const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: DonchianBreakoutParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  assertPeriod(params.periods.choppiness, 'periods.choppiness', 2);
  assertNonNegative(params, ['minBreakAtr', 'minBodyAtr', 'minAdx', 'maxChoppiness']);
  assertStopBand(params);
  assertSlotMin(params.slotMin);
  if (!(params.closeZone > 0) || !(params.closeZone <= 1)) {
    throw new RangeError('the close zone is a share of the range of the candle');
  }
}

interface Reading {
  readonly candle: StructureCandle;
  readonly atr: number | null;
  readonly channel: { readonly upper: number; readonly lower: number } | null;
  readonly adx: { readonly adx: number; readonly plusDI: number; readonly minusDI: number } | null;
  readonly choppiness: number | null;
}

/**
 * Strategy L, the Donchian breakout: a 5m candle closes beyond the highest high (or lowest low) of the last 20 candles by at least
 * 0.1 ATR, with a body of at least half an ATR that closes in the outer 30 percent of its range, while the ADX is at least 18 with the
 * directional line of the trade over the other and the choppiness index is at most 55. The stop is the middle of the channel and a
 * buffer, between 1.5 and 3.5 ATR(5m); the first target is as far as the stop. At most one setup for each side in a slot of
 * `slotMin` minutes. It reads the 5m candles only. SELL is the exact mirror of BUY.
 */
export class DonchianBreakoutStrategy {
  private readonly donchian: Donchian;
  private readonly atr: Atr;
  private readonly adx: Adx;
  private readonly choppiness: Choppiness;
  private now: Reading | null = null;

  constructor(readonly params: DonchianBreakoutParams) {
    assertParams(params);
    this.donchian = new Donchian(params.periods.donchian);
    this.atr = new Atr(params.periods.atr);
    this.adx = new Adx(params.periods.adx);
    this.choppiness = new Choppiness(params.periods.choppiness);
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.now?.candle.openTime ?? null, candle);
    const channel = this.donchian.update(candle);
    const upper = channel?.priorUpper ?? null;
    const lower = channel?.priorLower ?? null;
    const adx = this.adx.update(candle);
    this.now = {
      candle,
      atr: this.atr.update(candle),
      channel: upper === null || lower === null ? null : { upper, lower },
      adx: adx === null ? null : { adx: adx.adx, plusDI: adx.plusDI, minusDI: adx.minusDI },
      choppiness: this.choppiness.update(candle),
    };
  }

  /** The setup of the newest 5m candle, if it has one. Null before every indicator has what it needs. */
  evaluate(): DonchianBreakoutEvaluation | null {
    const { now, params } = this;
    if (now === null) return null;
    const { candle, atr, channel, adx, choppiness } = now;
    if (atr === null || channel === null || adx === null || choppiness === null) return null;

    const input = {
      open: candle.o,
      high: candle.h,
      low: candle.l,
      close: candle.c,
      atr,
      priorUpper: channel.upper,
      priorLower: channel.lower,
      adx: adx.adx,
      plusDI: adx.plusDI,
      minusDI: adx.minusDI,
      choppiness,
    };
    for (const side of SIDES) {
      const found = breakoutAt(side, input, params);
      if (found === null) continue;
      return {
        setup: {
          strategyKey: 'donchian_breakout',
          side,
          setupKey: `donchian_breakout:${side}:${slotKeyTime(candle.openTime + FIVE_MS, params.slotMin)}`,
          at: candle.openTime,
          close: candle.c,
          stopLoss: found.stopLoss,
          facts: found.facts,
        },
      };
    }
    return { setup: null };
  }
}
