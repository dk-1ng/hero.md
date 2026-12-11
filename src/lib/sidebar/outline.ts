/**
 * The heading the reader is in: the last one, in document order, whose top has
 * reached the top of the view (`scrollTop`, moved down by `offset`). Null while
 * the view is above the first heading. Tops are measured from the top of the
 * scrolled content.
 */
export function activeHeadingId(
  headings: { id: string; top: number }[],
  scrollTop: number,
  offset = 0,
): string | null {
  const line = scrollTop + offset;
  let active: string | null = null;
  for (const heading of headings) {
    if (heading.top <= line) active = heading.id;
  }
  return active;
}
