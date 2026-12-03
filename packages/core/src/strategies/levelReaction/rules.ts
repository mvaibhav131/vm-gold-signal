import type { Side } from '../../domain';
import type { StructureCandle } from '../../structure/types';
import type { LevelKind, LevelReactionFacts, LevelReactionParams } from './types';
import { LEVEL_KINDS } from './types';

/** A price that the market may react to: where it comes from and its price. `id` names it inside a day (`PDH`, `R4000`). */
export interface Level {
  readonly id: string;
  readonly kind: LevelKind;
  readonly price: number;
}

/** What a rejection candle at a level gives: the side, the stop and the numbers. */
export interface Reaction {
  readonly side: Side;
  readonly level: Level;
  readonly stopLoss: number;
  readonly facts: LevelReactionFacts;
}

export interface ReactionInput {
  readonly atr: number;
  /** The close of the candle before, to know that the price came to the level from its side. */
  readonly prevClose: number;
  readonly rsi: number;
  readonly adx: number;
}

/**
 * Whether `candle` is a rejection at `level` for a trade on `side`. A BUY is a candle that came down to a level from above,
 * reached it (or came within `touchAtr`) with its low, and closed back above it with a lower wick and a close in the upper part
 * of its range; a SELL is the exact mirror: the code works in the market of negated prices (`dir` is +1 for a BUY and -1 for a
 * SELL), so both sides are the same comparisons.
 */
export function reactionAt(
  side: Side,
  candle: StructureCandle,
  level: Level,
  input: ReactionInput,
  params: LevelReactionParams,
): Reaction | null {
  const dir = side === 'BUY' ? 1 : -1;
  const { atr } = input;
  if (!(atr > 0)) return null;
  const open = dir * candle.o;
  const close = dir * candle.c;
  const high = dir === 1 ? candle.h : -candle.l;
  const low = dir === 1 ? candle.l : -candle.h;
  const at = dir * level.price;
  const range = high - low;
  if (!(range > 0) || range < params.minRangeAtr * atr) return null;
  // the price came to the level from above and the candle closed above it again
  if (!(dir * input.prevClose > at) || !(close > at)) return null;
  if (low > at + params.touchAtr * atr) return null;
  const penetration = at - low;
  if (penetration > params.maxPenetrationAtr * atr) return null;
  const wick = Math.min(open, close) - low;
  if (wick < params.minWickRatio * range) return null;
  if ((close - low) / range < 1 - params.closeZone) return null;
  // the momentum is not already far beyond the middle against the trade, and there is no strong trend through the level
  const rsi = dir === 1 ? input.rsi : 100 - input.rsi;
  if (rsi > 50 + params.rsiRoom) return null;
  if (input.adx > params.maxAdx) return null;

  const beyond = close - (low - params.stopBufferAtr * atr);
  const distance = Math.min(Math.max(beyond, params.minStopAtr * atr), params.maxStopAtr * atr);
  return {
    side,
    level,
    stopLoss: dir * (close - distance),
    facts: {
      kind: level.kind,
      level: level.price,
      penetrationAtr: penetration / atr,
      wickRatio: wick / range,
      closeAwayAtr: (close - at) / atr,
      rsi: input.rsi,
      adx: input.adx,
      atr5m: atr,
      stopAtr: distance / atr,
      stopUsd: distance,
    },
  };
}

/** The round numbers that a candle with this high and low can reach: the multiples of `step` between one ATR under its low and one over its high. */
export function roundLevels(low: number, high: number, atr: number, step: number): Level[] {
  const levels: Level[] = [];
  const from = Math.ceil((low - atr) / step);
  const to = Math.floor((high + atr) / step);
  for (let k = from; k <= to; k += 1) {
    levels.push({ id: `R${String(k * step)}`, kind: 'ROUND', price: k * step });
  }
  return levels;
}

/** The reaction to keep when a candle reacts at several levels: the kind that comes first in `LEVEL_KINDS`, then the longer wick. */
export function bestReaction(reactions: readonly Reaction[]): Reaction | null {
  let best: Reaction | null = null;
  for (const reaction of reactions) {
    if (best === null) {
      best = reaction;
      continue;
    }
    const rank = LEVEL_KINDS.indexOf(reaction.level.kind) - LEVEL_KINDS.indexOf(best.level.kind);
    if (rank < 0 || (rank === 0 && reaction.facts.wickRatio > best.facts.wickRatio)) {
      best = reaction;
    }
  }
  return best;
}
