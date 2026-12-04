import { expect, test, type Locator, type Page } from '@playwright/test';

import { logIn } from './helpers';

// Layout checks on the DOM: boxes are measured, no image is taken (05_UI_Spec section 9.1).
async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (rect === null) throw new Error('element has no box');
  return rect;
}

// The width of the text depends on the fonts of the machine: see VMGS_TEST_FONT in helpers.ts.

async function checkStatusBarRows(page: Page) {
  const bar = page.getByRole('region', { name: 'Market status' });
  const priceBox = await box(page.getByTestId('status-price'));
  const sessionBox = await box(page.getByTestId('status-session'));
  const logoutBox = await box(bar.getByRole('button', { name: 'Log out' }));
  const toggleBox = await box(bar.getByTestId('theme-toggle'));

  // Row 1 holds the price and its change, row 2 the chips (spread, feed, session ...) and the account controls: they share a row.
  expect(sessionBox.y).toBeGreaterThan(priceBox.y + priceBox.height - 4);
  expect(
    Math.abs(logoutBox.y + logoutBox.height / 2 - (sessionBox.y + sessionBox.height / 2)),
  ).toBeLessThan(24);
  expect(Math.abs(toggleBox.y - logoutBox.y)).toBeLessThan(16);
  return box(bar);
}

/** One line: the price, its change, the spread, the chips and the account controls all sit side by side. */
async function checkStatusBarOneLine(page: Page) {
  const bar = page.getByRole('region', { name: 'Market status' });
  const barBox = await box(bar);
  const items = [
    page.getByTestId('status-price'),
    page.getByTestId('status-change'),
    page.getByTestId('status-spread'),
    page.getByTestId('status-freshness'),
    page.getByTestId('status-session'),
    page.getByTestId('status-regime'),
    page.getByTestId('status-engine'),
    page.getByTestId('status-mode'),
    page.getByTestId('status-strategy'),
    bar.getByTestId('theme-toggle'),
    bar.getByRole('button', { name: 'Log out' }),
  ];
  const centres: number[] = [];
  let right = 0;
  for (const item of items) {
    const rect = await box(item);
    centres.push(rect.y + rect.height / 2);
    // nothing is cut off at the right edge of the bar
    right = Math.max(right, rect.x + rect.width);
  }
  const spread = Math.max(...centres) - Math.min(...centres);
  expect(spread, 'every item of the bar is on one line').toBeLessThan(26);
  expect(right).toBeLessThanOrEqual(barBox.x + barBox.width + 0.5);
  return barBox;
}

