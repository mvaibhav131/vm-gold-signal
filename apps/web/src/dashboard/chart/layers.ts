import type { CandlesResponse, ChartObject } from '@vmgs/contracts';

/**
 * The chart asks the API for every overlay and every kind of object once, and the chips only choose which of them are drawn. A
 * click on a chip is then a change in the browser, not a new request: a new combination of kinds used to be a new answer for the
 * server to work out (a scan of the candles and the structure), so every click waited for it. These are the values of `OVERLAYS`
 * and `OBJECT_KINDS` of the contracts, written out here because importing them would bring the schemas into the first screen (a
 * test holds them equal).
 */
export const ALL_OVERLAYS = 'ema20,ema50,ema200,supertrend';
export const ALL_OBJECTS = 'trendlines,zones,patterns,fib';

/** The types of object that each chip draws (a channel belongs to the trendlines). */
const TYPES_OF_CHIP: Readonly<Record<string, readonly ChartObject['type'][]>> = {
  trendlines: ['trendline', 'channel'],
  zones: ['zone'],
  patterns: ['pattern'],
  fib: ['fib'],
};

/** The overlays whose chip is on. */
export function chosenOverlays(
  overlays: CandlesResponse['overlays'],
  shown: readonly string[],
): CandlesResponse['overlays'] {
  return Object.fromEntries(Object.entries(overlays).filter(([name]) => shown.includes(name)));
}

/** The objects whose chip is on. */
export function chosenObjects(
  objects: readonly ChartObject[],
  shown: readonly string[],
): ChartObject[] {
  const types = new Set(shown.flatMap((chip) => TYPES_OF_CHIP[chip] ?? []));
  return objects.filter((object) => types.has(object.type));
}
