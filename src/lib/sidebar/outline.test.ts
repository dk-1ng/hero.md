import { describe, expect, test } from 'vitest';
import { activeHeadingId } from './outline';

const headings = [
  { id: 'intro', top: 100 },
  { id: 'usage', top: 600 },
  { id: 'faq', top: 1400 },
];

describe('activeHeadingId', () => {
  test('is null before the first heading', () => {
    expect(activeHeadingId(headings, 0)).toBeNull();
    expect(activeHeadingId(headings, 99)).toBeNull();
  });

  test('between two headings it is the earlier one', () => {
    expect(activeHeadingId(headings, 100)).toBe('intro');
    expect(activeHeadingId(headings, 599)).toBe('intro');
    expect(activeHeadingId(headings, 600)).toBe('usage');
  });

  test('at the end it is the last one', () => {
    expect(activeHeadingId(headings, 5000)).toBe('faq');
  });

  test('the offset counts a heading just below the top as reached', () => {
    expect(activeHeadingId(headings, 90, 10)).toBe('intro');
    expect(activeHeadingId(headings, 89, 10)).toBeNull();
  });

  test('is null without headings', () => {
    expect(activeHeadingId([], 500)).toBeNull();
  });
});
