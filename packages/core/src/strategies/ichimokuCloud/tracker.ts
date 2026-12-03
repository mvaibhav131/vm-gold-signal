import { TIMEFRAME_MS } from '../../domain';
import type { Side } from '../../domain';
import { Ichimoku, type CloudPosition } from '../../indicators/directional';
import { assertPeriod } from '../../indicators/types';
import { Atr } from '../../indicators/volatility';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { assertNonNegative, assertSlotMin, assertStopBand, slotKeyTime } from '../paperShared';
import type { StrategyTimeframe } from '../types';
import { ichimokuAt, type IchimokuInput } from './rules';
import type { IchimokuCloudEvaluation, IchimokuCloudParams } from './types';

const FIVE_MS = TIMEFRAME_MS['5m'];
const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: IchimokuCloudParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  assertNonNegative(params, ['maxCloudDistanceAtr']);
  assertStopBand(params);
  assertSlotMin(params.slotMin);
  if (!(params.periods.tenkan < params.periods.kijun)) {
    throw new RangeError('the Tenkan period must be shorter than the Kijun period');
  }
}

interface Reading {
  readonly candle: StructureCandle;
  readonly atr: number | null;
  readonly ichimoku: {
    readonly tenkan: number;
    readonly kijun: number;
    readonly position: CloudPosition;
    readonly cloudTop: number;
    readonly cloudBottom: number;
    readonly futureSpanA: number;
    readonly futureSpanB: number;
    readonly chikouDelta: number;
  } | null;
}

/**
 * Strategy M, the Ichimoku cloud on the 5m chart (9, 26, 52, 26): the price is over the cloud (under it for a SELL) and the Tenkan
 * crosses over the Kijun, or the price comes out of the cloud with the Tenkan already over the Kijun; the lagging span agrees, the cloud
 * ahead points the same way, and the close is not more than 4 ATR beyond the cloud. The stop is beyond the nearer of the Kijun and the
 * edge of the cloud, between 1.5 and 3.5 ATR(5m); the first target is as far as the stop. At most one setup for each side in a slot of
 * `slotMin` minutes. It reads the 5m candles only (the first value needs 78 of them). SELL is the exact mirror of BUY.
 */
export class IchimokuCloudStrategy {
  private readonly ichimoku: Ichimoku;
  private readonly atr: Atr;
  private now: Reading | null = null;
  private before: Reading | null = null;

  constructor(readonly params: IchimokuCloudParams) {
    assertParams(params);
    const p = params.periods;
    this.ichimoku = new Ichimoku(p.tenkan, p.kijun, p.spanB, p.displacement);
    this.atr = new Atr(p.atr);
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.now?.candle.openTime ?? null, candle);
    const value = this.ichimoku.update(candle);
    this.before = this.now;
    this.now = {
      candle,
      atr: this.atr.update(candle),
      ichimoku:
        value === null
          ? null
          : {
              tenkan: value.tenkan,
              kijun: value.kijun,
              position: value.position,
              cloudTop: value.cloudTop,
              cloudBottom: value.cloudBottom,
              futureSpanA: value.futureSpanA,
              futureSpanB: value.futureSpanB,
              chikouDelta: value.chikouDelta,
            },
    };
  }

  /** The setup of the newest 5m candle, if it has one. Null before the cloud and a candle before the newest exist. */
  evaluate(): IchimokuCloudEvaluation | null {
    const { now, before, params } = this;
    if (now === null || before === null) return null;
    const { atr, ichimoku } = now;
    const previous = before.ichimoku;
    if (atr === null || ichimoku === null || previous === null) return null;

    const input: IchimokuInput = {
      close: now.candle.c,
      atr,
      tenkan: ichimoku.tenkan,
      kijun: ichimoku.kijun,
      tenkanBefore: previous.tenkan,
      kijunBefore: previous.kijun,
      position: ichimoku.position,
      positionBefore: previous.position,
      cloudTop: ichimoku.cloudTop,
      cloudBottom: ichimoku.cloudBottom,
      futureSpanA: ichimoku.futureSpanA,
      futureSpanB: ichimoku.futureSpanB,
      chikouDelta: ichimoku.chikouDelta,
    };
    for (const side of SIDES) {
      const found = ichimokuAt(side, input, params);
      if (found === null) continue;
      return {
        setup: {
          strategyKey: 'ichimoku_cloud',
          side,
          setupKey: `ichimoku_cloud:${side}:${slotKeyTime(now.candle.openTime + FIVE_MS, params.slotMin)}`,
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
