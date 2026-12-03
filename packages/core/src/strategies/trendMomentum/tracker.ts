import { TIMEFRAME_MS } from '../../domain';
import type { Side } from '../../domain';
import { Ema } from '../../indicators/averages';
import { Adx } from '../../indicators/directional';
import { Macd } from '../../indicators/momentum';
import { Supertrend } from '../../indicators/trend';
import { assertFinite, assertPeriod } from '../../indicators/types';
import { Atr } from '../../indicators/volatility';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { keyTime, type StrategyTimeframe } from '../types';
import { momentumAt } from './rules';
import type { TrendMomentumEvaluation, TrendMomentumParams } from './types';

const FIVE_MS = TIMEFRAME_MS['5m'];
const HOUR_MS = TIMEFRAME_MS['1h'];
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: TrendMomentumParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  for (const name of [
    'supertrendMultiplier',
    'minAdx',
    'minBodyAtr',
    'stopBufferAtr',
    'minStopAtr',
    'maxStopAtr',
  ] as const) {
    assertFinite(params[name], name);
    if (!(params[name] >= 0)) throw new RangeError(`${name} must not be negative`);
  }
  if (!(params.supertrendMultiplier > 0))
    throw new RangeError('supertrendMultiplier must be above zero');
  if (!(params.periods.emaFast < params.periods.emaMid)) {
    throw new RangeError('the fast average must be shorter than the middle one');
  }
  if (!(params.periods.macdFast < params.periods.macdSlow)) {
    throw new RangeError('the fast MACD period must be shorter than the slow one');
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

interface Five {
  readonly candle: StructureCandle;
  readonly atr: number | null;
  readonly emaFast: number | null;
  readonly emaMid: number | null;
  readonly macd: { readonly histogram: number; readonly before: number | null } | null;
  readonly supertrend: { readonly value: number; readonly direction: 'UP' | 'DOWN' } | null;
  readonly adx: { readonly adx: number; readonly plusDI: number; readonly minusDI: number } | null;
}

interface Hour {
  readonly candle: StructureCandle;
  readonly fast: number | null;
  readonly mid: number | null;
}

/**
 * Strategy K, the trend momentum: the Supertrend of the 5m chart, the MACD histogram turning over zero, the 5m averages, the ADX
 * with its directional lines and the trend of the 1h chart all point one way, and the 5m candle moves that way: a trade with the
 * trend at the moment its momentum turns (a pullback that is over). The stop is the Supertrend line and a buffer beyond it, between
 * 1.5 and 3.5 ATR(5m); the first target is as far as the stop. At most one setup for each side in a slot of `slotMin` minutes.
 *
 * It reads the 5m candles and the 1h candles that closed with a 5m candle before it, and does not decide on a 1h chart that is
 * more than an hour old (the weekend leaves an old candle). SELL is the exact mirror of BUY.
 */
export class TrendMomentumStrategy {
  private readonly atr: Atr;
  private readonly emaFast: Ema;
  private readonly emaMid: Ema;
  private readonly macd: Macd;
  private readonly supertrend: Supertrend;
  private readonly adx: Adx;
  private readonly hourFast: Ema;
  private readonly hourMid: Ema;
  private five: Five | null = null;
  private hour: Hour | null = null;

  constructor(readonly params: TrendMomentumParams) {
    assertParams(params);
    const p = params.periods;
    this.atr = new Atr(p.atr);
    this.emaFast = new Ema(p.emaFast);
    this.emaMid = new Ema(p.emaMid);
    this.macd = new Macd(p.macdFast, p.macdSlow, p.macdSignal);
    this.supertrend = new Supertrend(p.supertrend, params.supertrendMultiplier);
    this.adx = new Adx(p.adx);
    this.hourFast = new Ema(p.emaFast);
    this.hourMid = new Ema(p.emaMid);
  }

  /** Feeds a closed candle, oldest first within its timeframe. The 15m candles are not read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf === '15m') return;
    assertCandle(candle);
    if (tf === '1h') {
      assertInOrder(this.hour?.candle.openTime ?? null, candle);
      this.hour = {
        candle,
        fast: this.hourFast.update(candle.c),
        mid: this.hourMid.update(candle.c),
      };
      return;
    }
    assertInOrder(this.five?.candle.openTime ?? null, candle);
    const macd = this.macd.update(candle.c);
    const supertrend = this.supertrend.update(candle);
    const adx = this.adx.update(candle);
    this.five = {
      candle,
      atr: this.atr.update(candle),
      emaFast: this.emaFast.update(candle.c),
      emaMid: this.emaMid.update(candle.c),
      macd:
        macd === null
          ? null
          : {
              histogram: macd.histogram,
              before: macd.histogramChange === null ? null : macd.histogram - macd.histogramChange,
            },
      supertrend:
        supertrend === null ? null : { value: supertrend.value, direction: supertrend.direction },
      adx: adx === null ? null : { adx: adx.adx, plusDI: adx.plusDI, minusDI: adx.minusDI },
    };
  }

  /** The setup of the newest 5m candle, if it has one. Null before every indicator has what it needs. */
  evaluate(): TrendMomentumEvaluation | null {
    const { five, hour, params } = this;
    if (five === null) return null;
    const { candle, atr, emaFast, emaMid, macd, supertrend, adx } = five;
    if (atr === null || emaFast === null || emaMid === null) return null;
    if (macd === null || supertrend === null || adx === null) return null;
    const macdBefore = macd.before;
    if (macdBefore === null) return null;
    if (params.requireHourTrend && (hour?.fast ?? null) === null) return null;
    if (params.requireHourTrend && (hour?.mid ?? null) === null) return null;

    const closeTime = candle.openTime + FIVE_MS;
    if (params.requireHourTrend && hour !== null) {
      // a 1h chart that has not moved on for its own length is old (the weekend): there is no decision on it
      const hourClose = hour.candle.openTime + HOUR_MS;
      if (hourClose > closeTime || closeTime - hourClose >= HOUR_MS) return { setup: null };
    }

    const input = {
      open: candle.o,
      close: candle.c,
      atr,
      supertrend,
      macdHistogram: macd.histogram,
      macdHistogramBefore: macdBefore,
      emaFast,
      emaMid,
      adx: adx.adx,
      plusDI: adx.plusDI,
      minusDI: adx.minusDI,
      hourFast: hour?.fast ?? null,
      hourMid: hour?.mid ?? null,
    };
    for (const side of SIDES) {
      const found = momentumAt(side, input, params);
      if (found === null) continue;
      const slotMs = params.slotMin * MINUTE_MS;
      return {
        setup: {
          strategyKey: 'trend_momentum',
          side,
          setupKey: `trend_momentum:${side}:${keyTime(Math.floor(closeTime / slotMs) * slotMs)}`,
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
