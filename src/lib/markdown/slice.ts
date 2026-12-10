/**
 * For long loops that cannot be split up: call the returned function after each
 * step. Once `budgetMs` has passed since the last yield it hands control back to
 * the event loop (so the window keeps painting and answering input) and resumes.
 */
export function createSlicer(budgetMs = 12): () => Promise<void> {
  let sliceStart = performance.now();
  return async () => {
    if (performance.now() - sliceStart < budgetMs) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    sliceStart = performance.now();
  };
}
