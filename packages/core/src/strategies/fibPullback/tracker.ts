import type { Side } from '../../domain';
import { Rsi } from '../../indicators/momentum';
import { assertPeriod } from '../../indicators/types';
import { Atr } from '../../indicators/volatility';
import { SwingDetector } from '../../structure/swings';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { assertNonNegative, assertStopBand } from '../paperShared';
import { keyTime, type StrategyTimeframe } from '../types';
import { pullbackAt } from './rules';
import type { FibPullbackEvaluation, FibPullbackParams } from './types';

const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: FibPullbackParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  assertPeriod(params.swingK, 'swingK');
  assertNonNegative(params, ['minLegAtr', 'maxLegAgeCandles', 'maxRsi']);
  assertStopBand(params);
  if (!(params.zoneFrom >= 0) || !(params.zoneFrom < params.zoneTo) || !(params.zoneTo < 1)) {
    throw new RangeError('the zone must be 0 <= zoneFrom < zoneTo < 1 of the leg');
  }
  if (!(params.minCloseLocation >= 0) || !(params.minCloseLocation <= 1)) {
    throw new RangeError('minCloseLocation is a share of the range of the candle');
  }
}

interface Reading {
  readonly candle: StructureCandle;
  readonly atr: number | null;
  readonly rsi: number | null;
}

/**
 * Strategy O, the Fibonacci pullback: in a 5m market whose swings do not go against the trade, the last leg (a swing low and the swing
 * high after it, for a BUY) is at least 3 ATR long and not more than 60 candles old, and a candle pulls back into the 38.2 to 70.5
 * percent of it without breaking it and closes up, in the upper half of its range, with the RSI at most 60. The stop is beyond the
 * extreme of that candle, between 1.5 and 3.5 ATR(5m); the first target is as far as the stop. The key names the end of the leg, so a
 * leg gives one setup for each side. It reads the 5m candles only. SELL is the exact mirror of BUY.
 */
export class FibPullbackStrategy {
  private readonly swings: SwingDetector;
  private readonly atr: Atr;
  private readonly rsi: Rsi;
  private now: Reading | null = null;

  constructor(readonly params: FibPullbackParams) {
    assertParams(params);
    this.swings = new SwingDetector(params.swingK);
    this.atr = new Atr(params.periods.atr);
    this.rsi = new Rsi(params.periods.rsi);
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.now?.candle.openTime ?? null, candle);
    this.swings.update(candle);
    this.now = { candle, atr: this.atr.update(candle), rsi: this.rsi.update(candle.c) };
  }

  /** The setup of the newest 5m candle, if it has one. Null before the indicators and the first swings exist. */
  evaluate(): FibPullbackEvaluation | null {
    const { now, params, swings } = this;
    if (now === null) return null;
    const { candle, atr, rsi } = now;
    if (atr === null || rsi === null) return null;
    const structure = swings.state;
    const lastIndex = swings.count - 1;

    for (const side of SIDES) {
      const end = side === 'BUY' ? swings.lastHigh : swings.lastLow;
      if (end === null) continue;
      // the start of the leg is the newest swing of the other kind before its end
      const starts = side === 'BUY' ? swings.lowPivots : swings.highPivots;
      const start = starts.findLast((pivot) => pivot.index < end.index) ?? null;
      if (start === null) continue;
      const found = pullbackAt(
        side,
        {
          open: candle.o,
          high: candle.h,
          low: candle.l,
          close: candle.c,
          atr,
          rsi,
          legStart: start.price,
          legEnd: end.price,
          legAgeCandles: lastIndex - end.index,
          structure,
        },
        params,
      );
      if (found === null) continue;
      return {
        setup: {
          strategyKey: 'fib_pullback',
          side,
          setupKey: `fib_pullback:${side}:${keyTime(end.openTime)}`,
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
