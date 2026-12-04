import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SseEvent } from '@vmgs/contracts';
import { QUALITY_GROUPS } from '@vmgs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiClient } from './api/client';
import { ALL_OBJECTS, ALL_OVERLAYS } from './dashboard/chart/layers';
import { GROUP_LABELS } from './format/signal';
import { MOCK_PASSWORD, MOCK_USERNAME, createMockClient } from './mocks/mockClient';
import { memoryStorage, renderApp } from './test-utils';

/** A logged-in mock client in one scenario, with a hook to push stream events into the app. */
async function start(scenario: string) {
  const mock = createMockClient({
    storage: memoryStorage(),
    latencyMs: 0,
    quoteIntervalMs: 600_000,
    signalUpdateIntervalMs: 600_000,
    scenario,
  });
  await mock.login({ username: MOCK_USERNAME, password: MOCK_PASSWORD });
  let listener: ((event: SseEvent) => void) | undefined;
  const client: ApiClient = {
    ...mock,
    subscribe(next) {
      listener = next;
      return mock.subscribe(next);
    },
  };
  renderApp({ client, route: '/' });
  await screen.findByTestId('page-dashboard');
  return {
    client,
    emit: (event: SseEvent) => {
      act(() => {
        listener?.(event);
      });
    },
  };
}

const card = (seq: number) => within(screen.getByTestId(`signal-card-${String(seq)}`));

describe('open signals (scenario E5)', () => {
  it('shows one card per open signal, newest first, with the count and the total open risk', async () => {
    await start('two-open');
    const panel = await screen.findByTestId('open-signals');
    await within(panel).findByTestId('signal-card-42');
    expect(within(panel).getByTestId('open-count')).toHaveTextContent('2');
    expect(within(panel).getByTestId('open-risk')).toHaveTextContent('2.00R');
    const order = within(panel)
      .getAllByTestId('signal-id')
      .map((el) => el.textContent);
    expect(order).toEqual(['S-0043', 'S-0042']);
  });

  it('every field of a card equals what the API sent (prices with 3 decimals)', async () => {
    const { client } = await start('two-open');
    const open = await client.getOpenSignals();
    const buy = open.items.find((i) => i.signal.seq === 42);
    await screen.findByTestId('signal-card-42');
    const c = card(42);
    expect(c.getByTestId('signal-side')).toHaveTextContent('BUY');
    expect(c.getByTestId('signal-id')).toHaveTextContent('S-0042');
    expect(c.getByTestId('signal-grade')).toHaveTextContent('Strong 78');
    expect(c.getByTestId('signal-entry')).toHaveTextContent('4017.370');
    expect(c.getByTestId('signal-stop')).toHaveTextContent('4010.900');
    expect(c.getByTestId('signal-tp1')).toHaveTextContent('4023.840');
    expect(c.getByTestId('signal-tp2')).toHaveTextContent('4030.310');
    expect(c.getByTestId('signal-state')).toHaveTextContent('ACTIVE');
    const r = buy?.live.unrealisedR ?? 0;
    expect(c.getByTestId('signal-live-r').textContent).toMatch(/^[+-]?\d\.\d{2}R$/);
    expect(c.getByTestId('signal-live-r').textContent).toBe(
      `${r > 0 ? '+' : r < 0 ? '-' : ''}${Math.abs(r).toFixed(2)}R`,
    );
  });

  it('the opposing signal carries the OPPOSES chip and the forward-test label; the first does not', async () => {
    await start('two-open');
    await screen.findByTestId('signal-card-43');
    expect(card(43).getByTestId('signal-warning-OPPOSES_OPEN')).toHaveTextContent(
      'Opposes open signal S-0042',
    );
    expect(card(43).getByTestId('signal-warning-UNVALIDATED_STRATEGY')).toHaveTextContent(
      'FORWARD-TEST',
    );
    expect(card(42).queryByTestId('signal-warning-OPPOSES_OPEN')).toBeNull();
  });

  it('every evidence group has a row with a state chip and its values', async () => {
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    for (const key of QUALITY_GROUPS) {
      const row = card(42).getByTestId(`signal-why-group-${key}`);
      expect(row).toHaveTextContent(GROUP_LABELS[key]);
      expect(within(row).getByTestId(`signal-why-state-${key}`).textContent).toMatch(
        /^(STRONG|OK|WEAK|FAIL|NA)$/,
      );
    }
    const trend = card(42).getByTestId('signal-why-group-trend');
    expect(trend).toHaveTextContent('1h EMA: 20>50>200');
    expect(trend).toHaveTextContent('ADX(1h): 31 rising');
    expect(card(42).getByTestId('signal-weak')).toHaveTextContent('1h momentum flat');
    expect(card(42).getByTestId('signal-research')).toHaveTextContent('DXY 15m: -0.2%');
  });

  it('shows the evidence with its sample size and interval, and a low-sample label', async () => {
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    const evidence = card(42).getByTestId('signal-evidence');
    expect(within(evidence).getByTestId('evidence-win-rate')).toHaveTextContent('58%');
    expect(within(evidence).getByTestId('evidence-n')).toHaveTextContent('n=64');
    expect(within(evidence).getByTestId('evidence-ci')).toHaveTextContent('46\u201369%');
    expect(evidence).toHaveTextContent('Low sample');
    expect(evidence).toHaveTextContent('not a guarantee');
  });

  it('updates the live R from the stream without reloading', async () => {
    const { client, emit } = await start('two-open');
    await screen.findByTestId('signal-card-42');
    const open = await client.getOpenSignals();
    const id = open.items.find((i) => i.signal.seq === 42)?.signal.id ?? '';
    emit({
      event: 'signal_update',
      data: { id, status: 'ACTIVE', unrealisedR: 0.77, stop: 4010.9 },
    });
    await waitFor(() => {
      expect(card(42).getByTestId('signal-live-r')).toHaveTextContent('+0.77R');
    });
    // The other card is untouched.
    expect(card(43).getByTestId('signal-live-r').textContent).not.toBe('+0.77R');
  });
});

