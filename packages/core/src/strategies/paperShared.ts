import { assertFinite } from '../indicators/types';
import { keyTime } from './types';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The numbers that every paper strategy of December 2026 has for its stop, in ATR(5m). */
export interface StopBand {
  readonly stopBufferAtr: number;
  readonly minStopAtr: number;
  readonly maxStopAtr: number;
}

/**
 * The stop of a paper strategy: beyond an anchor (a swing, a line, the other side of a range) by a buffer, and never nearer than
 * `minStopAtr` nor further than `maxStopAtr` ATR(5m) from the close. `dir` is +1 for a BUY and -1 for a SELL, so both sides are the
 * same comparisons (SELL is the exact mirror of BUY).
 */
export function stopFrom(
  dir: 1 | -1,
  close: number,
  anchor: number,
  atr: number,
  band: StopBand,
): { readonly stopLoss: number; readonly distance: number } {
  const beyond = dir * (close - anchor) + band.stopBufferAtr * atr;
  const distance = Math.min(Math.max(beyond, band.minStopAtr * atr), band.maxStopAtr * atr);
  return { stopLoss: close - dir * distance, distance };
}

/** Throws a RangeError for a number of `params` that is not finite or is negative. */
export function assertNonNegative<P extends object>(
  params: P,
  names: readonly (keyof P & string)[],
): void {
  for (const name of names) {
    const value = params[name] as unknown as number;
    assertFinite(value, name);
    if (!(value >= 0)) throw new RangeError(`${name} must not be negative`);
  }
}

export function assertStopBand(band: StopBand): void {
  assertNonNegative(band, ['stopBufferAtr', 'minStopAtr', 'maxStopAtr']);
  if (!(band.minStopAtr < band.maxStopAtr))
    throw new RangeError('minStopAtr must be below maxStopAtr');
}

/** A slot is a multiple of 5 minutes that divides a day: at most one setup for each side in each slot. */
export function assertSlotMin(slotMin: number): void {
  if (!Number.isInteger(slotMin) || slotMin % 5 !== 0 || DAY_MS % (slotMin * MINUTE_MS) !== 0) {
    throw new RangeError('slotMin must be a multiple of 5 that divides a day');
  }
}

/** The start of the slot in which a candle that closes at `closeTime` falls, as it appears in a setup key. */
export function slotKeyTime(closeTime: number, slotMin: number): string {
  const slotMs = slotMin * MINUTE_MS;
  return keyTime(Math.floor(closeTime / slotMs) * slotMs);
}
