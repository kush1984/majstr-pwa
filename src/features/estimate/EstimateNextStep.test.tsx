import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/lib/i18n.ts';
import { EstimateNextStep, FillQuantitiesHint } from './EstimateNextStep.tsx';
import type { EstimateStatus } from '@/api/types.ts';

const push = vi.hoisted(() => ({
  state: { permission: 'unsupported', isSubscribed: false, isReady: true, isBusy: false },
  enable: vi.fn(() => Promise.resolve({ ok: true })),
}));
vi.mock('@/hooks/usePush.ts', () => ({
  usePush: () => ({ ...push.state, enable: push.enable, disable: vi.fn() }),
}));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const onShare = vi.fn();
const onCreateAct = vi.fn();
const onMaterials = vi.fn();
const onPdf = vi.fn();

function setup(status: EstimateStatus, signedAt?: string | null, showMaterials = true) {
  return render(
    <EstimateNextStep
      status={status}
      signedAt={signedAt}
      onShare={onShare}
      onCreateAct={onCreateAct}
      onMaterials={onMaterials}
      showMaterials={showMaterials}
      onPdf={onPdf}
    />,
  );
}

/** The one loud button in the block — the whole design rests on there being exactly one. */
function primary() {
  return screen.getByRole('button', { name: /Надіслати клієнту|Показати посилання|Створити акт/ });
}

describe('EstimateNextStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    push.state = { permission: 'unsupported', isSubscribed: false, isReady: true, isBusy: false };
  });

  it('SENT offers to notify the master of the signature, and switches it on in one tap', () => {
    // Master feedback: with several objects he kept opening estimates to see whether one was signed.
    push.state = { ...push.state, permission: 'default' };
    setup('SENT');
    fireEvent.click(screen.getByRole('button', { name: /Сповістити, коли клієнт підпише/ }));
    expect(push.enable).toHaveBeenCalled();
  });

  it('the offer is gone once this device is subscribed, and never shows on a draft or a signed one', () => {
    push.state = { ...push.state, permission: 'granted', isSubscribed: true };
    setup('SENT');
    expect(screen.queryByText(/Сповістити, коли клієнт підпише/)).toBeNull();

    push.state = { ...push.state, isSubscribed: false };
    setup('DRAFT');
    setup('SIGNED', '2026-11-11');
    expect(screen.queryByText(/Сповістити, коли клієнт підпише/)).toBeNull();
  });

  it('DRAFT asks whether the estimate is ready and sends it', () => {
    setup('DRAFT');
    expect(screen.getByText('Кошторис готовий?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Надіслати клієнту/ }));
    expect(onShare).toHaveBeenCalled();
  });

  it('SENT waits for the signature and offers the LINK, not a second letter', () => {
    setup('SENT');
    expect(screen.getByText(/Чекаємо підпису/)).toBeTruthy();
    // The reminder was dropped deliberately (there is no reminder flow, and re-sending the same
    // email is not one) — if it ever comes back this assertion is where the decision is recorded.
    expect(screen.queryByRole('button', { name: /Нагадати/ })).toBeFalsy();
    fireEvent.click(screen.getByRole('button', { name: /Показати посилання/ }));
    expect(onShare).toHaveBeenCalled();
  });

  it('SIGNED shows the signing date and leads to the act', () => {
    setup('SIGNED', '2026-09-03T10:15:00Z');
    expect(screen.getByText(/Підписано/)).toBeTruthy();
    expect(screen.getByText(/03\.09\.2026|3 вер/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Створити акт/ }));
    expect(onCreateAct).toHaveBeenCalled();
  });

  it('SIGNED offers «Закрити позиції» beside «Створити акт», the same size (V236)', () => {
    const onClosePositions = vi.fn();
    render(
      <EstimateNextStep status="SIGNED" signedAt="2026-09-03T10:15:00Z" onShare={onShare}
        onCreateAct={onCreateAct} onClosePositions={onClosePositions} onMaterials={onMaterials}
        showMaterials onPdf={onPdf} />,
    );
    const close = screen.getByRole('button', { name: /Закрити позиції/ });
    const act = screen.getByRole('button', { name: /Створити акт/ });
    expect(close.parentElement).toBe(act.parentElement);
    fireEvent.click(close);
    expect(onClosePositions).toHaveBeenCalled();
  });

  /**
   * «Матеріали за чеками до акта № 7» is signed too, but its lines were accepted by the act that made
   * it and the server refuses to close them again — «Створити акт» there led to a dead end.
   */
  it('an estimate made BY an act offers no act of its own, and says why', () => {
    render(
      <EstimateNextStep status="SIGNED" signedAt="2026-10-19T10:00:00Z" onShare={onShare}
        onMaterials={onMaterials} showMaterials={false} onPdf={onPdf} />,
    );
    expect(screen.queryByRole('button', { name: /Створити акт/ })).toBeNull();
    expect(screen.getByText(/вже прийняті актом/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /PDF/ })).toBeTruthy();
  });

  it('SIGNED without a date still renders a heading', () => {
    setup('SIGNED', null);
    expect(screen.getByText('Кошторис підписано')).toBeTruthy();
  });

  it('REJECTED renders as DRAFT — the status is unreachable, so it gets no screen of its own', () => {
    setup('REJECTED');
    expect(screen.getByText('Кошторис готовий?')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Надіслати клієнту/ })).toBeTruthy();
  });

  it.each<EstimateStatus>(['DRAFT', 'SENT', 'SIGNED', 'REJECTED'])(
    '%s offers exactly one primary action plus the two quiet ones',
    (status) => {
      setup(status);
      expect(primary()).toBeTruthy();
      expect(screen.getByRole('button', { name: /Матеріали до закупівлі/ })).toBeTruthy();
      expect(screen.getByRole('button', { name: /Зберегти PDF/ })).toBeTruthy();
      // Four buttons total: one primary + materials + PDF is three; a fourth means a second loud
      // action crept in and the block no longer answers its own heading.
      expect(screen.getAllByRole('button')).toHaveLength(3);
    },
  );

  // ~95 % of masters are on a phone, and this block is the last thing they touch on the screen.
  // jsdom computes no layout, so the floor is asserted where it is actually declared — the class.
  it('every action clears the tap-target floor and stretches full width', () => {
    setup('DRAFT');
    const [main, ...rows] = screen.getAllByRole('button');
    expect(main.className).toContain('min-h-[48px]');
    expect(main.className).toContain('w-full');
    rows.forEach((r) => {
      expect(r.className).toContain('min-h-[44px]');
      expect(r.className).toContain('w-full');
    });
  });

  it('drops the materials row entirely when nothing can be calculated (V129)', () => {
    setup('DRAFT', null, false);

    // Absent, not disabled — a greyed row on a trade we have no norms for is the confusion the
    // master asked us to remove, not a smaller version of it.
    expect(screen.queryByRole('button', { name: /Матеріали до закупівлі/ })).toBeFalsy();
    expect(screen.getByRole('button', { name: /Зберегти PDF/ })).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('the secondary rows reach the shopping list and the PDF', () => {
    setup('DRAFT');
    fireEvent.click(screen.getByRole('button', { name: /Матеріали до закупівлі/ }));
    expect(onMaterials).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Зберегти PDF/ }));
    expect(onPdf).toHaveBeenCalled();
  });
});

