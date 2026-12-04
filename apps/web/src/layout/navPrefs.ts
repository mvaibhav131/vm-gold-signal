import { readStored, writeStored } from '../dashboard/chart/chartPrefs';

/** Where the choice of the menu (a rail of icons, or icons with their names) is kept in this browser. */
export const NAV_COLLAPSED_KEY = 'vmgs.nav.collapsed.v1';

/** The menu starts open: only an owner who closed it finds it closed. */
export function readNavCollapsed(): boolean {
  return readStored(NAV_COLLAPSED_KEY) === 'true';
}

export function writeNavCollapsed(collapsed: boolean): void {
  writeStored(NAV_COLLAPSED_KEY, collapsed ? 'true' : 'false');
}
