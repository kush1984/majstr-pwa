import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/lib/i18n.ts';
import { PolySidesInput } from './PolySidesInput.tsx';
import type { PlaneDraft } from '@/lib/shapes.ts';
import { asButton } from '@/test/dom.ts';

const draft = (mode: string, values: Record<string, string> = {}): PlaneDraft => ({ shape: 'poly', mode, values });

describe('PolySidesInput — the room walked side by side', () => {
  it('a row per side: its arrow chosen, its length typed', () => {
    const onChange = vi.fn();
    render(<PolySidesInput draft={draft('RDLU', { s1: '4' })} unit="M" onChange={onChange} />);

    expect(screen.getAllByRole('radiogroup')).toHaveLength(4);
    expect(screen.getAllByRole('radio', { name: 'Праворуч' })[0].getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getAllByRole('radio', { name: 'Вниз' })[0]);
    expect(onChange).toHaveBeenLastCalledWith(draft('DDLU', { s1: '4' }));

    fireEvent.change(screen.getByLabelText('Довжина сторони 2'), { target: { value: '2,68' } });
    expect(onChange).toHaveBeenLastCalledWith(draft('RDLU', { s1: '4', s2: '2,68' }));
  });

  it('a new side turns clockwise from the last one', () => {
    const onChange = vi.fn();
    render(<PolySidesInput draft={draft('RDLU')} unit="M" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Сторона' }));
    expect(onChange).toHaveBeenLastCalledWith(draft('RDLUR'));
  });

  it('removing a side renumbers the lengths after it, and four sides are the floor', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <PolySidesInput draft={draft('RDLDLU', { s1: '4', s2: '2', s3: '1', s4: '1', s5: '3', s6: '3' })} unit="M" onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Прибрати сторону 3' }));
    expect(onChange).toHaveBeenLastCalledWith(draft('RDDLU', { s1: '4', s2: '2', s3: '1', s4: '3', s5: '3' }));

    rerender(<PolySidesInput draft={draft('RDLU')} unit="M" onChange={onChange} />);
    expect(asButton(screen.getByRole('button', { name: 'Прибрати сторону 1' })).disabled).toBe(true);
  });
});
