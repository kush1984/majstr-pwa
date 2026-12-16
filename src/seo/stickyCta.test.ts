import { describe, it, expect } from 'vitest';
import { FIRST_SCROLL_PX, stickyShown } from './stickyCta.ts';

describe('the phone sticky button', () => {
  it('waits for the first scroll', () => {
    expect(stickyShown(0, 800, [])).toBe(false);
    expect(stickyShown(FIRST_SCROLL_PX - 1, 800, [])).toBe(false);
    expect(stickyShown(FIRST_SCROLL_PX, 800, [])).toBe(true);
  });

  it('steps aside while any inline offer is on screen, and comes back once it is scrolled past', () => {
    expect(stickyShown(400, 800, [{ top: 500, bottom: 600 }])).toBe(false);
    expect(stickyShown(400, 800, [{ top: -300, bottom: -200 }, { top: 1200, bottom: 1300 }])).toBe(true);
  });
});