test.describe('desktop layout', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop only');

  test('the navigation rail is wide enough for its labels and the brand is on one line', async ({
    page,
  }) => {
    await logIn(page);
    const rail = await box(page.locator('.mantine-AppShell-navbar'));
    expect(rail.width).toBeGreaterThanOrEqual(196);
    expect(rail.width).toBeLessThanOrEqual(240);
    const brand = await box(page.locator('.brand').first());
    expect(brand.height).toBeLessThan(30);
    for (const name of ['Dashboard', 'Signals', 'Analytics', 'News', 'System']) {
      const link = await box(page.getByRole('link', { name, exact: true }));
      expect(link.width).toBeGreaterThan(rail.width - 40);
      expect(link.height).toBeLessThan(52);
    }
  });

  test('the status bar is one line on a wide window, and one line or two tidy rows on a 1440 one', async ({
    page,
  }) => {
    await logIn(page);
    // On 1440 the one line needs the narrower fonts (Segoe UI, SF); a wide font (the CI's) puts the chips in a second row.
    const first = await box(page.getByTestId('status-price'));
    const second = await box(page.getByTestId('status-session'));
    const oneLine = Math.abs(second.y - first.y) < 26;
    const bar = oneLine ? await checkStatusBarOneLine(page) : await checkStatusBarRows(page);
    expect(bar.height).toBeLessThan(oneLine ? 90 : 150);
    await page.setViewportSize({ width: 1920, height: 900 });
    expect((await checkStatusBarOneLine(page)).height).toBeLessThan(90);
    await page.setViewportSize({ width: 2200, height: 900 });
    expect((await checkStatusBarOneLine(page)).height).toBeLessThan(90);
  });

  test('stays tidy on a 1362 x 768 window and on a 1100 x 800 window (two rows when one line is too short)', async ({
    page,
  }) => {
    await logIn(page);
    for (const width of [1362, 1100]) {
      await page.setViewportSize({ width, height: 800 });
      expect((await checkStatusBarRows(page)).height).toBeLessThan(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    }
  });

  test('the content keeps a readable width on a very wide screen', async ({ page }) => {
    await logIn(page);
    await page.setViewportSize({ width: 2200, height: 1000 });
    const content = await box(page.locator('#page'));
    expect(content.width).toBeLessThanOrEqual(1400);
  });

  test('the labels of the status bar sit on one line and the values on one line under them', async ({
    page,
  }) => {
    await logIn(page);
    await page.setViewportSize({ width: 1920, height: 900 });
    const tops = await page
      .locator('.status-label')
      .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().top));
    expect(tops.length).toBe(9);
    expect(Math.max(...tops) - Math.min(...tops), 'the labels are level').toBeLessThan(1.5);
    // the price is taller (its bid and ask hang under it): its digits are what stands level with the other values
    const values = [
      page.locator('.px').first(),
      page.getByTestId('status-change'),
      page.getByTestId('status-spread'),
      page.getByTestId('status-freshness'),
      page.getByTestId('status-session'),
      page.getByTestId('status-regime'),
      page.getByTestId('status-engine'),
      page.getByTestId('status-mode'),
      page.getByTestId('status-strategy'),
      page.getByRole('region', { name: 'Market status' }).getByRole('button', { name: 'Log out' }),
    ];
    const middles: number[] = [];
    for (const value of values) {
      const rect = await box(value);
      middles.push(rect.y + rect.height / 2);
    }
    expect(Math.max(...middles) - Math.min(...middles), 'the values are level').toBeLessThan(5);

    // a chip (the spread and the feed too) is centred under its label, not left at the label's edge with its width hanging to the right
    const offsets = await page
      .locator('.status-stat:not(.status-stat-start)')
      .evaluateAll((stats) =>
        stats.map((stat) => {
          const label = stat.querySelector('.status-label')?.getBoundingClientRect();
          const value = stat.children[1]?.getBoundingClientRect();
          if (!label || !value) return Number.POSITIVE_INFINITY;
          return label.left + label.width / 2 - (value.left + value.width / 2);
        }),
      );
    expect(offsets.length).toBe(7);
    for (const offset of offsets) expect(Math.abs(offset)).toBeLessThan(1.5);
  });

  test('the hand shows over everything that can be clicked: checkboxes, radio buttons, chips and the menu button', async ({
    page,
  }) => {
    await logIn(page);
    const cursorOf = (locator: Locator) =>
      locator.first().evaluate((element) => getComputedStyle(element).cursor);
    expect(await cursorOf(page.getByTestId('chart-timeframe').locator('label'))).toBe('pointer');
    expect(await cursorOf(page.getByTestId('chart-overlays').locator('label'))).toBe('pointer');
    expect(await cursorOf(page.getByTestId('nav-toggle'))).toBe('pointer');
    await page.getByTestId('indicators-button').click();
    await expect(page.getByTestId('indicators-menu')).toBeVisible();
    expect(await cursorOf(page.getByTestId('indicators-menu').locator('label'))).toBe('pointer');
  });

  test('the menu closes to a rail of icons, the page gets wider, and the choice is kept after a reload', async ({
    page,
  }) => {
    await logIn(page);
    await page.setViewportSize({ width: 1920, height: 900 });
    const navbar = page.getByTestId('app-navbar');
    const rail = page.locator('.mantine-AppShell-navbar');
    const content = page.locator('#page');
    const openRail = await box(rail);
    const openContent = await box(content);
    expect(openRail.width).toBeGreaterThanOrEqual(196);

    await page.getByRole('button', { name: 'Collapse the menu' }).click();
    await expect(navbar).toHaveAttribute('data-collapsed', 'true');
    await expect.poll(async () => (await box(rail)).width).toBeLessThan(80);
    const closedRail = await box(rail);
    expect(closedRail.width).toBeGreaterThanOrEqual(56);
    // only the icons show, and each link is still named (screen readers, and the tooltip)
    for (const name of ['Dashboard', 'Signals', 'Analytics', 'News', 'System']) {
      const link = page.getByRole('link', { name, exact: true });
      await expect(link.locator('svg')).toBeVisible();
      await expect(link).toHaveAttribute('title', name);
      expect((await box(link)).width).toBeLessThanOrEqual(closedRail.width);
    }
    // the page uses the room: wider than with the menu open, still with a limit
    await expect
      .poll(async () => (await box(content)).width)
      .toBeGreaterThan(openContent.width + 150);
    expect((await box(content)).width).toBeLessThanOrEqual(1760);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // kept in this browser
    await page.reload();
    await expect(navbar).toHaveAttribute('data-collapsed', 'true');
    await page.getByRole('button', { name: 'Expand the menu' }).click();
    await expect(navbar).toHaveAttribute('data-collapsed', 'false');
    await expect.poll(async () => (await box(rail)).width).toBeGreaterThanOrEqual(196);
  });

  test('the status bar stays on top while the page scrolls', async ({ page }) => {
    await logIn(page);
    await page.setViewportSize({ width: 1440, height: 300 });
    await page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('#page');
      if (content) content.style.minHeight = '3000px';
      window.scrollTo(0, 600);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    const bar = await box(page.getByRole('region', { name: 'Market status' }));
    expect(bar.y).toBeGreaterThanOrEqual(-1);
    expect(bar.y).toBeLessThan(4);
  });

  test('the chips are not a keyboard stop on desktop (nothing scrolls)', async ({ page }) => {
    await logIn(page);
    await expect(page.getByRole('group', { name: 'Market details' })).not.toHaveAttribute(
      'tabindex',
      /.*/,
    );
  });
});

