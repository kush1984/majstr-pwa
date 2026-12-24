import { describe, it, expect, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import '@/lib/i18n.ts';
import { ToastViewport } from './Toast.tsx';
import { toast } from '@/hooks/useToast.ts';
import { setBottomBarHeight } from '@/lib/bottomBar.ts';

/** A toast never covers the assistant's bottom button: on a phone it sits above the bar (owner, 2026-12-24). */
describe('ToastViewport above a bottom action bar', () => {
  afterEach(() => {
    act(() => setBottomBarHeight(0));
  });

  it('with a bar of 90 px the toasts stand 12 px above it', () => {
    render(<ToastViewport />);
    act(() => {
      setBottomBarHeight(90);
      toast.success('Запамʼятав');
    });
    const viewport = screen.getByTestId('toast-viewport');
    expect(viewport.dataset.placement).toBe('above-bar');
    expect(viewport.style.getPropertyValue('--toast-bottom')).toBe('102px');
    expect(viewport.className).toContain('bottom-[var(--toast-bottom)]');
  });

  it('no bar: the usual place at the bottom', () => {
    render(<ToastViewport />);
    act(() => {
      toast.success('Збережено');
    });
    const viewport = screen.getByTestId('toast-viewport');
    expect(viewport.dataset.placement).toBe('bottom');
    expect(viewport.className).toContain('bottom-4');
  });
});
