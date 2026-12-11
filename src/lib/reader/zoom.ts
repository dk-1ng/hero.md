import { ZOOM } from '../platform/prefs';

/** The zoom after one step up (1), one step down (-1) or a reset (0), within the limits. */
export function nextZoom(current: number, direction: 1 | -1 | 0): number {
  if (direction === 0) return 1;
  const stepped = Math.round((current + direction * ZOOM.step) / ZOOM.step) * ZOOM.step;
  // One decimal, so that 1.1 + 0.1 is 1.2 and not 1.2000000000000002.
  return Number(Math.min(ZOOM.max, Math.max(ZOOM.min, stepped)).toFixed(1));
}