describe('evidence below the minimum sample (scenario E6)', () => {
  it('shows the counts and "Insufficient evidence", never a percentage', async () => {
    await start('two-open');
    await screen.findByTestId('signal-card-43');
    const evidence = card(43).getByTestId('signal-evidence');
    expect(evidence).toHaveTextContent('Insufficient evidence');
    expect(evidence).toHaveTextContent('18 resolved trades');
    expect(evidence).toHaveTextContent('10 wins');
    expect(evidence.textContent).not.toMatch(/%/);
    expect(within(evidence).queryByTestId('evidence-win-rate')).toBeNull();
    // what the first target needs is said as a count of trades, not as a rate
    expect(within(evidence).getByTestId('evidence-break-even')).toHaveTextContent(
      'A setup must win 1 trade in 2 to break even at TP1 (1.0R, before costs).',
    );
  });

  it('the month counter shows no win rate under 30 results either', async () => {
    await start('open-buy');
    const month = await screen.findByTestId('counters-month');
    await waitFor(() => {
      expect(within(month).getByTestId('month-win-rate')).toHaveTextContent(
        'Insufficient evidence (12 results)',
      );
    });
    expect(month.textContent).not.toMatch(/%/);
  });
});

describe('states of the signal column', () => {
  it('WAIT shows the exact reasons from the API as chips (scenario E4)', async () => {
    const { client } = await start('wait');
    const expected = (await client.getSnapshot()).engine.waitReasons;
    const chips = await within(await screen.findByTestId('wait-reasons')).findAllByRole('listitem');
    expect(chips.map((chip) => chip.textContent)).toEqual(expected.map((r) => r.label));
    expect(chips.map((chip) => chip.textContent)).toEqual([
      'Spread too high: 0.90 USD',
      'News window: CPI in 22 min',
      'Regime: range, no strategy accepts it',
    ]);
    expect(screen.getByTestId('open-count')).toHaveTextContent('0');
    // The same reasons also explain the state in the bottom card.
    expect(within(screen.getByTestId('engine-reasons')).getAllByRole('listitem')).toHaveLength(3);
  });

  it('WARMING_UP shows the progress and the missing timeframes, and no signal', async () => {
    await start('warming-up');
    const card = await screen.findByTestId('warming-up');
    expect(card).toHaveTextContent('62%');
    expect(within(card).getByTestId('warmup-missing')).toHaveTextContent('1h');
    expect(within(card).getByTestId('warmup-missing')).toHaveTextContent('4h');
    expect(within(card).getByRole('progressbar', { name: 'Warm-up progress' })).toBeInTheDocument();
    expect(screen.queryByTestId('wait-card')).toBeNull();
    expect(screen.getByTestId('status-engine')).toHaveTextContent('WARMING UP');
  });

  it('MARKET_CLOSED is grey, shows the last price and time, and no alert banner', async () => {
    await start('market-closed');
    const closed = await screen.findByTestId('market-closed');
    expect(closed).toHaveTextContent(/Last price \d{4}\.\d{3} at /);
    expect(closed).toHaveTextContent('IST');
    expect(screen.getByTestId('status-freshness')).toHaveTextContent('MARKET CLOSED');
    expect(screen.queryByTestId('feed-banner')).toBeNull();
  });

  it('TP1_HIT shows the stop at break-even', async () => {
    await start('tp1-hit');
    await screen.findByTestId('signal-card-42');
    expect(card(42).getByTestId('signal-state')).toHaveTextContent('TP1 HIT');
    expect(card(42).getByTestId('signal-stop')).toHaveTextContent('4017.370');
    expect(screen.getByTestId('signal-card-42')).toHaveTextContent('Stop (break-even)');
  });
});

