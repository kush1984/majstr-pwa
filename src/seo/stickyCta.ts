/**
 * The sign-up bar pinned to the bottom of a phone on every public page (iteration-public-pages): it shows
 * after the first scroll and steps aside while an inline offer is on screen (`[data-cta]` — the buttons under
 * the intro, under a table, under a result, the final block), so one screen never shows the same offer twice.
 * On a wide screen the stylesheet keeps it hidden whatever this says (≤ 640 px only), and while it shows the
 * page is padded by its height, so it never covers the last lines.
 */

/** Past this much scrolling he is reading, not landing. */
export const FIRST_SCROLL_PX = 64;

export function stickyShown(scrollY: number, viewport: number, inline: { top: number; bottom: number }[]): boolean {
  if (scrollY < FIRST_SCROLL_PX) return false;
  return !inline.some((r) => r.top < viewport && r.bottom > 0);
}

export function installStickyCta(): void {
  const bar = document.querySelector<HTMLElement>('[data-sticky-cta]');
  if (!bar) return;
  let queued = false;
  const update = () => {
    queued = false;
    const inline = [...document.querySelectorAll<HTMLElement>('[data-cta]')]
      .filter((el) => !el.hidden && el.offsetParent !== null)
      .map((el) => el.getBoundingClientRect());
    const shown = stickyShown(window.scrollY, window.innerHeight, inline);
    bar.hidden = !shown;
    document.body.classList.toggle('seo-with-sticky', shown);
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  update();
}
