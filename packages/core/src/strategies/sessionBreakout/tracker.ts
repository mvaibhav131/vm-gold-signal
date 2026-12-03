import type { Side } from '../../domain';
import { Ema } from '../../indicators/averages';
import { assertFinite, assertPeriod } from '../../indicators/types';
import { Atr } from '../../indicators/volatility';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { keyTime, type StrategyTimeframe } from '../types';
import { breakoutAt } from './rules';
import { BREAKOUT_SESSIONS, type BreakoutSession } from './types';
import type { SessionBreakoutEvaluation, SessionBreakoutParams } from './types';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const FIVE_MIN = 5;
const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: SessionBreakoutParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  for (const name of [
    'minRangeAtr',
    'maxRangeAtr',
    'minBreakAtr',
    'stopBufferAtr',
    'minStopAtr',
    'maxStopAtr',
  ] as const) {
    assertFinite(params[name], name);
    if (!(params[name] >= 0)) throw new RangeError(`${name} must not be negative`);
  }
  if (!(params.periods.emaFast < params.periods.emaMid)) {
    throw new RangeError('the fast average must be shorter than the middle one');
  }
  if (!(params.minRangeAtr < params.maxRangeAtr)) {
    throw new RangeError('minRangeAtr must be below maxRangeAtr');
  }
  if (!(params.minStopAtr < params.maxStopAtr)) {
    throw new RangeError('minStopAtr must be below maxStopAtr');
  }
  for (const [name, value] of [
    ['rangeMin', params.rangeMin],
    ['windowMin', params.windowMin],
  ] as const) {
    if (!Number.isInteger(value) || value <= 0 || value % FIVE_MIN !== 0) {
      throw new RangeError(`${name} must be a whole number of minutes, a multiple of 5`);
    }
  }
  for (const [name, value] of [
    ['londonFromMin', params.londonFromMin],
    ['newYorkFromMin', params.newYorkFromMin],
  ] as const) {
    if (
      !Number.isInteger(value) ||
      value < 0 ||
      value + params.rangeMin + params.windowMin > 1440
    ) {
      throw new RangeError(`${name} must leave room for the range and the window in the UTC day`);
    }
  }
  if (params.londonFromMin + params.rangeMin + params.windowMin > params.newYorkFromMin) {
    throw new RangeError('the window of London must end before the range of New York starts');
  }
}

interface Range {
  readonly date: number;
  high: number;
  low: number;
  count: number;
}

interface Five {
  readonly candle: StructureCandle;
  readonly closeBefore: number | null;
  readonly atr: number | null;
  readonly emaFast: number | null;
  readonly emaMid: number | null;
}

/**
 * Strategy J, the session breakout: the opening range of London (the first 30 minutes from 07:00 UTC) and of New York (from 13:30 UTC),
 * and the first 5m close beyond it, by at least 0.1 ATR, within the three hours after the range, in the direction of the 5m averages.
 * The range must be between 0.8 and 6 ATR(5m) wide. The stop is the other side of the range and a buffer, between 1.5 and 4 ATR(5m);
 * the first target is as far as the stop. One setup for each session, side and day (the key names them).
 *
 * It reads the 5m candles only. SELL is the exact mirror of BUY.
 */
export class SessionBreakoutStrategy {
  private readonly atr: Atr;
  private readonly emaFast: Ema;
  private readonly emaMid: Ema;
  private five: Five | null = null;
  private readonly ranges: Record<BreakoutSession, Range | null> = { LONDON: null, NEW_YORK: null };

  constructor(readonly params: SessionBreakoutParams) {
    assertParams(params);
    this.atr = new Atr(params.periods.atr);
    this.emaFast = new Ema(params.periods.emaFast);
    this.emaMid = new Ema(params.periods.emaMid);
  }

  private fromMin(session: BreakoutSession): number {
    return session === 'LONDON' ? this.params.londonFromMin : this.params.newYorkFromMin;
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.five?.candle.openTime ?? null, candle);
    this.five = {
      candle,
      closeBefore: this.five?.candle.c ?? null,
      atr: this.atr.update(candle),
      emaFast: this.emaFast.update(candle.c),
      emaMid: this.emaMid.update(candle.c),
    };
    const minute = Math.floor((candle.openTime % DAY_MS) / MINUTE_MS);
    const date = Math.floor(candle.openTime / DAY_MS);
    for (const session of BREAKOUT_SESSIONS) {
      const from = this.fromMin(session);
      if (minute < from || minute >= from + this.params.rangeMin) continue;
      const range = this.ranges[session];
      if (range?.date !== date) {
        this.ranges[session] = { date, high: candle.h, low: candle.l, count: 1 };
      } else {
        range.high = Math.max(range.high, candle.h);
        range.low = Math.min(range.low, candle.l);
        range.count += 1;
      }
    }
  }

  /** The setup of the newest 5m candle, if it has one. Null before the indicators and a previous candle exist. */
  evaluate(): SessionBreakoutEvaluation | null {
    const { five, params } = this;
    if (five === null) return null;
    const { candle, atr, emaFast, emaMid, closeBefore } = five;
    if (closeBefore === null || atr === null || emaFast === null || emaMid === null) return null;

    const minute = Math.floor((candle.openTime % DAY_MS) / MINUTE_MS);
    const date = Math.floor(candle.openTime / DAY_MS);
    for (const session of BREAKOUT_SESSIONS) {
      const end = this.fromMin(session) + params.rangeMin;
      if (minute < end || minute >= end + params.windowMin) continue;
      const range = this.ranges[session];
      // the range is whole: every candle of it was seen that day
      if (range?.date !== date || range.count < params.rangeMin / FIVE_MIN) continue;
      for (const side of SIDES) {
        const found = breakoutAt(
          side,
          {
            session,
            close: candle.c,
            closeBefore,
            atr,
            rangeHigh: range.high,
            rangeLow: range.low,
            emaFast,
            emaMid,
          },
          params,
        );
        if (found === null) continue;
        return {
          setup: {
            strategyKey: 'session_breakout',
            side,
            setupKey: `session_breakout:${session}:${side}:${keyTime(date * DAY_MS)}`,
            at: candle.openTime,
            close: candle.c,
            stopLoss: found.stopLoss,
            facts: found.facts,
          },
        };
      }
    }
    return { setup: null };
  }
}
