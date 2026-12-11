import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const css = readFileSync('src/lib/theme/content.css', 'utf8');

/** The declarations of the rule written with exactly this selector. */
function declarations(selector: string): Map<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const pairs = body
    .split(';')
    .map((d) => d.split(':').map((part) => part.trim()))
    .filter(([name, value]) => name && value);
  return new Map(pairs.map(([name, ...value]) => [name, value.join(':')]));
}

test('the copy button takes no room beside the code, so a block that fits never scrolls', () => {
  const width = declarations('.md-content .copy-button').get('width');
  const button = declarations('.md-content pre:has(> code) > .copy-button');
  // The code grows to fill the row: whatever the button's margins leave over
  // (width plus margins), the code becomes that much wider than the block.
  expect(button.has('margin')).toBe(false);
  expect(button.get('margin-left')).toBe(`calc(-1 * ${width})`);
  expect(button.get('margin-right') ?? '0').toBe('0');
});