describe('stale feed (scenario E3)', () => {
  it('shows the red banner, DATA_STALE in the card and a blocked engine, and recovery clears them', async () => {
    const user = userEvent.setup();
    await start('stale');
    const banner = await screen.findByTestId('feed-banner');
    expect(banner).toHaveAttribute('role', 'alert');
    expect(banner).toHaveTextContent('DATA STALE');
    await screen.findByTestId('signal-card-42');
    await waitFor(() => {
      expect(card(42).getByTestId('signal-state')).toHaveTextContent('DATA_STALE');
    });
    expect(screen.getByTestId('signal-card-42')).toHaveTextContent('cannot be tracked');
    expect(screen.getByTestId('status-freshness')).toHaveTextContent('STALE');
    expect(screen.getByTestId('status-engine')).toHaveTextContent('BLOCKED: NO DATA');

    await user.selectOptions(screen.getByTestId('preview-scenario'), 'open-buy');
    await waitFor(() => {
      expect(screen.queryByTestId('feed-banner')).toBeNull();
    });
    await waitFor(() => {
      expect(card(42).getByTestId('signal-state')).toHaveTextContent('ACTIVE');
    });
    expect(screen.getByTestId('status-engine')).toHaveTextContent('RUNNING');
  });

  it('a disconnected feed has its own banner text', async () => {
    await start('disconnected');
    expect(await screen.findByTestId('feed-banner')).toHaveTextContent('FEED DISCONNECTED');
    await screen.findByTestId('signal-card-42');
    await waitFor(() => {
      expect(card(42).getByTestId('signal-state')).toHaveTextContent('DISCONNECTED');
    });
  });
});

describe('pause and resume', () => {
  it('asks before pausing, then shows the amber card and resumes with one click', async () => {
    const user = userEvent.setup();
    await start('open-buy');
    await screen.findByTestId('signal-card-42');
    await user.click(screen.getByTestId('pause-button'));
    const dialog = await screen.findByRole('dialog', { name: 'Pause the engine?' });
    expect(dialog).toHaveTextContent('never pauses itself');
    // Nothing has changed before the owner confirms.
    expect(screen.getByTestId('status-engine')).toHaveTextContent('RUNNING');
    await user.click(within(dialog).getByTestId('pause-confirm'));

    expect(await screen.findByTestId('paused-card')).toHaveTextContent('Engine paused');
    await waitFor(() => {
      expect(screen.getByTestId('status-engine')).toHaveTextContent('PAUSED');
    });
    // Open signals are still tracked while paused.
    expect(screen.getByTestId('signal-card-42')).toBeInTheDocument();

    await user.click(screen.getByTestId('resume-button'));
    await waitFor(() => {
      expect(screen.queryByTestId('paused-card')).toBeNull();
    });
    expect(screen.getByTestId('status-engine')).toHaveTextContent('RUNNING');
  });

  it('cancelling the dialog pauses nothing', async () => {
    const user = userEvent.setup();
    const { client } = await start('open-buy');
    const pause = vi.spyOn(client, 'pauseEngine');
    await screen.findByTestId('signal-card-42');
    await user.click(screen.getByTestId('pause-button'));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(pause).not.toHaveBeenCalled();
  });
});

