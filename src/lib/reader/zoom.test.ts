import { describe, expect, test } from 'vitest';
import { nextZoom } from './zoom';

describe('nextZoom', () => {
  test('steps by one tenth without drift', () => {
    expect(nextZoom(1.1, 1)).toBe(1.2);
    expect(nextZoom(1, -1)).toBe(0.9);
  });
  test('stops at the limits', () => {
    expect(nextZoom(3, 1)).toBe(3);
    expect(nextZoom(0.5, -1)).toBe(0.5);
  });
  test('zero goes back to 1', () => expect(nextZoom(2.3, 0)).toBe(1));
});
