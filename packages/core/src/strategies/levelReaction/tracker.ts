import type { Side } from '../../domain';
import { Adx } from '../../indicators/directional';
import { Rsi } from '../../indicators/momentum';
import { assertFinite, assertPeriod } from '../../indicators/types';
import { Atr } from '../../indicators/volatility';
import { assertCandle, assertInOrder, type StructureCandle } from '../../structure/types';
import { keyTime, type StrategyTimeframe } from '../types';
import { bestReaction, reactionAt, roundLevels, type Level, type Reaction } from './rules';
import type { LevelReactionEvaluation, LevelReactionParams } from './types';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** A day with fewer 5m candles than this (a weekend start, a restart) has no high and low worth a level for the day after it. */
const MIN_DAY_CANDLES = 100;
/** The Asian range needs most of its 84 candles (7 hours). */
const MIN_ASIAN_CANDLES = 60;
/** The high and low of the day so far are levels from the first hour on. */
const MIN_TODAY_CANDLES = 12;
const SIDES: readonly Side[] = ['BUY', 'SELL'];

function assertParams(params: LevelReactionParams): void {
  for (const [name, value] of Object.entries(params.periods))
    assertPeriod(value, `periods.${name}`);
  for (const name of [
    'touchAtr',
    'maxPenetrationAtr',
    'minWickRatio',
    'closeZone',
    'minRangeAtr',
    'rsiRoom',
    'maxAdx',
    'stopBufferAtr',
    'minStopAtr',
    'maxStopAtr',
    'roundStep',
    'minLevelAgeCandles',
  ] as const) {
    assertFinite(params[name], name);
    if (!(params[name] >= 0)) throw new RangeError(`${name} must not be negative`);
  }
  if (!(params.roundStep > 0)) throw new RangeError('roundStep must be above zero');
  if (!(params.minWickRatio <= 1) || !(params.closeZone > 0) || !(params.closeZone <= 1)) {
    throw new RangeError('the wick ratio and the close zone are shares of a range');
  }
  if (!(params.minStopAtr < params.maxStopAtr)) {
    throw new RangeError('minStopAtr must be below maxStopAtr');
  }
  if (!(params.dayStartMin >= 0 && params.dayStartMin < 1440)) {
    throw new RangeError('dayStartMin must be a minute of the UTC day');
  }
  if (!(params.asianToMin > 0 && params.asianToMin <= 1440)) {
    throw new RangeError('asianToMin must be a minute of the UTC day above zero');
  }
}

interface Five {
  readonly candle: StructureCandle;
  readonly atr: number | null;
  readonly rsi: number | null;
  readonly adx: number | null;
}

/** The high and low of a trading day and where in the day they were made. */
interface DayStats {
  readonly index: number;
  high: number;
  low: number;
  highAt: number;
  lowAt: number;
  count: number;
}

/**
 * Strategy H, the level reaction: the support and resistance of the day, and what the price does there. The levels are the high and
 * low of the trading day before, of the Asian session, and of the day so far, and the round numbers (every 50 dollars). When a 5m
 * candle comes to one of them, reaches it with its wick and closes back on the side it came from, with a wick that is a real part of
 * the candle and a close away from the level, it is a trade against the level: a BUY at a support, a SELL at a resistance. Not in a
 * strong trend (ADX) and not when the RSI is already far beyond the middle against the trade. The stop is beyond the extreme of the
 * rejection candle and between 1.5 and 3 ATR(5m), the first target is as far as the stop.
 *
 * Each level makes at most one setup for each side in a trading day (the key names the level and the day), so a level that is hit
 * again and again does not fill the chart. The strategy reads the 5m candles only. SELL is the exact mirror of BUY.
 */
export class LevelReactionStrategy {
  private readonly atr: Atr;
  private readonly rsi: Rsi;
  private readonly adx: Adx;
  private five: Five | null = null;
  private prevClose: number | null = null;
  /** The levels of the day as they stood before the newest candle (its own high and low are not in them). */
  private levels: Level[] = [];
  private day: DayStats | null = null;
  private prevDay: { readonly high: number; readonly low: number } | null = null;
  private asian: { date: number; high: number; low: number; count: number } | null = null;

  constructor(readonly params: LevelReactionParams) {
    assertParams(params);
    this.atr = new Atr(params.periods.atr);
    this.rsi = new Rsi(params.periods.rsi);
    this.adx = new Adx(params.periods.adx);
  }

  private dayIndexOf(openTime: number): number {
    return Math.floor((openTime - this.params.dayStartMin * MINUTE_MS) / DAY_MS);
  }

