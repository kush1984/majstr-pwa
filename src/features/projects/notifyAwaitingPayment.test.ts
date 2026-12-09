import { describe, it, expect, vi } from 'vitest';
import '@/lib/i18n.ts';
import { notifyAwaitingPayment } from './useProjects.ts';
import { toast } from '@/hooks/useToast.ts';
import type { ProjectResponse } from '@/api/types.ts';

vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

describe('notifyAwaitingPayment (V238)', () => {
  it('a completion that landed in «Очікує оплату» says so, with the sum', () => {
    notifyAwaitingPayment({ status: 'AWAITING_PAYMENT', clientOwes: 4500 } as ProjectResponse);
    const text = vi.mocked(toast.info).mock.calls[0][0].replace(/\s+/g, ' ');
    expect(text).toMatch(/клієнт ще винен 4 500/);
    expect(text).toMatch(/закриється сам/);
  });

  it('a real completion says nothing here', () => {
    vi.mocked(toast.info).mockClear();
    notifyAwaitingPayment({ status: 'COMPLETED' } as ProjectResponse);
    notifyAwaitingPayment(undefined);
    expect(toast.info).not.toHaveBeenCalled();
  });
});