describe('the rest of the dashboard', () => {
  it('lists the last five signals with results and links to their detail', async () => {
    await start('two-open');
    const recent = await screen.findByTestId('recent-signals');
    await within(recent).findByTestId('recent-row-43');
    const rows = within(recent).getAllByTestId(/^recent-row-/);
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
      'recent-row-43',
      'recent-row-42',
      'recent-row-41',
      'recent-row-40',
      'recent-row-39',
    ]);
    const [open43, , win41, loss40] = rows.map((row) => within(row));
    expect(open43?.getByText('Open')).toBeInTheDocument();
    expect(win41?.getByText('Win')).toBeInTheDocument();
    expect(win41?.getByText('+1.47R')).toBeInTheDocument();
    expect(loss40?.getByText('Loss')).toBeInTheDocument();
    const link = open43?.getByRole('link', { name: 'S-0043' });
    expect(link?.getAttribute('href')).toMatch(/^\/signals\/[0-9a-f-]{36}$/);
  });

  it('shows today and this month', async () => {
    await start('two-open');
    const today = await screen.findByTestId('counters-today');
    await waitFor(() => {
      expect(within(today).getByTestId('today-net-r')).toHaveTextContent('+1.47R');
    });
    expect(today).toHaveTextContent('Generated');
    const month = screen.getByTestId('counters-month');
    await waitFor(() => {
      expect(month).toHaveTextContent('Properly tracked');
    });
  });

  it('shows the news state, the next event with a countdown and headlines that say they are simulated', async () => {
    await start('wait');
    const events = await screen.findByTestId('events-card');
    await waitFor(() => {
      expect(within(events).getByTestId('news-state')).toHaveTextContent('IN WINDOW');
    });
    expect(within(events).getByTestId('news-next')).toHaveTextContent(/in 2[12] min/);
    const headlines = await within(events).findByTestId('news-headlines');
    await waitFor(() => {
      expect(within(headlines).getAllByRole('link')).toHaveLength(3);
    });
    for (const link of within(headlines).getAllByRole('link')) {
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.textContent).toMatch(/^Simulated headline/);
    }
  });

  it('shows times in the display time zone with UTC in the tooltip', async () => {
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    const recent = within(await screen.findByTestId('recent-signals'));
    const time = (await recent.findAllByText(/IST$/))[0];
    expect(time?.tagName).toBe('TIME');
    expect(time?.getAttribute('title')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    expect(time).toHaveAttribute('datetime');
  });

  it('draws the chart for the chosen timeframe and keeps its overlay choices', async () => {
    const user = userEvent.setup();
    const { client } = await start('two-open');
    const spy = vi.spyOn(client, 'getCandles');
    const panel = await screen.findByTestId('chart-panel');
    expect(await within(panel).findByTestId('price-chart-stub')).toBeInTheDocument();
    await user.click(within(panel).getByRole('radio', { name: '15m' }));
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ tf: '15m' }));
    });
    // The legend is the same information as text.
    const legend = await within(panel).findByTestId('chart-legend');
    await waitFor(() => {
      expect(legend).toHaveTextContent(/EMA 20 \d{4}\.\d{3}/);
    });
    expect(await within(panel).findByTestId('chart-levels')).toHaveTextContent(/PDH \d{4}\.\d{3}/);
    expect(within(panel).queryByTestId('chart-empty')).toBeNull();
  });

  it('asks for every overlay and kind of object once, and a chip is only a choice of what is drawn', async () => {
    const user = userEvent.setup();
    const { client } = await start('two-open');
    const spy = vi.spyOn(client, 'getCandles');
    const panel = within(await screen.findByTestId('chart-panel'));
    await user.click(panel.getByRole('radio', { name: '15m' }));
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({ tf: '15m', overlays: ALL_OVERLAYS, objects: ALL_OBJECTS }),
      );
    });
    await panel.findByRole('group', { name: /^XAUUSD 15m candlestick chart\. Last close/ });
    spy.mockClear();

    // Supertrend is not among the lines that are on at first, and its answer is already here.
    expect(panel.queryByTestId('legend-supertrend')).toBeNull();
    await user.click(panel.getByRole('checkbox', { name: 'Supertrend' }));
    expect(await panel.findByTestId('legend-supertrend')).toHaveTextContent(/Supertrend \d{4}\./);
    await user.click(panel.getByRole('checkbox', { name: 'EMA 20' }));
    await waitFor(() => {
      expect(panel.queryByTestId('legend-ema20')).toBeNull();
    });
    await user.click(panel.getByRole('checkbox', { name: 'Fibonacci' }));
    await user.click(panel.getByRole('checkbox', { name: 'Patterns' }));
    await user.click(panel.getByRole('checkbox', { name: 'EMA 20' }));
    expect(await panel.findByTestId('legend-ema20')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('keeps the old chart, dimmed, until the candles of a new timeframe have come', async () => {
    const user = userEvent.setup();
    const { client } = await start('two-open');
    const real = client.getCandles.bind(client);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(client, 'getCandles').mockImplementation(async (query) => {
      if (query.tf === '15m') await gate;
      return real(query);
    });
    const panel = within(await screen.findByTestId('chart-panel'));
    const old = await panel.findByRole('group', { name: /^XAUUSD 5m candlestick chart\./ });
    expect(old).not.toHaveAttribute('data-loading');
    await user.click(panel.getByRole('radio', { name: '15m' }));
    await waitFor(() => {
      expect(old).toHaveAttribute('data-loading', 'true');
    });
    expect(old).toHaveAccessibleName(/^XAUUSD 5m candlestick chart\./);
    release();
    const fresh = await panel.findByRole('group', { name: /^XAUUSD 15m candlestick chart\./ });
    expect(fresh).not.toHaveAttribute('data-loading');
  });

  it('says so, and does not leave a blank box, when a timeframe has no candles yet', async () => {
    const user = userEvent.setup();
    const { client } = await start('two-open');
    const real = client.getCandles.bind(client);
    vi.spyOn(client, 'getCandles').mockImplementation(async (query) => {
      if (query.tf === '1h') return { candles: [], overlays: {}, levels: [], objects: [] };
      const answer = await real(query);
      return query.tf === '4h' ? { ...answer, candles: answer.candles.slice(0, 1) } : answer;
    });
    const panel = await screen.findByTestId('chart-panel');
    expect(await within(panel).findByTestId('price-chart-stub')).toBeInTheDocument();
    expect(within(panel).queryByTestId('chart-empty')).toBeNull();
    await user.click(within(panel).getByRole('radio', { name: '1h' }));
    expect(await within(panel).findByTestId('chart-empty')).toHaveTextContent(
      'No 1h candles have been recorded yet.',
    );
    expect(
      within(panel).getByRole('group', { name: 'XAUUSD 1h candlestick chart, no candles yet' }),
    ).toBeInTheDocument();
    // one candle is a chart, not an empty one
    await user.click(within(panel).getByRole('radio', { name: '4h' }));
    expect(
      await within(panel).findByRole('group', {
        name: /^XAUUSD 4h candlestick chart\. .* 1 candles\.$/,
      }),
    ).toBeInTheDocument();
    expect(within(panel).queryByTestId('chart-empty')).toBeNull();
    await user.click(within(panel).getByRole('radio', { name: '15m' }));
    await waitFor(() => {
      expect(within(panel).queryByTestId('chart-empty')).toBeNull();
    });
  });
});

