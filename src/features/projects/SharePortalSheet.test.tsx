import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { SharePortalSheet } from './SharePortalSheet.tsx';
import { portalApi, economyPortalApi, estimateShareApi } from '@/api/portal.ts';
import type { PortalStateResponse, ProjectResponse } from '@/api/types.ts';
import { asInput } from '@/test/dom.ts';
import { isHandheld } from '@/lib/deviceInput.ts';
import { senderSheetStore } from '@/features/sender/senderGate.ts';
import { trialOfferStore } from '@/features/email/trialOffer.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';

vi.mock('@/api/portal.ts', () => ({
  portalApi: {
    state: vi.fn(), update: vi.fn(), sendEmail: vi.fn(), markSent: vi.fn().mockResolvedValue(undefined), preview: vi.fn(),
    setSummaryAtBottom: vi.fn().mockResolvedValue({}),
  },
  economyPortalApi: { state: vi.fn(), update: vi.fn(), sendEmail: vi.fn(), revoke: vi.fn() },
  estimateShareApi: { create: vi.fn(), sendEmail: vi.fn(), markSent: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('@/lib/deviceInput.ts', () => ({ isHandheld: vi.fn(() => false) }));
vi.mock('@/lib/outbox/outbox.ts', () => ({ flushOutbox: vi.fn().mockResolvedValue(undefined) }));
// «Надіслати листом» asks the server whether the email is verified — the one button that does.
const emailVerified = vi.fn(() => Promise.resolve(true));
vi.mock('@/features/email/useEmailGate.ts', () => ({ useEmailGate: () => emailVerified }));
vi.mock('@/features/clients/useClients.ts', () => ({
  useClient: () => ({ data: { id: 'c1', fullName: 'Клієнт', phone: '+380', email: 'client@x.ua' } }),
  useCreateClient: () => ({ isPending: false }),
  useUpdateClient: () => ({ isPending: false }),
}));
vi.mock('@/features/projects/useProjects.ts', () => ({
  PROJECTS_KEY: ['projects'],
  useUpdateProject: () => ({ isPending: false }),
}));
vi.mock('@/features/clients/ClientPicker.tsx', () => ({
  ClientPicker: () => null,
  clientDraftError: () => null,
  resolveClientId: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isHandheld).mockReturnValue(false);
  emailVerified.mockImplementation(() => Promise.resolve(true));
  trialOfferStore.clear();
});

const project = {
  id: 'p1', name: 'Квартира', address: 'вул. Тестова 1', clientId: 'c1',
} as ProjectResponse;

// Non-SIGNED estimates — the shape the SIGNATURE (mode: 'portal') picker filters to.
const state: PortalStateResponse = {
  url: 'https://majstr.pro/portal/index.html?p=tok',
  estimates: [
    { id: 'e1', name: 'Економ', status: 'SENT', createdAt: '2026-07-01T00:00:00Z', visible: true },
    { id: 'e2', name: 'Преміум', status: 'DRAFT', createdAt: '2026-07-02T00:00:00Z', visible: false },
  ],
  paymentsVisible: false,
};

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

/** Object-level share — the master picks a set onto the OBJECT's portal link. */
function renderSheet(mode: 'portal' | 'economy' = 'portal') {
  render(
    <SharePortalSheet open onClose={() => {}} project={project} mode={mode} />,
    { wrapper: wrapper() },
  );
}

/** Single-estimate share — mints that ESTIMATE's own link, object portal untouched. */
function renderSingle(estimateId: string, onClose: () => void = () => {}) {
  render(
    <SharePortalSheet open onClose={onClose} project={project} singleEstimateId={estimateId} />,
    { wrapper: wrapper() },
  );
}

/** The estimate picker's and the payments toggle's boxes — the summary-placement box is its own (V202). */
const pickerBoxes = () =>
  screen.queryAllByRole('checkbox').filter((b) => !/Зведення сум/.test(b.closest('label')?.textContent ?? ''));

const shareLink = {
  id: 'l1', token: 'tok-e2', url: 'https://majstr.pro/portal/index.html?t=tok-e2',
  createdAt: '2026-07-02T00:00:00Z', expiresAt: null, revoked: false,
};

describe("SharePortalSheet — mode: 'portal' (Кошторис tab)", () => {
  it('seeds the checkboxes from the server visibility state, with no payments toggle', async () => {
    vi.mocked(portalApi.state).mockResolvedValue(state);
    renderSheet();

    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());
    const boxes = pickerBoxes();
    // Two estimate checkboxes only — SIGNATURE never has a payments card.
    expect(boxes.map((b) => asInput(b).checked)).toEqual([true, false]);
    expect(screen.queryByText('Показувати платежі клієнту')).toBeNull();
  });

  it('previews exactly the ticked set — and publishes nothing', async () => {
    vi.mocked(portalApi.state).mockResolvedValue(state);
    vi.mocked(portalApi.preview).mockResolvedValue({
      url: 'https://api.majstr.test/portal/index.html?vp=pass', expiresAt: '2026-11-09T12:10:00Z',
    });
    const tab = { opener: 'app', closed: false, location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(ME_QUERY_KEY, aUser({ fullName: 'Іван Майстер' }));
    render(
      <QueryClientProvider client={qc}>
        <SharePortalSheet open onClose={() => {}} project={project} mode="portal" />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('Преміум')).toBeTruthy());
    fireEvent.click(pickerBoxes()[1]);

    fireEvent.click(screen.getByRole('button', { name: /Подивитися, як побачить клієнт/ }));

    await waitFor(() => expect(tab.location.href).toBe('https://api.majstr.test/portal/index.html?vp=pass'));
    expect(portalApi.preview).toHaveBeenCalledWith('p1', ['e1', 'e2']);
    expect(portalApi.update).not.toHaveBeenCalled();
    expect(portalApi.markSent).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("a copied link is an `estimate_sent` for GTM, next to PostHog's estimate_shared (iteration-gtm-events)", async () => {
    vi.mocked(portalApi.state).mockResolvedValue(state);
    vi.mocked(portalApi.update).mockResolvedValue(state);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const win = window as unknown as { dataLayer?: unknown[] };
    win.dataLayer = [];
    try {
      renderSheet();
      await waitFor(() => expect(screen.getByText('Преміум')).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

      await waitFor(() => expect(win.dataLayer).toEqual([{ event: 'estimate_sent' }]));
    } finally {
      delete win.dataLayer;
    }
  });

  it('publishes exactly the ticked set before copying the link, via the SIGNATURE endpoint', async () => {
    vi.mocked(portalApi.state).mockResolvedValue(state);
    vi.mocked(portalApi.update).mockResolvedValue(state);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSheet();
    await waitFor(() => expect(screen.getByText('Преміум')).toBeTruthy());

    // Tick «Преміум» in addition to the already-visible «Економ».
    fireEvent.click(pickerBoxes()[1]);
    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(portalApi.update).toHaveBeenCalled());
    const ids = vi.mocked(portalApi.update).mock.calls[0][1];
    expect([...ids].sort()).toEqual(['e1', 'e2']);
    expect(economyPortalApi.update).not.toHaveBeenCalled();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(state.url);
  });

  it("shared from one estimate: mints that estimate's own link, object portal never even read", async () => {
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    renderSingle('e2');

    expect(await screen.findByDisplayValue(shareLink.url)).toBeTruthy();
    expect(estimateShareApi.create).toHaveBeenCalledWith('e2');
    // No picker — and no set to seed one from, so the object's portal state isn't fetched at all.
    expect(pickerBoxes()).toEqual([]);
    expect(portalApi.state).not.toHaveBeenCalled();
    expect(economyPortalApi.state).not.toHaveBeenCalled();
    expect(screen.queryByText(/клієнт побачить лише його/)).toBeNull();
    expect(screen.queryByText(/Оберіть кошториси/)).toBeNull();
  });

  it('shared from one estimate: copying publishes nothing onto the object link', async () => {
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSingle('e2');
    await screen.findByDisplayValue(shareLink.url);

    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(shareLink.url));
    // The whole point of the separate link: what the object's portal shows is left alone.
    expect(portalApi.update).not.toHaveBeenCalled();
    expect(economyPortalApi.update).not.toHaveBeenCalled();
  });

  it('shared from one estimate: «Подивитися, як побачить клієнт» is there, and marks nothing sent', async () => {
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    const onPreview = vi.fn();
    render(
      <SharePortalSheet open onClose={() => {}} project={project}
        singleEstimateId="e2" onPreview={onPreview} />,
      { wrapper: wrapper() },
    );
    await screen.findByDisplayValue(shareLink.url);

    fireEvent.click(screen.getByRole('button', { name: /Подивитися, як побачить клієнт/ }));

    expect(onPreview).toHaveBeenCalledOnce();
    expect(estimateShareApi.markSent).not.toHaveBeenCalled();
    expect(screen.getByText('Клієнт побачить суми за роботами й матеріалами та загальну суму під позиціями.')).toBeTruthy();
  });

  it("shared from one estimate: email goes out on the estimate's link, not the object's", async () => {
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    vi.mocked(estimateShareApi.sendEmail).mockResolvedValue(shareLink);
    renderSingle('e2');
    await screen.findByDisplayValue(shareLink.url);

    fireEvent.click(screen.getByRole('button', { name: /Надіслати на/ }));

    await waitFor(() => expect(estimateShareApi.sendEmail).toHaveBeenCalledWith('e2'));
    expect(portalApi.sendEmail).not.toHaveBeenCalled();
    expect(portalApi.update).not.toHaveBeenCalled();
  });

  /** Share without verification (2026-11-09): copying needs no verified email, the letter does. */
  it('an unverified contractor copies the link without the verify modal, then is offered the trial', async () => {
    emailVerified.mockImplementation(() => Promise.resolve(false));
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSingle('e2');
    await screen.findByDisplayValue(shareLink.url);

    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(estimateShareApi.markSent).toHaveBeenCalledWith('e2'));
    expect(screen.queryByRole('dialog', { name: 'Підтвердіть email' })).toBeNull();
    expect(emailVerified).not.toHaveBeenCalled();
    expect(trialOfferStore.pending()).toBe(true);
  });

  it('«надіслати листом» asks to verify OVER the sheet, and «Пізніше» returns to the link', async () => {
    emailVerified.mockImplementation(() => Promise.resolve(false));
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    const onClose = vi.fn();
    renderSingle('e2', onClose);
    await screen.findByDisplayValue(shareLink.url);

    fireEvent.click(screen.getByRole('button', { name: /Надіслати на/ }));

    const verify = await screen.findByRole('dialog', { name: 'Підтвердіть email' });
    expect(estimateShareApi.sendEmail).not.toHaveBeenCalled();
    // The share sheet is still there under it — closing it here is what made him start over.
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(verify).getByRole('button', { name: 'Пізніше' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Підтвердіть email' })).toBeNull());
    expect(screen.getByDisplayValue(shareLink.url)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Копіювати посилання/ })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a 403 EMAIL_NOT_VERIFIED from the server still lands in the verify modal', async () => {
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    vi.mocked(estimateShareApi.sendEmail).mockRejectedValue({
      isAxiosError: true,
      response: { status: 403, data: { status: 403, code: 'EMAIL_NOT_VERIFIED', message: 'x' } },
    });
    const onClose = vi.fn();
    renderSingle('e2', onClose);
    await screen.findByDisplayValue(shareLink.url);

    fireEvent.click(screen.getByRole('button', { name: /Надіслати на/ }));

    expect(await screen.findByRole('dialog', { name: 'Підтвердіть email' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  /** V190: SENDER_NAME_REQUIRED is a 403 too, and must not read as «only on PRO». */
  it('a missing name asks for it instead of claiming the portal is PRO-only', async () => {
    vi.mocked(estimateShareApi.create).mockRejectedValue({
      isAxiosError: true,
      response: { status: 403, data: { status: 403, code: 'SENDER_NAME_REQUIRED', message: 'x' } },
    });
    const ask = vi.spyOn(senderSheetStore, 'request').mockResolvedValue(true);
    renderSingle('e2');

    await waitFor(() => expect(ask).toHaveBeenCalled());
    expect(screen.queryByText(/PRO/)).toBeNull();
    ask.mockRestore();
  });

  it('unticking everything offers "hide all" instead of copy', async () => {
    vi.mocked(portalApi.state).mockResolvedValue(state);
    vi.mocked(portalApi.update).mockResolvedValue({ ...state, estimates: [] });
    renderSheet();
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());

    fireEvent.click(pickerBoxes()[0]); // untick the only visible one
    const hideBtn = await screen.findByRole('button', { name: /Прибрати все/ });
    fireEvent.click(hideBtn);

    await waitFor(() => expect(portalApi.update).toHaveBeenCalledWith('p1', []));
  });

  it('shows only non-SIGNED estimates — a SIGNED one that moved to Економіка is excluded', async () => {
    vi.mocked(portalApi.state).mockResolvedValue({
      ...state,
      estimates: [
        { id: 'e1', name: 'Економ', status: 'SENT', createdAt: '2026-07-01T00:00:00Z', visible: true },
        { id: 'e2', name: 'Преміум', status: 'SIGNED', createdAt: '2026-07-02T00:00:00Z', visible: true },
      ],
    });
    renderSheet();

    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());
    expect(screen.queryByText('Преміум')).toBeNull(); // signed — moved to Економіка, not shown here
    // Payments visibility is a signed-contract concern — not offered from this picker.
    expect(screen.queryByText('Показувати платежі клієнту')).toBeNull();
  });

  it('a SIGNED estimate already published from elsewhere stays published, just not shown', async () => {
    vi.mocked(portalApi.state).mockResolvedValue({
      ...state,
      estimates: [
        { id: 'e1', name: 'Економ', status: 'SENT', createdAt: '2026-07-01T00:00:00Z', visible: true },
        { id: 'e2', name: 'Преміум', status: 'SIGNED', createdAt: '2026-07-02T00:00:00Z', visible: true },
      ],
      url: null, // no live link yet, so the copy has to publish
    });
    vi.mocked(portalApi.update).mockResolvedValue(state);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSheet();
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(portalApi.update).toHaveBeenCalled());
    const ids = vi.mocked(portalApi.update).mock.calls[0][1];
    expect([...ids].sort()).toEqual(['e1', 'e2']);
  });

  it('collapses to just the neutral message when everything is already signed — no picker/publish chrome', async () => {
    vi.mocked(portalApi.state).mockResolvedValue({
      ...state,
      estimates: [
        { id: 'e1', name: 'Економ', status: 'SIGNED', createdAt: '2026-07-01T00:00:00Z', visible: true },
      ],
    });
    renderSheet();

    expect(await screen.findByText(/Немає кошторисів, які ще очікують підпису/)).toBeTruthy();
    expect(screen.queryByText('Показувати платежі клієнту')).toBeNull();
    expect(screen.queryByRole('button', { name: /Копіювати посилання/ })).toBeNull();
    expect(screen.queryByText(/Оберіть кошториси/)).toBeNull();
  });

  it('auto-selects the sole pickable estimate when nothing is published yet', async () => {
    vi.mocked(portalApi.state).mockResolvedValue({
      ...state,
      estimates: [
        { id: 'e1', name: 'Економ', status: 'SENT', createdAt: '2026-07-01T00:00:00Z', visible: false },
      ],
    });
    renderSheet();

    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());
    expect(asInput(pickerBoxes()[0]).checked).toBe(true);
  });

  it('auto-selects the most recently created estimate when several are pickable and none published', async () => {
    vi.mocked(portalApi.state).mockResolvedValue({
      ...state,
      estimates: [
        { id: 'e1', name: 'Старший', status: 'SENT', createdAt: '2026-07-01T00:00:00Z', visible: false },
        { id: 'e2', name: 'Новіший', status: 'DRAFT', createdAt: '2026-07-05T00:00:00Z', visible: false },
      ],
    });
    renderSheet();

    await waitFor(() => expect(screen.getByText('Новіший')).toBeTruthy());
    const boxes = pickerBoxes();
    // e1 (older) first in list order, e2 (newer) second — only the newer one is pre-ticked.
    expect(boxes.map((b) => asInput(b).checked)).toEqual([false, true]);
  });
});

describe("SharePortalSheet — mode: 'economy' (Економіка tab)", () => {
  // The server decides what the client sees (review B-103): `visible` = signed ∧ counted.
  const economyState: PortalStateResponse = {
    url: 'https://majstr.pro/portal/index.html?e=tok',
    estimates: [
      { id: 'e1', name: 'Економ', status: 'SIGNED', createdAt: '2026-07-01T00:00:00Z', visible: true },
      { id: 'e2', name: 'Преміум', status: 'DRAFT', createdAt: '2026-07-02T00:00:00Z', visible: false },
      { id: 'e3', name: 'Стара версія', status: 'SIGNED', createdAt: '2026-06-01T00:00:00Z', visible: false },
    ],
    paymentsVisible: false,
  };

  it('lists what the client sees read-only — no estimate checkboxes, only the payments toggle', async () => {
    vi.mocked(economyPortalApi.state).mockResolvedValue(economyState);
    renderSheet('economy');

    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());
    expect(screen.queryByText('Преміум')).toBeNull(); // not signed
    expect(screen.queryByText('Стара версія')).toBeNull(); // signed, but superseded — not the deal
    expect(screen.getByText(/Клієнт бачить усі підписані кошториси/)).toBeTruthy();
    const boxes = pickerBoxes();
    expect(boxes).toHaveLength(1); // the payments toggle, nothing else
    expect(asInput(boxes[0]).checked).toBe(false);
    expect(screen.getByText('Показувати платежі клієнту')).toBeTruthy();
  });

  it('publishes via the ECONOMY endpoint with only the payments flag, never the SIGNATURE one', async () => {
    vi.mocked(economyPortalApi.state).mockResolvedValue({ ...economyState, url: null });
    vi.mocked(economyPortalApi.update).mockResolvedValue(economyState);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSheet('economy');
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(economyPortalApi.update).toHaveBeenCalledWith('p1', false));
    expect(portalApi.update).not.toHaveBeenCalled();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(economyState.url);
  });

  it('ticking the payments toggle publishes paymentsVisible:true', async () => {
    vi.mocked(economyPortalApi.state).mockResolvedValue(economyState);
    vi.mocked(economyPortalApi.update).mockResolvedValue(economyState);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSheet('economy');
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());

    fireEvent.click(pickerBoxes()[0]); // the payments toggle
    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(economyPortalApi.update).toHaveBeenCalledWith('p1', true));
  });

  it('closes a live link — the way the page goes away now that nothing can be unticked', async () => {
    vi.mocked(economyPortalApi.state).mockResolvedValue(economyState);
    vi.mocked(economyPortalApi.revoke).mockResolvedValue({ ...economyState, url: null });
    renderSheet('economy');
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());

    expect(screen.queryByRole('button', { name: /Прибрати все/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Закрити посилання' }));

    await waitFor(() => expect(economyPortalApi.revoke).toHaveBeenCalledWith('p1'));
    expect(economyPortalApi.update).not.toHaveBeenCalled();
  });

  it('offers no «close» before a link exists', async () => {
    vi.mocked(economyPortalApi.state).mockResolvedValue({ ...economyState, url: null });
    renderSheet('economy');
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());

    expect(screen.queryByRole('button', { name: 'Закрити посилання' })).toBeNull();
  });

  it('a SIGNED estimate shared from its editor gets the same per-estimate link, with no payments toggle', async () => {
    // The payments card belongs to the OBJECT's economy link; a per-estimate link has none, so
    // the toggle must not be offered here — it would have nothing to act on.
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    renderSingle('e1');

    await screen.findByDisplayValue(shareLink.url);
    expect(screen.queryByText('Показувати платежі клієнту')).toBeNull();
    expect(economyPortalApi.state).not.toHaveBeenCalled();
    expect(economyPortalApi.update).not.toHaveBeenCalled();
  });

  it('collapses to just the neutral message when nothing is signed yet — no picker/payments/publish chrome', async () => {
    vi.mocked(economyPortalApi.state).mockResolvedValue({ ...economyState, estimates: [] });
    renderSheet('economy');

    expect(await screen.findByText(/Ще немає підписаних кошторисів/)).toBeTruthy();
    expect(screen.queryByText('Показувати платежі клієнту')).toBeNull();
    expect(screen.queryByRole('button', { name: /Копіювати посилання/ })).toBeNull();
    expect(screen.queryByText(/Оберіть підписані кошториси/)).toBeNull();
  });
});

/**
 * Opening the sheet changes no status: DRAFT → SENT only once the link really left the app — shared,
 * copied or emailed (review P1-9). A cancelled system share marks nothing.
 */
describe('SharePortalSheet — «Надіслано» only after the action', () => {
  const link = { url: 'https://majstr.pro/portal/index.html?t=tok', expiresAt: null };

  it('minting marks nothing; a copy marks the estimate sent', async () => {
    vi.mocked(estimateShareApi.create).mockResolvedValue(link as never);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSingle('e2');
    await screen.findByDisplayValue(link.url);
    expect(estimateShareApi.markSent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(estimateShareApi.markSent).toHaveBeenCalledWith('e2'));
  });

  it('on a phone, the system share leads; a cancelled share marks nothing, a completed one does', async () => {
    vi.mocked(isHandheld).mockReturnValue(true);
    const share = vi.fn().mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'))
      .mockResolvedValueOnce(undefined);
    Object.assign(navigator, { share });
    vi.mocked(estimateShareApi.create).mockResolvedValue(link as never);
    renderSingle('e2');
    await screen.findByDisplayValue(link.url);

    const shareButton = screen.getByRole('button', { name: /Поділитися/ });
    fireEvent.click(shareButton);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: link.url }));
    expect(estimateShareApi.markSent).not.toHaveBeenCalled();

    fireEvent.click(shareButton);
    await waitFor(() => expect(estimateShareApi.markSent).toHaveBeenCalledWith('e2'));
    Reflect.deleteProperty(navigator, 'share');
  });

  it('copying the object portal publishes, then marks the OBJECT sent', async () => {
    vi.mocked(portalApi.state).mockResolvedValue({ ...state, url: null });
    vi.mocked(portalApi.update).mockResolvedValue(state);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    renderSheet();
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());
    expect(portalApi.markSent).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    await waitFor(() => expect(portalApi.markSent).toHaveBeenCalledWith('p1'));
  });

  it('a failed mint offers «Спробувати ще раз» instead of an endless spinner', async () => {
    vi.mocked(estimateShareApi.create)
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 500, data: { status: 500, message: 'x' } } })
      .mockResolvedValueOnce(link as never);
    renderSingle('e2');

    fireEvent.click(await screen.findByRole('button', { name: 'Спробувати ще раз' }));

    expect(await screen.findByDisplayValue(link.url)).toBeTruthy();
    expect(estimateShareApi.create).toHaveBeenCalledTimes(2);
  });

  it('when the clipboard refuses, the object link is shown to copy by hand', async () => {
    vi.mocked(portalApi.state).mockResolvedValue(state);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    renderSheet();
    await waitFor(() => expect(screen.getByText('Економ')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Копіювати посилання/ }));

    expect(await screen.findByDisplayValue(state.url ?? '')).toBeTruthy();
    expect(portalApi.markSent).not.toHaveBeenCalled();
  });
});

describe('SharePortalSheet — where the client sees «Зведення» (V202)', () => {
  it('off by default: the summary stays at the top; ticking it saves «at the bottom» for the object', async () => {
    vi.mocked(portalApi.state).mockResolvedValue(state);
    renderSheet();
    const box = await screen.findByRole('checkbox', { name: /Зведення сум — унизу, після позицій/ });
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
    expect((box as HTMLInputElement).checked).toBe(true);
    await waitFor(() => expect(portalApi.setSummaryAtBottom).toHaveBeenCalledWith('p1', { atBottom: true }));
  });

  it('opens ticked when the object already shows it at the bottom, and offers it on a single estimate too', async () => {
    vi.mocked(estimateShareApi.create).mockResolvedValue(shareLink);
    render(
      <SharePortalSheet open onClose={() => {}} project={{ ...project, portalSummaryAtBottom: true }} singleEstimateId="e2" />,
      { wrapper: wrapper() },
    );
    const box = await screen.findByRole('checkbox', { name: /Зведення сум — унизу/ });
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(portalApi.setSummaryAtBottom).toHaveBeenCalledWith('p1', { atBottom: false }));
  });
});
