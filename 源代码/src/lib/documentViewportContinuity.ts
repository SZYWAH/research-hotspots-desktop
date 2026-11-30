/** Geometry fallback for observer notifications delayed by scrolling or shell reflow. */
export function documentViewportPages(viewport: HTMLElement, margin = 900): number[] {
  const bounds = viewport.getBoundingClientRect();
  if (viewport.clientHeight <= 0 || viewport.clientWidth <= 0) return [];
  return Array.from(viewport.querySelectorAll<HTMLElement>("[data-reader-page]"))
    .filter((page) => {
      const box = page.getBoundingClientRect();
      return box.height > 0 && box.bottom >= bounds.top - margin && box.top <= bounds.bottom + margin;
    })
    .map((page) => Number(page.dataset.readerPage))
    .filter((page) => Number.isInteger(page) && page > 0);
}

export function observeDocumentViewportPages(
  viewport: HTMLElement,
  update: (pages: number[]) => void,
): () => void {
  let disposed = false;
  let frame: number | undefined;
  const measure = () => {
    frame = undefined;
    if (!disposed) update(documentViewportPages(viewport));
  };
  const schedule = () => {
    if (!disposed && frame === undefined) frame = window.requestAnimationFrame(measure);
  };
  // One geometry pass/observer for the reader, not one scroll listener per page.
  const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
  resize?.observe(viewport);
  const pages = viewport.querySelector<HTMLElement>(".document-reader-pages");
  if (pages) resize?.observe(pages);
  viewport.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  measure();
  return () => {
    disposed = true;
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    resize?.disconnect();
    viewport.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
  };
}