describe('the chart controls', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('keeps the indicators and the type of chart that the owner chose in this browser', async () => {
    const user = userEvent.setup();
    await start('two-open');
    const panel = within(await screen.findByTestId('chart-panel'));
    await user.click(panel.getByRole('button', { name: 'Indicators' }));
    await user.click(await screen.findByRole('checkbox', { name: 'RSI' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Bollinger Bands' }));
    expect(panel.getByRole('button', { name: 'Indicators (2)' })).toBeInTheDocument();
    await user.click(panel.getByRole('radio', { name: 'Heikin Ashi' }));
    expect(
      await panel.findByRole('group', { name: /^XAUUSD 5m Heikin Ashi chart\./ }),
    ).toBeInTheDocument();
    const stored = JSON.parse(window.localStorage.getItem('vmgs.chart.prefs.v1') ?? '{}') as {
      indicators?: string[];
      chartType?: string;
    };
    expect(stored.indicators).toEqual(['rsi', 'bollinger']);
    expect(stored.chartType).toBe('heikin');
  });

  it('starts from what was kept, and ignores what in it is not valid', async () => {
    window.localStorage.setItem(
      'vmgs.chart.prefs.v1',
      JSON.stringify({ indicators: ['macd', 'nonsense'], chartType: 'line' }),
    );
    await start('two-open');
    const panel = within(await screen.findByTestId('chart-panel'));
    expect(panel.getByRole('button', { name: 'Indicators (1)' })).toBeInTheDocument();
    expect(panel.getByRole('radio', { name: 'Line' })).toBeChecked();
  });

  it('has nothing to undo at first, and the full screen switches on and off', async () => {
    const user = userEvent.setup();
    await start('two-open');
    const panel = within(await screen.findByTestId('chart-panel'));
    await user.click(panel.getByRole('button', { name: 'Draw' }));
    expect(await screen.findByRole('menuitem', { name: 'Undo the last drawing' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Clear all drawings' })).toBeDisabled();
    await user.click(screen.getByRole('menuitem', { name: 'Trendline' }));
    expect(await panel.findByRole('button', { name: 'Draw: Trendline' })).toBeInTheDocument();

    const body = screen.getByTestId('chart-panel');
    expect(body).toHaveAttribute('data-fullscreen', 'false');
    await user.click(panel.getByRole('button', { name: 'Full screen' }));
    expect(body).toHaveAttribute('data-fullscreen', 'true');
    // With a tool on, Escape is for the tool (the chart drops it), so the full screen stays
    await user.keyboard('{Escape}');
    expect(body).toHaveAttribute('data-fullscreen', 'true');
    await user.click(panel.getByRole('button', { name: 'Exit full screen' }));
    expect(body).toHaveAttribute('data-fullscreen', 'false');
  });
});

describe('the chart on a phone', () => {
  beforeEach(() => {
    window.localStorage.clear();
    // a phone is 390 px wide: the query of the phone layout matches, the ones for wider screens do not
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query.includes('max-width: 47.99em'),
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  const chartFold = () =>
    within(screen.getByTestId('chart-section')).getByRole('button', { name: 'Chart' });

  it('is the first section of the page and is open when the page opens', async () => {
    await start('two-open');
    const chart = screen.getByTestId('chart-section');
    const signals = screen.getByTestId('open-signals');
    // the chart comes before the open signals in the page, so it is the first thing under the status bar
    expect(chart.compareDocumentPosition(signals) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chartFold()).toHaveAttribute('aria-expanded', 'true');
    expect(await within(chart).findByTestId('chart-panel')).toBeInTheDocument();
  });

  it('folds away when the owner taps its title, and stays folded when the page is opened again', async () => {
    const user = userEvent.setup();
    await start('two-open');
    await screen.findByTestId('chart-panel');
    await user.click(chartFold());
    expect(chartFold()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('chart-panel')).toBeNull();
    expect(window.localStorage.getItem('vmgs.chart.phone.fold.v1')).toBe('folded');

    cleanup();
    await start('two-open');
    expect(chartFold()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('chart-panel')).toBeNull();

    await user.click(chartFold());
    expect(await screen.findByTestId('chart-panel')).toBeInTheDocument();
    expect(window.localStorage.getItem('vmgs.chart.phone.fold.v1')).toBe('open');
  });
});

describe('folding the signal cards and hiding the signals on the chart', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  const visibilityStored = (): { show?: boolean; hidden?: number[] } =>
    JSON.parse(window.localStorage.getItem('vmgs.chart.signals.v1') ?? '{}') as {
      show?: boolean;
      hidden?: number[];
    };

  it('folds a card to its top lines and unfolds it again, keeping its numbers on the page', async () => {
    const user = userEvent.setup();
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    const body = within(screen.getByTestId('signal-card-42')).getByTestId('signal-body');
    expect(body).toBeVisible();
    await user.click(card(42).getByRole('button', { name: 'Fold S-0042' }));
    expect(body).not.toBeVisible();
    // what stays: the state, the live R and the three levels; the rest is hidden, not removed
    expect(card(42).getByTestId('signal-state')).toBeVisible();
    expect(card(42).getByTestId('signal-live-r-compact')).toBeVisible();
    expect(card(42).getByTestId('signal-compact-levels')).toHaveTextContent(
      'Entry 4017.370 · Stop 4010.900 · TP1 4023.840',
    );
    expect(card(42).getByTestId('signal-entry')).toHaveTextContent('4017.370');
    // the other card is not touched
    expect(within(screen.getByTestId('signal-card-43')).getByTestId('signal-body')).toBeVisible();
    await user.click(card(42).getByRole('button', { name: 'Unfold S-0042' }));
    expect(body).toBeVisible();
    expect(card(42).queryByTestId('signal-compact-levels')).toBeNull();
  });

  it('folds and unfolds all the cards with one button', async () => {
    const user = userEvent.setup();
    await start('two-open');
    await screen.findByTestId('signal-card-43');
    await user.click(screen.getByTestId('fold-all'));
    for (const seq of [42, 43]) {
      expect(
        within(screen.getByTestId(`signal-card-${String(seq)}`)).getByTestId('signal-body'),
      ).not.toBeVisible();
    }
    expect(screen.getByTestId('fold-all')).toHaveTextContent('Unfold all');
    await user.click(screen.getByTestId('fold-all'));
    for (const seq of [42, 43]) {
      expect(
        within(screen.getByTestId(`signal-card-${String(seq)}`)).getByTestId('signal-body'),
      ).toBeVisible();
    }
    expect(screen.getByTestId('fold-all')).toHaveTextContent('Fold all');
  });

  it('hides one signal on the chart from its card, and shows it again; the signal itself stays', async () => {
    const user = userEvent.setup();
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    await user.click(card(42).getByRole('button', { name: 'Hide on chart S-0042' }));
    expect(visibilityStored()).toEqual({ show: true, hidden: [42] });
    expect(card(42).getByRole('button', { name: 'Show on chart S-0042' })).toBeInTheDocument();
    // the other card still offers to hide its own, and the signal is still open
    expect(card(43).getByRole('button', { name: 'Hide on chart S-0043' })).toBeInTheDocument();
    expect(screen.getByTestId('open-count')).toHaveTextContent('2');
    await user.click(card(42).getByRole('button', { name: 'Show on chart S-0042' }));
    expect(visibilityStored().hidden).toEqual([]);
  });

  it('has a Signals switch on the chart that takes every signal off it, and brings them back', async () => {
    const user = userEvent.setup();
    await start('two-open');
    const chip = await screen.findByTestId('chart-signals-toggle');
    expect(chip).toBeChecked();
    await user.click(chip);
    expect(chip).not.toBeChecked();
    expect(visibilityStored().show).toBe(false);
    // the cards of the signals are still there, and so are their own buttons
    expect(screen.getByTestId('signal-card-42')).toBeInTheDocument();
    await user.click(chip);
    expect(chip).toBeChecked();
    expect(visibilityStored().show).toBe(true);
  });

  it('starts from what was kept in the browser', async () => {
    window.localStorage.setItem(
      'vmgs.chart.signals.v1',
      JSON.stringify({ show: false, hidden: [43] }),
    );
    await start('two-open');
    expect(await screen.findByTestId('chart-signals-toggle')).not.toBeChecked();
    expect(card(43).getByRole('button', { name: 'Show on chart S-0043' })).toBeInTheDocument();
  });
});

describe('the style of the trade and the size of the position on a card', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('shows the warnings about the open risk and a bad day in full, next to the others, and the signal is still there', async () => {
    await start('many-open');
    await screen.findByTestId('signal-card-49');
    const open = card(49).getByTestId('signal-warning-OPEN_RISK');
    expect(open).toHaveTextContent(
      'Open risk is already 7.0R (the limit is 3.0R): this signal adds 1R more',
    );
    expect(card(49).getByTestId('signal-warning-DAILY_LOSS')).toHaveTextContent(
      "Today's result is -3.4R",
    );
    expect(card(49).getByTestId('signal-warning-UNVALIDATED_STRATEGY')).toHaveTextContent(
      'FORWARD-TEST',
    );
    expect(screen.getByTestId('open-count')).toHaveTextContent('8');
  });

  it('names the style with the longest time the trade may take, even when the card is folded', async () => {
    const user = userEvent.setup();
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    expect(card(42).getByTestId('signal-style')).toHaveTextContent('INTRADAY, up to 2 h');
    await user.click(card(42).getByRole('button', { name: 'Fold S-0042' }));
    expect(card(42).getByTestId('signal-style')).toBeVisible();
  });

  it('gives each target in dollars and in R', async () => {
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    expect(card(42).getByText(/\+6\.470 USD, 1\.0R/)).toBeInTheDocument();
    expect(card(42).getByText('+12.940 USD, 2.0R')).toBeInTheDocument();
  });

  it('sizes the position for a demo balance of 10,000 USD risking 0.5% until the owner says otherwise', async () => {
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    expect(card(42).getByTestId('position-size-account')).toHaveTextContent(
      'Position size for 10,000.00 USD, risking 0.5% (50.00 USD)',
    );
    // 50 USD / (6.47 x 100) = 0.077 lot, down to 0.07: the stop costs 7 oz x 6.47
    expect(card(42).getByTestId('position-size-lots')).toHaveTextContent(
      '0.07 lot · stop −45.29 USD · TP1 +45.29 USD · TP2 +90.58 USD',
    );
  });

  it('takes another balance and risk, sizes every card by them, and keeps them in the browser', async () => {
    const user = userEvent.setup();
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    await user.click(card(42).getByTestId('position-size-edit'));
    const balance = card(42).getByTestId('position-size-balance');
    await user.clear(balance);
    await user.type(balance, '50000');
    await user.tab();
    const risk = card(42).getByTestId('position-size-risk');
    await user.clear(risk);
    await user.type(risk, '1');
    await user.tab();
    // 500 USD / (6.47 x 100) = 0.77 lot
    await waitFor(() => {
      expect(card(42).getByTestId('position-size-lots')).toHaveTextContent('0.77 lot');
    });
    expect(card(43).getByTestId('position-size-account')).toHaveTextContent(
      'Position size for 50,000.00 USD, risking 1% (500.00 USD)',
    );
    expect(JSON.parse(window.localStorage.getItem('vmgs.risk.v1') ?? '{}')).toEqual({
      balanceUsd: 50_000,
      riskPct: 1,
    });
  });

  it('refuses a risk above the limit and goes back to the number it had', async () => {
    const user = userEvent.setup();
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    await user.click(card(42).getByTestId('position-size-edit'));
    const risk = card(42).getByTestId('position-size-risk');
    await user.clear(risk);
    await user.type(risk, '40');
    await user.tab();
    expect(card(42).getByTestId('position-size-account')).toHaveTextContent('risking 0.5%');
    expect(window.localStorage.getItem('vmgs.risk.v1')).toBeNull();
  });

  it('says so when even the smallest lot is more than the budget, and does not size it up', async () => {
    window.localStorage.setItem('vmgs.risk.v1', JSON.stringify({ balanceUsd: 1000, riskPct: 0.5 }));
    await start('two-open');
    await screen.findByTestId('signal-card-42');
    // 5 USD budget, and 0.01 lot loses 6.47 USD at this stop
    expect(card(42).getByTestId('position-size-lots')).toHaveTextContent(
      'Too wide for this account: even 0.01 lot would lose 6.47 USD at the stop, more than 5.00 USD.',
    );
  });
});