test.describe('phone layout', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone only');

  test('the status bar stays compact and the chips scroll inside their own box', async ({
    page,
  }) => {
    await logIn(page);
    const bar = await checkStatusBarRows(page);
    // a row for the price and its change and a row for the chips and the buttons (spread, feed and the rest scroll sideways),
    // also in a wide font
    expect(bar.height).toBeLessThan(200);

    const chips = page.getByRole('group', { name: 'Market details' });
    await expect(chips).toHaveAttribute('tabindex', '0');
    const scrolls = await chips.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(scrolls).toBe(true);
    const pageOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(pageOverflow).toBeLessThanOrEqual(0);
  });

  test('the bottom tabs have icons and stay inside the screen', async ({ page }) => {
    await logIn(page);
    const tabs = page.getByRole('navigation', { name: 'Main navigation, bottom tabs' });
    const tabsBox = await box(tabs);
    expect(tabsBox.x).toBeGreaterThanOrEqual(0);
    expect(tabsBox.x + tabsBox.width).toBeLessThanOrEqual(390.5);
    await expect(tabs.locator('svg')).toHaveCount(5);
  });
});

test.describe('the history and the detail fit the screen', () => {
  const screens = [
    { path: '/signals', ready: 'history-row-43' },
    { path: '/signals/00000000-0000-4000-8000-000000000028', ready: 'detail-header' },
    { path: '/signals/00000000-0000-4000-8000-000000000029', ready: 'detail-header' },
    { path: '/analytics', ready: 'news-impact' },
    { path: '/analytics?scope=BACKTEST_OOS', ready: 'news-impact' },
    { path: '/news', ready: 'news-past' },
    { path: '/news?tab=headlines', ready: 'news-headlines' },
    { path: '/news?tab=moves', ready: 'news-moves' },
    { path: '/system', ready: 'health-incidents' },
    { path: '/system?tab=storage', ready: 'storage-retention' },
    { path: '/system?tab=strategies', ready: 'strategy-row-pattern_breakout' },
    { path: '/system?tab=alerts', ready: 'alerts-market-moves' },
    { path: '/system?tab=display', ready: 'display-numbers' },
    { path: '/system?tab=security', ready: 'sessions-table' },
  ] as const;

  for (const { path, ready } of screens) {
    test(`${path} has no sideways scroll of the page`, async ({ page }) => {
      await logIn(page);
      await page.goto(path);
      await expect(page.getByTestId(ready)).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test('the table is wider than a phone and scrolls inside its own box', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone only');
    await logIn(page);
    await page.goto('/signals');
    await expect(page.getByTestId('history-row-43')).toBeVisible();
    const viewport = page.getByTestId('history-table').locator('.mantine-ScrollArea-viewport');
    expect(await viewport.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const pageOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(pageOverflow).toBeLessThanOrEqual(0);
  });

  test('the analytics tables and tabs are wider than a phone and scroll inside their own boxes', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone only');
    await logIn(page);
    await page.goto('/analytics');
    await expect(page.getByTestId('news-impact')).toBeVisible();
    for (const name of [
      'Monthly table, scrolls sideways',
      'News impact by topic, scrolls sideways',
      'Drift by strategy, scrolls sideways',
    ]) {
      const box = page.getByRole('region', { name });
      await expect(box).toHaveAttribute('tabindex', '0');
      expect(await box.evaluate((el) => el.scrollWidth > el.clientWidth), name).toBe(true);
    }
    const tabs = page.getByRole('tablist', { name: 'Split the results by' });
    expect(await tabs.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const pageOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(pageOverflow).toBeLessThanOrEqual(0);
  });

  test('the news and system tables and tabs are wider than a phone and scroll inside their own boxes', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone only');
    await logIn(page);
    const overflowOf = (page2: Page) =>
      page2.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    const scrollsInside = async (name: string) => {
      const scrollBox = page.getByRole('region', { name });
      await expect(scrollBox).toHaveAttribute('tabindex', '0');
      expect(await scrollBox.evaluate((el) => el.scrollWidth > el.clientWidth), name).toBe(true);
    };

    await page.goto('/news');
    await expect(page.getByTestId('news-past')).toBeVisible();
    await scrollsInside('Upcoming events, scrolls sideways');
    await scrollsInside('Released events, scrolls sideways');
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);

    await page.goto('/system');
    await expect(page.getByTestId('health-incidents')).toBeVisible();
    for (const name of [
      'Health checks, scrolls sideways',
      'Latency, scrolls sideways',
      'Feed incidents, scrolls sideways',
    ]) {
      await scrollsInside(name);
    }
    const tabs = page.getByRole('tablist', { name: 'System sections' });
    expect(await tabs.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);

    await page.goto('/system?tab=storage');
    await expect(page.getByTestId('storage-retention')).toBeVisible();
    await scrollsInside('Table sizes, scrolls sideways');
    await scrollsInside('Retention rules, scrolls sideways');
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);

    await page.goto('/system?tab=security');
    await expect(page.getByTestId('sessions-table')).toBeVisible();
    await scrollsInside('Active sessions, scrolls sideways');
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  });

  test('on a phone the filters of the news and the 2-step key stay inside the screen', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone only');
    await logIn(page);
    await page.goto('/news?tab=headlines');
    await expect(page.getByTestId('news-headlines')).toBeVisible();
    for (const name of ['Minimum impact', 'Topic']) {
      const input = page.getByRole('combobox', { name });
      await expect(input).toBeVisible();
      const rect = await input.boundingBox();
      expect((rect?.x ?? -1) + (rect?.width ?? 999)).toBeLessThanOrEqual(390.5);
    }
    await page.goto('/system?tab=security');
    await page.getByTestId('totp-setup').click();
    await expect(page.getByTestId('totp-setup-panel')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('on a phone the filters are folded and the chart of a trade starts closed; on a desktop both are open', async ({
    page,
    isMobile,
  }) => {
    await logIn(page);
    await page.goto('/signals');
    await expect(page.getByTestId('history-row-43')).toBeVisible();
    const fold = page.getByRole('button', { name: /^Filters/ });
    if (isMobile) {
      await expect(fold).toBeVisible();
      await expect(fold).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('combobox', { name: 'Result' })).toBeHidden();
    } else {
      await expect(fold).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: 'Result' })).toBeVisible();
    }
    await page.goto('/signals/00000000-0000-4000-8000-000000000028');
    await expect(page.getByTestId('detail-header')).toBeVisible();
    await expect(page.getByTestId('detail-chart')).toHaveCount(isMobile ? 0 : 1);
  });
});