/**
 * A DRAFT that still sums to 0 ₴ asks for the quantities instead of offering «Надіслати» (review
 * P1-5): sending a zero estimate was the first thing a new master did, and the client got nothing.
 */
describe('FillQuantitiesHint', () => {
  it('names how many positions still need a quantity and takes the master to the first one', () => {
    const onGo = vi.fn();
    render(<FillQuantitiesHint count={3} onGo={onGo} />);

    expect(screen.getByText('Заповніть кількість у 3 позиціях')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Надіслати/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'До першої такої позиції' }));
    expect(onGo).toHaveBeenCalledOnce();
  });
});

describe('EstimateNextStep — before it leaves (iteration-first-experience)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says how many lines have no quantity, but never on a signed estimate', () => {
    const { unmount } = render(<EstimateNextStep status="DRAFT" onShare={onShare} onMaterials={onMaterials}
      showMaterials={false} onPdf={onPdf} zeroCount={3} />);
    expect(screen.getByTestId('estimate-zero-lines').textContent).toBe('3 позиції без кількості');
    unmount();

    render(<EstimateNextStep status="SIGNED" onShare={onShare} onMaterials={onMaterials}
      showMaterials={false} onPdf={onPdf} zeroCount={3} />);
    expect(screen.queryByTestId('estimate-zero-lines')).toBeNull();
  });

  it('carries no client preview — that lives in the share sheet', () => {
    render(<EstimateNextStep status="DRAFT" onShare={onShare} onMaterials={onMaterials}
      showMaterials={false} onPdf={onPdf} />);
    expect(screen.queryByRole('button', { name: /Подивитися, як побачить клієнт/ })).toBeNull();
  });
});
