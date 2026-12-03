import type { Side } from '../../domain';
import { Rsi } from '../../indicators/momentum';
import { assertPeriod } from '../../indicators/types';
import { Atr } from '../../indicators/volatility';
import { SwingDetector } from '../../structure/swings';
import {
  assertCandle,
  assertInOrder,
  type Pivot,
  type StructureCandle,
} from '../../structure/types';
import { assertNonNegative, assertStopBand } from '../paperShared';
import { keyTime, type StrategyTimeframe } from '../types';
import { divergenceAt } from './rules';
import type { RsiDivergenceEvaluation, RsiDivergenceParams, RsiDivergenceSetup } from './types';

/** The RSI of this many of the newest candles is kept: a swing is never further back than the longest gap plus its own confirmation. */
const HISTORY_EXTRA = 20;

function assertParams(params: RsiDivergenceParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  assertPeriod(params.swingK, 'swingK');
  assertNonNegative(params, [
    'minPivotGapCandles',
    'maxPivotGapCandles',
    'minPriceDiffAtr',
    'minRsiDiff',
    'rsiExtreme',
  ]);
  assertStopBand(params);
  if (!(params.minPivotGapCandles <= params.maxPivotGapCandles)) {
    throw new RangeError('minPivotGapCandles must not be over maxPivotGapCandles');
  }
  if (!(params.rsiExtreme < 50)) throw new RangeError('rsiExtreme must be under 50');
}

/**
 * Strategy P, the RSI divergence: two swing lows of the 5m chart (the lowest of 5 candles) 6 to 60 candles apart, the second at least
 * 0.15 ATR lower than the first while the RSI at the second is at least 3 points higher and the RSI at the first was at most 40; it is
 * seen on the candle that confirms the second swing (two candles later), if that candle closes up. A SELL is two swing highs with the
 * second higher and the RSI lower. The stop is beyond the second swing, between 1.5 and 3.5 ATR(5m); the first target is as far as the
 * stop. The key names the second swing, so a divergence gives one setup. It reads the 5m candles only. SELL is the exact mirror of BUY.
 */
export class RsiDivergenceStrategy {
  private readonly swings: SwingDetector;
  private readonly atr: Atr;
  private readonly rsi: Rsi;
  /** The RSI of each recent candle by its index (the index that the swing detector gives a swing). */
  private readonly rsiAt = new Map<number, number>();
  private lastOpenTime: number | null = null;
  private current: RsiDivergenceSetup | null = null;

  constructor(readonly params: RsiDivergenceParams) {
    assertParams(params);
    this.swings = new SwingDetector(params.swingK);
    this.atr = new Atr(params.periods.atr);
    this.rsi = new Rsi(params.periods.rsi);
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.lastOpenTime, candle);
    this.lastOpenTime = candle.openTime;
    const update = this.swings.update(candle);
    const atr = this.atr.update(candle);
    const rsi = this.rsi.update(candle.c);
    const index = this.swings.count - 1;
    if (rsi !== null) this.rsiAt.set(index, rsi);
    this.rsiAt.delete(index - this.params.maxPivotGapCandles - HISTORY_EXTRA);

    this.current = null;
    if (atr === null) return;
    const found =
      this.divergence('BUY', update.low, this.swings.lowPivots, candle, atr) ??
      this.divergence('SELL', update.high, this.swings.highPivots, candle, atr);
    this.current = found;
  }

  /** A divergence between the swing that this candle confirmed and the swing of the same kind before it. */
  private divergence(
    side: Side,
    confirmed: Pivot | null,
    pivots: readonly Pivot[],
    candle: StructureCandle,
    atr: number,
  ): RsiDivergenceSetup | null {
    if (confirmed === null) return null;
    const before = pivots.findLast((pivot) => pivot.index < confirmed.index) ?? null;
    if (before === null) return null;
    const rsi1 = this.rsiAt.get(before.index);
    const rsi2 = this.rsiAt.get(confirmed.index);
    if (rsi1 === undefined || rsi2 === undefined) return null;
    const found = divergenceAt(
      side,
      {
        open: candle.o,
        close: candle.c,
        atr,
        price1: before.price,
        price2: confirmed.price,
        rsi1,
        rsi2,
        gapCandles: confirmed.index - before.index,
      },
      this.params,
    );
    if (found === null) return null;
    return {
      strategyKey: 'rsi_divergence',
      side,
      setupKey: `rsi_divergence:${side}:${keyTime(confirmed.openTime)}`,
      at: candle.openTime,
      close: candle.c,
      stopLoss: found.stopLoss,
      facts: found.facts,
    };
  }

  /** The setup of the newest 5m candle, if it confirmed a swing that makes a divergence. Null before any candle. */
  evaluate(): RsiDivergenceEvaluation | null {
    if (this.lastOpenTime === null) return null;
    return { setup: this.current };
  }
}
