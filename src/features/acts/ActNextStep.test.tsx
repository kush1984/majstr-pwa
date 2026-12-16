import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/lib/i18n.ts';
import type { WorkActStatus } from '@/api/types.ts';

const track = vi.fn();
vi.mock('@/lib/posthog.ts', () => ({ track: (...a: unknown[]) => { track(...a); } }));

import { ActNextStep, DIIA_SIGN_URL } from './ActNextStep.tsx';

function renderStep(status?: WorkActStatus) {
  return render(
    <ActNextStep status={status} canSign={status !== 'SIGNED'} onShare={() => {}} onSign={() => {}} onPdf={() => {}} />,
  );
}

beforeEach(() => track.mockClear());

describe('ActNextStep — the КЕП hint (master only)', () => {
  it.each<WorkActStatus | undefined>([undefined, 'DRAFT', 'SENT', 'SIGNED', 'REJECTED'])(
    'sits beside the PDF on every status (%s), opening Diia in a new tab',
    (status) => {
      renderStep(status);
      const link = screen.getByRole('link', { name: /акт з КЕП для компанії/ });
      expect(link.getAttribute('href')).toBe(DIIA_SIGN_URL);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    },
  );

  it('counts the tap with no personal data', () => {
    renderStep('SIGNED');
    fireEvent.click(screen.getByRole('link', { name: /акт з КЕП для компанії/ }));
    expect(track).toHaveBeenCalledWith('act_kep_hint_click');
  });

  it('never claims a Majstr confirmation is a qualified signature', () => {
    renderStep('SENT');
    fireEvent.click(screen.getByRole('button', { name: 'Що таке акт з КЕП' }));
    const text = document.body.textContent ?? '';
    expect(text).toContain('фіксує, хто й коли прийняв роботу');
    expect(text).not.toMatch(/юридичн\w* сил/);
  });
});
