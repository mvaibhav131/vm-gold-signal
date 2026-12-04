import { OBJECT_KINDS, OVERLAYS, type ChartObject } from '@vmgs/contracts';
import { describe, expect, it } from 'vitest';

import { ALL_OBJECTS, ALL_OVERLAYS, chosenObjects, chosenOverlays } from './layers';

const object = (id: string, type: ChartObject['type']): ChartObject => ({
  id,
  type,
  tf: '5m',
  points: [{ t: '2026-12-04T10:00:00.000Z', price: 4000 }],
  meta: {},
});

const OBJECTS = [
  object('line', 'trendline'),
  object('channel', 'channel'),
  object('support', 'zone'),
  object('flag', 'pattern'),
  object('retrace', 'fib'),
];

describe('what the chart asks the API for', () => {
  it('is every overlay and every kind of object of the contracts, so that no chip needs another answer', () => {
    expect(ALL_OVERLAYS.split(',')).toEqual([...OVERLAYS]);
    expect(ALL_OBJECTS.split(',')).toEqual([...OBJECT_KINDS]);
  });
});

describe('the objects that the chips draw', () => {
  const ids = (shown: string[]) => chosenObjects(OBJECTS, shown).map((item) => item.id);

  it('draws nothing when no chip is on', () => {
    expect(ids([])).toEqual([]);
    expect(ids(['ema20', 'levels'])).toEqual([]);
  });

  it('draws the channels with the trendlines', () => {
    expect(ids(['trendlines'])).toEqual(['line', 'channel']);
  });

  it('draws each other kind on its own chip', () => {
    expect(ids(['zones'])).toEqual(['support']);
    expect(ids(['patterns'])).toEqual(['flag']);
    expect(ids(['fib'])).toEqual(['retrace']);
  });

  it('keeps the order of the answer when several chips are on', () => {
    expect(ids(['fib', 'zones', 'trendlines'])).toEqual(['line', 'channel', 'support', 'retrace']);
  });
});

describe('the overlays that the chips draw', () => {
  const overlays = { ema20: [1, 2], ema50: [3, null], supertrend: [5, 6] };

  it('keeps the lines whose chip is on, with the very same values', () => {
    const chosen = chosenOverlays(overlays, ['ema50', 'supertrend', 'zones']);
    expect(Object.keys(chosen)).toEqual(['ema50', 'supertrend']);
    expect(chosen.ema50).toBe(overlays.ema50);
  });

  it('has none when no overlay chip is on', () => {
    expect(chosenOverlays(overlays, ['levels', 'fib'])).toEqual({});
  });
});
