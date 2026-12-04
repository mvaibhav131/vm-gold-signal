import { AppShell, Box, Group, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router';

import { useApi } from '../api/context';
import { useStreamBridge } from '../data/stream';
import { CollapseIcon, ExpandIcon } from '../icons';
import { FeedBanner } from './FeedBanner';
import { NAV_ENTRIES } from './nav';
import { readNavCollapsed, writeNavCollapsed } from './navPrefs';
import { StatusBar } from './StatusBar';

/** The menu on a wide screen: names and icons, or (closed) a rail of icons that leaves the page more room. */
const NAV_WIDTH_OPEN = { sm: 200, lg: 232 } as const;
const NAV_WIDTH_RAIL = 64;

/**
 * The frame of every private screen. Desktop: navigation rail on the left, which the owner can close to
 * icons only (kept in this browser). Phone: tab bar at the bottom. The status bar stays on top of the
 * content in both (05_UI_Spec section 2).
 */
export function AppLayout() {
  const api = useApi();
  useStreamBridge();
  const [collapsed, setCollapsed] = useState(readNavCollapsed);
  const toggleLabel = collapsed ? 'Expand the menu' : 'Collapse the menu';

  return (
    <AppShell
      navbar={{
        width: collapsed ? NAV_WIDTH_RAIL : NAV_WIDTH_OPEN,
        breakpoint: 'sm',
        collapsed: { mobile: true },
      }}
      footer={{ height: { base: 68, sm: 0 } }}
      padding="md"
    >
      <a className="skip-link" href="#page">
        Skip to content
      </a>

      <AppShell.Navbar
        p={collapsed ? 'xs' : 'md'}
        visibleFrom="sm"
        className="app-navbar"
        data-collapsed={collapsed ? 'true' : 'false'}
        data-testid="app-navbar"
      >
        <Stack gap="xl" h="100%" justify="space-between">
          <Stack gap="lg">
            {collapsed ? (
              <span className="brand brand-mark" aria-hidden="true">
                VM
              </span>
            ) : (
              <div className="brand-block">
                <span className="brand">VM Gold Signal</span>
                <span className="brand-caption">XAU/USD decision support</span>
              </div>
            )}
            <nav aria-label="Main navigation">
              <Stack gap={4}>
                {NAV_ENTRIES.map((entry) => (
                  <NavLink
                    key={entry.to}
                    to={entry.to}
                    end={entry.end ?? false}
                    className="nav-item"
                    title={collapsed ? entry.label : undefined}
                  >
                    <span className="nav-icon">{entry.icon}</span>
                    <span className="nav-label">{entry.label}</span>
                  </NavLink>
                ))}
              </Stack>
            </nav>
          </Stack>
          <Stack gap="sm">
            {api.kind === 'mock' && !collapsed && (
              <Text size="xs" c="dimmed">
                Preview mode: every number on screen is simulated.
              </Text>
            )}
            <button
              type="button"
              className="nav-item nav-toggle"
              aria-label={toggleLabel}
              title={toggleLabel}
              data-testid="nav-toggle"
              onClick={() => {
                const next = !collapsed;
                setCollapsed(next);
                writeNavCollapsed(next);
              }}
            >
              <span className="nav-icon">{collapsed ? <ExpandIcon /> : <CollapseIcon />}</span>
              <span className="nav-label">{collapsed ? 'Expand' : 'Collapse'}</span>
            </button>
          </Stack>
        </Stack>
      </AppShell.Navbar>

      <AppShell.Main>
        <StatusBar />
        <FeedBanner />
        <Box id="page" tabIndex={-1} className={collapsed ? 'page page-wide' : 'page'}>
          <Outlet />
        </Box>
      </AppShell.Main>

      <AppShell.Footer hiddenFrom="sm" p={4}>
        <nav aria-label="Main navigation, bottom tabs">
          <Group grow gap={2} wrap="nowrap">
            {NAV_ENTRIES.map((entry) => (
              <NavLink key={entry.to} to={entry.to} end={entry.end ?? false} className="tab-item">
                <span className="nav-icon">{entry.icon}</span>
                <span>{entry.label}</span>
              </NavLink>
            ))}
          </Group>
        </nav>
      </AppShell.Footer>
    </AppShell>
  );
}