  /** Feeds a closed candle, oldest first. Only the 5m candles are read. */
  update(tf: StrategyTimeframe, candle: StructureCandle): void {
    if (tf !== '5m') return;
    assertCandle(candle);
    assertInOrder(this.five?.candle.openTime ?? null, candle);
    this.prevClose = this.five?.candle.c ?? null;
    this.levels = this.levelsBefore(candle.openTime);
    this.five = {
      candle,
      atr: this.atr.update(candle),
      rsi: this.rsi.update(candle.c),
      adx: this.adx.update(candle)?.adx ?? null,
    };
    this.absorb(candle);
  }

  /** The levels that exist when the candle that opens at `openTime` is about to be made, from the candles before it. */
  private levelsBefore(openTime: number): Level[] {
    const levels: Level[] = [];
    const index = this.dayIndexOf(openTime);
    const { params } = this;
    const finished =
      this.day !== null && this.day.index < index && this.day.count >= MIN_DAY_CANDLES
        ? this.day
        : null;
    const previous = finished ?? this.prevDay;
    if (previous !== null) {
      levels.push({ id: 'PDH', kind: 'PDH', price: previous.high });
      levels.push({ id: 'PDL', kind: 'PDL', price: previous.low });
    }
    const today = this.day !== null && this.day.index === index ? this.day : null;
    if (today !== null && today.count >= MIN_TODAY_CANDLES) {
      if (today.count - 1 - today.highAt >= params.minLevelAgeCandles) {
        levels.push({ id: 'DH', kind: 'DH', price: today.high });
      }
      if (today.count - 1 - today.lowAt >= params.minLevelAgeCandles) {
        levels.push({ id: 'DL', kind: 'DL', price: today.low });
      }
    }
    const minute = Math.floor((openTime % DAY_MS) / MINUTE_MS);
    const asian = this.asian;
    if (
      asian !== null &&
      asian.date === Math.floor(openTime / DAY_MS) &&
      asian.count >= MIN_ASIAN_CANDLES &&
      minute >= params.asianToMin
    ) {
      levels.push({ id: 'AH', kind: 'AH', price: asian.high });
      levels.push({ id: 'AL', kind: 'AL', price: asian.low });
    }
    return levels;
  }

  private absorb(candle: StructureCandle): void {
    const index = this.dayIndexOf(candle.openTime);
    if (this.day?.index !== index) {
      if (this.day !== null && this.day.count >= MIN_DAY_CANDLES) {
        this.prevDay = { high: this.day.high, low: this.day.low };
      }
      this.day = { index, high: candle.h, low: candle.l, highAt: 0, lowAt: 0, count: 1 };
      this.asian = null;
    } else {
      const day = this.day;
      if (candle.h > day.high) {
        day.high = candle.h;
        day.highAt = day.count;
      }
      if (candle.l < day.low) {
        day.low = candle.l;
        day.lowAt = day.count;
      }
      day.count += 1;
    }
    const minute = Math.floor((candle.openTime % DAY_MS) / MINUTE_MS);
    if (minute < this.params.asianToMin) {
      const date = Math.floor(candle.openTime / DAY_MS);
      if (this.asian?.date !== date) {
        this.asian = { date, high: candle.h, low: candle.l, count: 1 };
      } else {
        this.asian.high = Math.max(this.asian.high, candle.h);
        this.asian.low = Math.min(this.asian.low, candle.l);
        this.asian.count += 1;
      }
    }
  }

  /** The setup of the newest 5m candle, if it has one. Null before the indicators and a previous candle exist. */
  evaluate(): LevelReactionEvaluation | null {
    const { five, prevClose, params } = this;
    if (five === null || prevClose === null) return null;
    const { candle, atr, rsi, adx } = five;
    if (atr === null || rsi === null || adx === null || !(atr > 0)) return null;

    const input = { atr, prevClose, rsi, adx };
    const levels = [...this.levels, ...roundLevels(candle.l, candle.h, atr, params.roundStep)];
    const reactions: Reaction[] = [];
    for (const level of levels) {
      for (const side of SIDES) {
        const reaction = reactionAt(side, candle, level, input, params);
        if (reaction !== null) reactions.push(reaction);
      }
    }
    const best = bestReaction(reactions);
    if (best === null) return { setup: null };

    const dayStart = this.dayIndexOf(candle.openTime) * DAY_MS + params.dayStartMin * MINUTE_MS;
    return {
      setup: {
        strategyKey: 'level_reaction',
        side: best.side,
        setupKey: `level_reaction:${best.side}:${best.level.id}:${keyTime(dayStart)}`,
        at: candle.openTime,
        close: candle.c,
        stopLoss: best.stopLoss,
        facts: best.facts,
      },
    };
  }
}
