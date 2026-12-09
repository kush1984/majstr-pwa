import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import 'fake-indexeddb/auto';
import '@/lib/i18n.ts';
import { clearOutbox } from '@/lib/outbox/outbox.ts';
import { ActEditorPage } from './ActEditorPage.tsx';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';
import { actsApi } from '@/api/acts.ts';
import { formatMoney, formatMoneyExact } from '@/lib/format.ts';
import { economyApi } from '@/api/economy.ts';
import type {
  ActProgressResponse, ObjectEconomyResponse, WorkActItemResponse, WorkActResponse,
} from '@/api/types.ts';

vi.mock('@/api/acts.ts', () => ({
  actsApi: {
    get: vi.fn(),
    progress: vi.fn(),
    create: vi.fn(() => Promise.resolve({ id: `a-new` } as WorkActResponse)),
    updateHeader: vi.fn(() => Promise.resolve({} as WorkActResponse)),
    replaceItems: vi.fn(() => Promise.resolve({} as WorkActResponse)),
    signOffline: vi.fn(() => Promise.resolve({} as WorkActResponse)),
    remove: vi.fn(() => Promise.resolve()),
    fetchPdf: vi.fn(),
    makeInterim: vi.fn(() => Promise.resolve({} as WorkActResponse)),
    addReceipt: vi.fn(() => Promise.resolve({})),
    updateReceipt: vi.fn(() => Promise.resolve({})),
    removeReceipt: vi.fn(() => Promise.resolve()),
    receiptFileUrl: (actId: string, receiptId: string) => `/api/acts/${actId}/receipts/${receiptId}/file`,
  },
}));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('@/api/portal.ts', () => ({
  actPortalApi: { publish: vi.fn(() => Promise.resolve({ url: 'https://majstr.pro/portal/index.html?a=TOK', shared: true })), sendEmail: vi.fn(), state: vi.fn() },
}));
vi.mock('@/api/photos.ts', () => ({ photosApi: { fetchBlobUrl: vi.fn(() => Promise.resolve('blob:receipt')) } }));
// «Зараховано авансу» reads the object's own economy to say what it is FOR — money the client has
// already paid that no signed act has accepted yet. Mocked here so these tests own that number.
vi.mock('@/api/economy.ts', () => ({ economyApi: { economy: vi.fn() } }));

function money(n: number): string {
  return formatMoney(n).replace(/\s+/g, ' ');
}

/** The totals block prints kopecks (receipts round 2) — match it exactly. */
function moneyExact(n: number): string {
  return formatMoneyExact(n).replace(/\s+/g, ' ');
}

function draftAct(): WorkActResponse {
  return {
    id: 'a1', projectId: 'p1', number: '7', title: null, kind: 'INTERIM', status: 'DRAFT',
    issuedAt: '2026-08-14', periodFrom: '2026-08-01', periodTo: '2026-08-14',
    place: null, contractRef: null, note: null, showMaterials: true, showCumulative: true,
    receiptsToExpenses: true, showReceiptPhotos: true, advanceOffset: null, retentionPercent: null, sentAt: null, signedAt: null,
    signerName: null, signedOffline: false, addendumEstimateId: null, items: [], receipts: [],
    total: 0, receiptsTotal: 0, payable: 0, createdAt: '2026-08-14', updatedAt: '2026-08-14',
  };
}

function progress(): ActProgressResponse {
  return {
    lines: [
      {
        estimateId: 'e1', estimateName: 'Чорнові', estimateCreatedAt: '2026-08-01', estimateItemId: 'i1', type: 'WORK',
        name: 'Шпаклювання стін', category: 'Стіни', unit: 'M2', unitPrice: 145,
        estimateQuantity: 136.5, done: 70, remaining: 66.5,
      },
      {
        estimateId: 'e1', estimateName: 'Чорнові', estimateCreatedAt: '2026-08-01', estimateItemId: 'i4', type: 'WORK',
        name: 'Ґрунтування стін', category: 'Стіни', unit: 'M2', unitPrice: 50,
        estimateQuantity: 30, done: 0, remaining: 30,
      },
      {
        estimateId: 'e1', estimateName: 'Чорнові', estimateCreatedAt: '2026-08-01', estimateItemId: 'i2', type: 'MATERIAL',
        name: 'Шпаклівка', category: 'Матеріали', unit: 'KG', unitPrice: 20,
        estimateQuantity: 100, done: 0, remaining: 100,
      },
      {
        estimateId: 'e2', estimateName: 'Чистові', estimateCreatedAt: '2026-08-05', estimateItemId: 'i3', type: 'WORK',
        name: 'Фарбування стель', category: 'Стеля', unit: 'M2', unitPrice: 90,
        estimateQuantity: 40, done: 0, remaining: 40,
      },
    ],
  };
}

function renderEditor(search = '') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A signed-in master with a name — sharing and the PDF ask for one first (V190, SenderGate).
  qc.setQueryData(ME_QUERY_KEY, aUser());
  // A DATA router (createMemoryRouter), not <MemoryRouter> — the editor's leave guard uses
  // useBlocker, which only exists there. The wildcard route is where a permitted exit lands.
  const router = createMemoryRouter(
    [
      { path: '/acts/:id', element: <ActEditorPage /> },
      { path: '*', element: <div>відкрито інший екран</div> },
    ],
    { initialEntries: [`/acts/a1${search}`] },
  );
  const view = render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, router };
}

/**
 * The «/acts/new» editor: an act that has NO server row yet. Both routes are registered exactly as
 * in the app, so the static '/acts/new' outranks the dynamic '/acts/:id'.
 */
function renderNewEditor(search = '?project=p1&from=2026-08-01') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser());
  const router = createMemoryRouter(
    [
      { path: '/acts/new', element: <ActEditorPage /> },
      { path: '/acts/:id', element: <ActEditorPage /> },
      { path: '*', element: <div>відкрито інший екран</div> },
    ],
    { initialEntries: [`/acts/new${search}`] },
  );
  const view = render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, router };
}

/** Only `acts` matters here — it is all the editor reads off the economy. */
function economy(acceptedByActs: number, received: number): ObjectEconomyResponse {
  return {
    estimates: [],
    acts: { contracted: 0, acceptedByActs, received },
    materials: { reimbursable: 0, refundApplied: 0, outstanding: 0, receiptCount: 0, unpricedCount: 0 },
    payments: null,
    internals: null,
  };
}

/** The advance input carries no label element — it is the textbox in «Зараховано авансу»'s block. */
function advanceInput(): HTMLElement {
  const block = screen.getByText('Зараховано авансу').closest('div')?.parentElement as HTMLElement;
  return within(block).getByRole('textbox');
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(actsApi.get).mockResolvedValue(draftAct());
  vi.mocked(actsApi.progress).mockResolvedValue(progress());
  vi.mocked(economyApi.economy).mockResolvedValue(economy(0, 0));
  // The outbox is module state shared by every test in this file, and a queued receipt is MONEY on
  // the screen: one left behind by an earlier test adds itself to the next one's «До сплати».
  await clearOutbox();
});

describe('ActEditorPage (new act)', () => {
  it('opening «Новий акт» creates nothing — the act is born on «Зберегти»', async () => {
    renderNewEditor();

    // The editor is fully usable, off the query string alone: no GET, and above all no POST.
    await screen.findByText('Шпаклювання стін');
    expect(actsApi.get).not.toHaveBeenCalled();
    expect(actsApi.create).not.toHaveBeenCalled();
    expect(screen.getByText('Новий акт')).toBeTruthy(); // no number yet — the server mints it

    // The period start rides the query string (computed off the object's acts by the caller).
    expect(screen.getByDisplayValue('2026-08-01')).toBeTruthy();

    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));
    fireEvent.click(screen.getAllByText(/^Зберегти/)[0]);

    await waitFor(() => expect(actsApi.create).toHaveBeenCalledTimes(1));
    const [projectId, req, uuid] = vi.mocked(actsApi.create).mock.calls[0];
    expect(projectId).toBe('p1');
    expect(req.periodFrom).toBe('2026-08-01');
    expect(uuid).toBeTruthy(); // X-Entity-Uuid — a retried create must not double-number the object
    // Lines go on the row the create just answered with, not on the '' the URL carried.
    await waitFor(() => expect(actsApi.replaceItems).toHaveBeenCalledTimes(1));
    expect(vi.mocked(actsApi.replaceItems).mock.calls[0][0]).toBe('a-new');
    expect(vi.mocked(actsApi.replaceItems).mock.calls[0][1].items).toHaveLength(1);
  });

  it('«Надіслати» on a new act asks to save it, creates it and opens the link', async () => {
    renderNewEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));

    fireEvent.click(screen.getByRole('button', { name: '📤 Надіслати' }));
    expect(await screen.findByText('Спершу збережемо акт')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти і надіслати' }));

    await waitFor(() => expect(actsApi.create).toHaveBeenCalledTimes(1));
    expect(await screen.findByDisplayValue(/\?a=TOK/)).toBeTruthy();
  });

  it('receipts wait for the first save — there is no act row to attach a photo to', async () => {
    renderNewEditor();

    expect(await screen.findByText('Збережіть акт, щоб додати чеки та рахунки.')).toBeTruthy();
    // The panel itself IS titled before the first save — it says where receipts will live; what
    // must be absent is the section that can actually take one.
    expect(screen.queryByText('Чеків ще немає.')).toBeNull();
  });

  it('leaving an unsaved new act asks first, and says it will not be created', async () => {
    const { router } = renderNewEditor();

    await screen.findByText('Шпаклювання стін');
    // Nothing was even typed: an act with no server row behind it is unsaved by definition.
    fireEvent.click(screen.getByLabelText('Назад'));

    expect(await screen.findByText(/він не створиться/)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/acts/new');

    fireEvent.click(screen.getByText('Вийти без збереження'));
    expect(await screen.findByText('відкрито інший екран')).toBeTruthy();
    expect(actsApi.create).not.toHaveBeenCalled();
  });
});

describe('ActEditorPage', () => {
  it('ticking a line fills the whole remainder into the total', async () => {
    renderEditor();

    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox')); // the line's own tick, not «show materials»

    // 66.5 × 145 = 9642.50 — a full-remainder tick, no typing.
    expect(await within(row).findByText(money(9642.5))).toBeTruthy();
  });

  it('entering more than the remainder warns and offers to convert the excess', async () => {
    renderEditor();

    await screen.findByText('Шпаклювання стін');
    const qtyInput = screen.getAllByRole('textbox').find((el) => (el as HTMLInputElement).className.includes('w-28'))!;
    fireEvent.change(qtyInput, { target: { value: '80' } }); // remainder is 66.5

    expect(await screen.findByText('Перевищує залишок за кошторисом')).toBeTruthy();
    fireEvent.click(screen.getByText('Оформити перевищення як додаткові роботи'));

    // The overflow (80 − 66.5 = 13.5) becomes an additional-works row.
    expect(await screen.findByDisplayValue(/понад кошторис/)).toBeTruthy();
  });

  it('turning off «Показувати матеріали» hides MATERIAL lines', async () => {
    renderEditor();

    await screen.findByText('Шпаклювання стін');
    expect(screen.getByText('Шпаклівка')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Показувати матеріали'));
    expect(screen.queryByText('Шпаклівка')).toBeNull();
    expect(screen.getByText('Шпаклювання стін')).toBeTruthy(); // works line stays
  });

  it('unscoped (Acts-tab entry) shows every signed estimate', async () => {
    renderEditor();

    expect(await screen.findByText('Шпаклювання стін')).toBeTruthy(); // e1
    expect(screen.getByText('Фарбування стель')).toBeTruthy(); // e2
    expect(screen.getByText('Чорнові')).toBeTruthy();
    expect(screen.getByText('Чистові')).toBeTruthy();
  });

  it('?scope= restricts the editor to that one estimate', async () => {
    renderEditor('?scope=e1');

    expect(await screen.findByText('Шпаклювання стін')).toBeTruthy(); // e1 shown
    expect(screen.getByText('Чорнові')).toBeTruthy();
    expect(screen.queryByText('Фарбування стель')).toBeNull(); // e2 hidden
    expect(screen.queryByText('Чистові')).toBeNull();
  });

  it('hidden MATERIAL lines are excluded from the total and from the saved items (WYSIWYG)', async () => {
    renderEditor();

    // Tick both the work line (66.5 × 145 = 9642.50) and the material line (100 × 20 = 2000).
    const workRow = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(workRow).getByRole('checkbox'));
    const materialRow = screen.getByText('Шпаклівка').closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(materialRow).getByRole('checkbox'));
    // «Разом» and «До сплати» both show the figure — hence getAllBy.
    expect(screen.getAllByText(moneyExact(11642.5)).length).toBeGreaterThan(0); // both lines counted while visible

    // Untick «Показувати матеріали» — the hidden material must leave the total…
    fireEvent.click(screen.getByLabelText('Показувати матеріали'));
    expect(screen.queryAllByText(moneyExact(11642.5))).toHaveLength(0);
    expect(screen.getAllByText(moneyExact(9642.5)).length).toBeGreaterThan(0);

    // …and must NOT be saved: an invisible position can't be billed.
    // «Зберегти» is the bar pinned to the bottom now, not a FAB action (review P1-15).
    fireEvent.click(screen.getByRole('button', { name: /^Зберегти/ }));
    await waitFor(() => expect(actsApi.replaceItems).toHaveBeenCalled());
    const sent = vi.mocked(actsApi.replaceItems).mock.calls[0][1];
    expect(sent.items.map((i) => i.estimateItemId)).toEqual(['i1']);
  });

  it('no FAB: «Зберегти» is the bottom bar, the rest lives in the header ⋮', async () => {
    // The FAB used to be a menu (delete / PDF / share / sign) under a «＋», and it sat over the
    // rows' sums. A FAB carries one action; this screen's one action is the save.
    renderEditor();
    await screen.findByText('Шпаклювання стін');

    const menus = screen.getAllByLabelText('Дії з актом');
    expect(menus).toHaveLength(1);
    expect(menus[0].textContent).toBe('⋮');
    fireEvent.click(menus[0]);
    expect(await screen.findByText('Підписати')).toBeTruthy();
    expect(screen.getByText('PDF')).toBeTruthy();
  });

  it('signing an act with no lines is blocked with a hint instead of the modal', async () => {
    renderEditor();
    await screen.findByText('Шпаклювання стін'); // nothing ticked — the act is empty

    fireEvent.click(screen.getByLabelText('Дії з актом'));
    fireEvent.click(await screen.findByText('Підписати'));

    expect(screen.queryByText('Підписання акта офлайн')).toBeNull();
    const { toast } = await import('@/hooks/useToast.ts');
    expect(vi.mocked(toast.info)).toHaveBeenCalled();
  });

  it('a paper signature from an unverified account lands, and says the client copy was not sent', async () => {
    // The copy is OUR letter — it needs a verified email; the signature never waits for it.
    vi.mocked(actsApi.signOffline).mockResolvedValueOnce(
      { ...draftAct(), status: 'SIGNED', signerName: 'Олена', clientCopyWithheld: true });
    renderEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));
    fireEvent.click(screen.getByLabelText('Дії з актом'));
    fireEvent.click(await screen.findByText('Підписати'));
    fireEvent.change(await screen.findByPlaceholderText('Хто підписав (замовник)'), { target: { value: 'Олена' } });
    fireEvent.click(screen.getByRole('button', { name: 'Підтвердити підписання' }));

    const { toast } = await import('@/hooks/useToast.ts');
    await waitFor(() => expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Акт підписано'));
    expect(vi.mocked(toast.info)).toHaveBeenCalledWith('Копію клієнту не надіслано — підтвердіть пошту', 8000);
  });

  it('the sign dialog stays locked for the whole signature, the save before it included', async () => {
    let saved: () => void = () => {};
    vi.mocked(actsApi.updateHeader).mockReturnValueOnce(
      new Promise((r) => { saved = () => r({} as WorkActResponse); }));
    renderEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox')); // an edit, so the save runs first
    fireEvent.click(screen.getByLabelText('Дії з актом'));
    fireEvent.click(await screen.findByText('Підписати'));
    const name = await screen.findByPlaceholderText('Хто підписав (замовник)');
    fireEvent.change(name, { target: { value: 'Олена' } });
    fireEvent.click(screen.getByRole('button', { name: 'Підтвердити підписання' }));

    expect(screen.getByRole('button', { name: /Підтвердити підписання/ }).hasAttribute('disabled')).toBe(true);
    expect(name.hasAttribute('disabled')).toBe(true);
    expect((name as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByText('✕')).toBeNull(); // the backdrop shares the label, but is disabled

    saved();
    await waitFor(() => expect(actsApi.signOffline).toHaveBeenCalled());
  });

  it('an act already saved as it stands signs without saving it again', async () => {
    // Saved exactly as the screen shows it — the auto-title included, which is what a save stores.
    vi.mocked(actsApi.get).mockResolvedValue({ ...draftAct(), title: 'Стіни', items: [item()], total: 2900, payable: 2900 });
    renderEditor();
    await screen.findByText('Шпаклювання стін');
    fireEvent.click(screen.getByLabelText('Дії з актом'));
    fireEvent.click(await screen.findByText('Підписати'));
    fireEvent.change(await screen.findByPlaceholderText('Хто підписав (замовник)'), { target: { value: 'Олена' } });
    fireEvent.click(screen.getByRole('button', { name: 'Підтвердити підписання' }));

    await waitFor(() => expect(actsApi.signOffline).toHaveBeenCalled());
    expect(actsApi.updateHeader).not.toHaveBeenCalled();
    expect(actsApi.replaceItems).not.toHaveBeenCalled();
  });

  /**
   * A receipt the phone is still carrying may not be left out of a signature (review P-36).
   *
   * <p>Queued receipts are SHOWN and counted into «До сплати» — correctly, the money left the
   * master's pocket — but the act is signed server-side, so one still in the queue is absent from
   * the document, from its `doc_hash` and from the ADDENDUM. The screen said 4 800 ₴ and the client
   * accepted 4 000 ₴. The flush is tried first; what is left refuses the signature by name.</p>
   */
  it('refuses to sign while a receipt is still in the queue', async () => {
    const { enqueue, clearOutbox } = await import('@/lib/outbox/outbox.ts');
    const { tokens } = await import('@/lib/tokens.ts');
    tokens.set(`h.${btoa(JSON.stringify({ sub: 'm1' })).replace(/=/g, '')}.s`, 'r');
    await clearOutbox();
    await enqueue({
      entityId: 'queued-receipt',
      entity: 'actReceipt',
      type: 'create',
      payload: { actId: 'a1', amount: 800, file: { name: 'r.jpg', type: 'image/jpeg', bytes: [] } },
      deps: [],
    });

    renderEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox')); // one line ticked, so the act is signable
    fireEvent.click(screen.getByLabelText('Дії з актом'));
    fireEvent.click(await screen.findByText('Підписати'));

    const { toast } = await import('@/hooks/useToast.ts');
    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalled());
    expect(screen.queryByText('Підписання акта офлайн')).toBeNull();
    expect(actsApi.signOffline).not.toHaveBeenCalled();
    await clearOutbox();
  });

  it('a fully closed line is not offered again — finished work leaves the picker', async () => {
    const done = progress();
    done.lines[0] = { ...done.lines[0], done: 136.5, remaining: 0 };
    vi.mocked(actsApi.progress).mockResolvedValue(done);
    renderEditor();

    await screen.findByText('Ґрунтування стін'); // its still-open neighbour renders…
    expect(screen.queryByText('Шпаклювання стін')).toBeNull(); // …the closed line does not
  });

  it('an estimate whose every line is closed disappears whole', async () => {
    const done = progress();
    done.lines = done.lines.map((l) => (l.estimateId === 'e2' ? { ...l, done: 40, remaining: 0 } : l));
    vi.mocked(actsApi.progress).mockResolvedValue(done);
    renderEditor();

    await screen.findByText('Шпаклювання стін');
    expect(screen.queryByText('Чистові')).toBeNull(); // e2's group header is gone with its lines
    expect(screen.queryByText('Фарбування стель')).toBeNull();
  });

  it('the category checkbox selects the whole work stage in one tap, and clears it on the second', async () => {
    renderEditor('?scope=e1'); // «Стіни» has two lines (i1 + i4), «Матеріали» one
    await screen.findByText('Шпаклювання стін');

    // «Стіни» is also a title-suggestion chip (inside the name Field's label) — the group header
    // is the label that actually carries the group checkbox.
    const header = screen.getAllByText('Стіни')
      .map((el) => el.closest('label'))
      .find((el): el is HTMLLabelElement =>
        el !== null && el.querySelector('input[type="checkbox"]') !== null)!;
    fireEvent.click(within(header).getByRole('checkbox'));
    // 66.5 × 145 + 30 × 50 = 11 142.50 — the whole stage in one tap.
    expect(screen.getAllByText(moneyExact(11142.5)).length).toBeGreaterThan(0);

    fireEvent.click(within(header).getByRole('checkbox'));
    expect(screen.queryAllByText(moneyExact(11142.5))).toHaveLength(0);
  });

  it('auto-title: when every selected line shares one category, the act is named after it', async () => {
    renderEditor('?scope=e1');
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox')); // only «Стіни» lines selected

    expect(screen.getByDisplayValue('Стіни')).toBeTruthy(); // the name field mirrors the stage

    // «Зберегти» is the bar pinned to the bottom now, not a FAB action (review P1-15).
    fireEvent.click(screen.getByRole('button', { name: /^Зберегти/ }));
    await waitFor(() => expect(actsApi.updateHeader).toHaveBeenCalled());
    expect(vi.mocked(actsApi.updateHeader).mock.calls[0][1].title).toBe('Стіни');
  });

  it('leaving with unsaved edits asks first; «Вийти без збереження» then leaves', async () => {
    renderEditor();

    // Make the form dirty: tick a line.
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));

    fireEvent.click(screen.getByLabelText('Назад'));
    expect(await screen.findByText('Незбережені зміни')).toBeTruthy(); // blocked, dialog shown
    expect(screen.getByText('Шпаклювання стін')).toBeTruthy(); // still on the editor

    fireEvent.click(screen.getByText('Вийти без збереження'));
    expect(await screen.findByText('відкрито інший екран')).toBeTruthy(); // proceed() let it through
  });

  it('a pristine editor leaves without any dialog', async () => {
    renderEditor();
    await screen.findByText('Шпаклювання стін'); // seeded, nothing touched

    fireEvent.click(screen.getByLabelText('Назад'));

    expect(await screen.findByText('відкрито інший екран')).toBeTruthy();
    expect(screen.queryByText('Незбережені зміни')).toBeNull();
  });

  it('warns when an additional line duplicates a position from another signed estimate', async () => {
    renderEditor('?scope=e1'); // e2 hidden, but its «Фарбування стель» still triggers the warning
    await screen.findByText('Шпаклювання стін');

    fireEvent.click(screen.getByText('+ Додати роботу'));
    const nameField = screen.getByPlaceholderText('Почни вводити — підкажемо з каталогу');
    fireEvent.change(nameField, { target: { value: 'Фарбування стель' } });

    expect(await screen.findByText(/вже є в кошторисі «Чистові»/)).toBeTruthy();
  });

  it('an estimate discount reaches «До сплати» and is never echoed back as an extra work (B-55)', async () => {
    // The server authors an ADJUSTMENT line per estimate: «Знижка − 10 % від кошторису», prorated
    // by what this act closes. It carries an estimateId with NO estimateItemId — which is what an
    // off-estimate work looks like — so the editor has to read `lineKind`, not the ids: seeding it
    // into «Додаткові роботи» would save the discount straight back as a billable line.
    vi.mocked(actsApi.get).mockResolvedValue({
      ...draftAct(),
      items: [
        {
          id: 'li1', lineKind: 'ESTIMATE', estimateItemId: 'i1', estimateId: 'e1', type: 'WORK',
          name: 'Шпаклювання стін', category: 'Стіни', unit: 'M2', unitPrice: 145, quantity: 10,
          lineTotal: 1450, cumulativeBefore: 0, exceedsEstimate: false, sortOrder: 0,
        },
        {
          id: 'li2', lineKind: 'ADJUSTMENT', estimateItemId: null, estimateId: 'e1', type: 'WORK',
          name: 'Знижка за кошторисом', category: null, unit: 'PIECE', unitPrice: -145, quantity: 1,
          lineTotal: -145, cumulativeBefore: 0, exceedsEstimate: false, sortOrder: 1,
        },
      ],
      // The act is untouched, so the editor shows the SERVER's own figures (P-34) — the fixture
      // carries the whole set the server would send, not just the one it is asked about.
      total: 1305, payable: 1305,
    });
    renderEditor();

    // Shown as its own summary row, and inside what the client owes: 1 450 − 145.
    expect(await screen.findByText('Знижка за кошторисом')).toBeTruthy();
    expect(screen.getByText(moneyExact(-145))).toBeTruthy();
    const payable = screen.getByText('До сплати').closest('div') as HTMLElement;
    expect(within(payable).getByText(moneyExact(1305))).toBeTruthy();

    // And it is NOT an editable additional work: it never seeds a row in «Додаткові роботи», so a
    // save carries the one estimate line only — the discount belongs to the estimate, and the
    // server re-derives it from the quantities this act closes.
    expect(screen.queryByDisplayValue('Знижка за кошторисом')).toBeNull();
    fireEvent.click(screen.getAllByText(/^Зберегти/)[0]);
    await waitFor(() => expect(actsApi.replaceItems).toHaveBeenCalledTimes(1));
    const sent = vi.mocked(actsApi.replaceItems).mock.calls[0][1];
    expect(sent.items).toHaveLength(1);
    expect(sent.items[0].estimateItemId).toBe('i1');
  });

  it('lists the act receipts, their subtotal, and bills them on top of the works', async () => {
    // The master's ask: «чек1 — сума, чек2 — сума, разом», added to what the act is worth.
    vi.mocked(actsApi.get).mockResolvedValue({
      ...draftAct(),
      receipts: [
        { id: 'r1', label: 'Епіцентр — клей', amount: 2400, returnedAmount: 0, issuedAt: '2026-08-03', hasPhoto: true, itemized: false, sortOrder: 0 },
        { id: 'r2', label: 'Нова Пошта', amount: 600, returnedAmount: 0, issuedAt: null, hasPhoto: false, itemized: false, sortOrder: 1 },
      ],
      receiptsTotal: 3000,
    });
    renderEditor();

    expect(await screen.findByText('Епіцентр — клей')).toBeTruthy();
    expect(screen.getByText('Нова Пошта')).toBeTruthy();
    // Works 0 + receipts 3 000 → «До сплати» carries them; the subtotal row spells them out.
    expect(screen.getAllByText(moneyExact(3000)).length).toBeGreaterThanOrEqual(2);
  });

  it('a partial return reaches «До сплати», not just the receipts panel (V115)', async () => {
    // The editor computes its own receipts subtotal off the rows, so it has to net the return the
    // same way the panel and the server's `payable` do — or the master reads two different bills
    // on one screen.
    vi.mocked(actsApi.get).mockResolvedValue({
      ...draftAct(),
      receipts: [
        { id: 'r1', label: 'Цвяхи', amount: 2000, returnedAmount: 500, issuedAt: null, hasPhoto: true, itemized: false, sortOrder: 0 },
      ],
      receiptsTotal: 1500,
    });
    renderEditor();

    await screen.findByText('Цвяхи');
    // 1 500 twice (the panel's own subtotal + the settlement block), and the gross 2 000 never as a
    // total — it survives only on the row, where it says what the paper says.
    expect(screen.getAllByText(moneyExact(1500)).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(moneyExact(2000))).toBeNull();
  });

  it('saves from the button on the screen itself, not only from the FAB', async () => {
    // Master feedback: leaving the editor to hunt for «Зберегти» in the FAB was the loudest
    // complaint about this screen — the top bar keeps it one tap away while scrolling.
    renderEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));

    fireEvent.click(screen.getByRole('button', { name: /Зберегти/ }));

    await waitFor(() => expect(actsApi.replaceItems).toHaveBeenCalled());
    expect(actsApi.updateHeader).toHaveBeenCalled();
  });

  it('shares an open act from its own screen', async () => {
    // «Поділитися з клієнтом» used to exist only on the object's Акти tab (master feedback).
    renderEditor();
    await screen.findByText('Шпаклювання стін');

    fireEvent.click(screen.getByLabelText('Поділитися з клієнтом'));
    expect(await screen.findByDisplayValue(/\?a=TOK/)).toBeTruthy();
  });

  it('shares an open act from the FAB too, deep in a long editor', async () => {
    // The top bar scrolls away on a long act, and that is exactly where the master wanted to
    // share from (screenshot feedback: the actions sheet listed PDF/Підписати/Зберегти only).
    renderEditor();
    await screen.findByText('Шпаклювання стін');

    fireEvent.click(screen.getByLabelText('Дії з актом'));
    // Two buttons carry the name now — the top bar's icon-only 🔗 and the sheet's row; the sheet's
    // is the one rendered last.
    const share = screen.getAllByRole('button', { name: /Поділитися з клієнтом/ });
    fireEvent.click(share[share.length - 1]);

    expect(await screen.findByDisplayValue(/\?a=TOK/)).toBeTruthy();
  });

  it('«Надіслати» sits beside «Зберегти»; an unsaved act asks first and saves-and-sends in one tap', async () => {
    // Owner, 2026-12-08: the 🔗 up top went unnoticed, and a silent save before sending surprised.
    renderEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));

    fireEvent.click(screen.getByRole('button', { name: '📤 Надіслати' }));
    expect(await screen.findByText('Спершу збережемо зміни')).toBeTruthy();
    expect(actsApi.replaceItems).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Зберегти і надіслати' }));
    await waitFor(() => expect(actsApi.replaceItems).toHaveBeenCalled());
    expect(await screen.findByDisplayValue(/\?a=TOK/)).toBeTruthy();
  });

  it('a saved act sends without asking', async () => {
    renderEditor();
    await screen.findByText('Шпаклювання стін');

    fireEvent.click(screen.getByRole('button', { name: '📤 Надіслати' }));
    expect(await screen.findByDisplayValue(/\?a=TOK/)).toBeTruthy();
    expect(screen.queryByText('Спершу збережемо зміни')).toBeNull();
  });

  it('«Що далі?» offers sending, the paper signature and the PDF in words', async () => {
    renderEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));
    const block = screen.getByTestId('act-next-step');

    expect(within(block).getByText('Акт готовий?')).toBeTruthy();
    expect(within(block).getByRole('button', { name: '📤 Надіслати клієнту на підпис' })).toBeTruthy();
    expect(within(block).getByRole('button', { name: /📄 Відкрити PDF/ })).toBeTruthy();
    fireEvent.click(within(block).getByRole('button', { name: /Клієнт поруч/ }));
    expect(await screen.findByPlaceholderText('Хто підписав (замовник)')).toBeTruthy();
  });
});

/**
 * «Зараховано авансу» used to be a bare number field whose meaning the master had to carry in his
 * head («отой аванс — то для мене поки загадка»). It now says what it is for in the object's own
 * numbers: the money the client paid ahead that no SIGNED act has accepted yet.
 */
describe('ActEditorPage — the advance field explains itself', () => {
  it('names the object\u2019s unearned advance and credits it in one tap', async () => {
    vi.mocked(economyApi.economy).mockResolvedValue(economy(4000, 14000)); // 10 000 ₴ paid ahead
    renderEditor();
    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox')); // full remainder: 66.5 × 145 = 9 642,50

    const apply = await screen.findByRole('button', { name: /Зарахувати/ });
    // Never more than this act is worth — the offer is min(unearned, act value), not the full 10 000.
    expect(apply.textContent?.replace(/\s+/g, ' ')).toContain(money(9642.5));
    fireEvent.click(apply);

    expect(screen.getByDisplayValue('9642.5')).toBeTruthy();
    // «До сплати» drops to what is left after the advance — the whole point of the field.
    const payable = screen.getByText('До сплати').parentElement as HTMLElement;
    expect(payable.textContent?.replace(/\s+/g, ' ')).toContain(moneyExact(0));
  });

  it('offers the work advance the server sends, not less by the client’s material money', async () => {
    // `acts.received` is already work-only server-side. 10 000 ₴ завдаток + 5 000 ₴ «на матеріал»
    // arrives as received 10 000 / refundApplied 5 000 — subtracting the refund again offered 5 000.
    vi.mocked(economyApi.economy).mockResolvedValue({
      ...economy(0, 10000),
      materials: { reimbursable: 3200, refundApplied: 5000, outstanding: -1800, receiptCount: 1, unpricedCount: 0 },
    });
    renderEditor();
    await screen.findByText('Шпаклювання стін');

    const hint = await screen.findByText(/Клієнт уже заплатив наперед/);
    expect(hint.textContent?.replace(/\s+/g, ' ')).toContain(money(10000));
  });

  it('says plainly when there is no advance to credit', async () => {
    renderEditor(); // default economy: the client has paid nothing
    await screen.findByText('Шпаклювання стін');

    expect(await screen.findByText(/ще нічого не платив наперед/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Зарахувати/ })).toBeNull();
  });

  it('warns — but does not block — when more is credited than the client paid ahead', async () => {
    // The one thing nothing else catches: the same advance credited on two different acts.
    vi.mocked(economyApi.economy).mockResolvedValue(economy(4000, 5000)); // 1 000 ₴ unearned
    renderEditor();
    await screen.findByText('Шпаклювання стін');
    await screen.findByText(/Клієнт уже заплатив наперед/);

    fireEvent.change(advanceInput(), { target: { value: '3000' } });

    expect(screen.getByText(/Більше, ніж клієнт заплатив наперед/)).toBeTruthy();
    // A warning, not a gate: the value the master typed stands.
    expect(screen.getByDisplayValue('3000')).toBeTruthy();
  });
});

/** One stored act line. Everything the server freezes onto it — price included. */
function item(over: Partial<WorkActItemResponse> = {}): WorkActItemResponse {
  return {
    id: 'it1', lineKind: 'ESTIMATE', estimateItemId: 'i1', estimateId: 'e1', type: 'WORK',
    name: 'Шпаклювання стін', category: 'Стіни', unit: 'M2', unitPrice: 145, quantity: 20,
    lineTotal: 2900, cumulativeBefore: 70, exceedsEstimate: false, sortOrder: 0, ...over,
  };
}

/**
 * Review P-34. An act is a DOCUMENT, and the estimate behind it keeps moving: it is re-priced,
 * superseded by a duplicate, dropped out of the economy, deleted. Every one of those took lines off
 * a screen that had already been signed, or off a draft the master had already filled.
 */
describe('ActEditorPage — the lines the act HOLDS, not the ones the estimate still offers (P-34)', () => {
  it('renders a SIGNED act from its own items when the estimate is gone from the progress feed', async () => {
    // The exact live case: a signed parent stops being counted the moment its duplicate is signed,
    // and the progress endpoint skips every un-counted estimate. The act used to open EMPTY —
    // «Разом 0,00» under a document the client had already accepted and paid against.
    vi.mocked(actsApi.progress).mockResolvedValue({ lines: [] });
    vi.mocked(actsApi.get).mockResolvedValue({
      ...draftAct(), status: 'SIGNED', signedAt: '2026-08-20', signerName: 'Олена',
      items: [item()], total: 2900, payable: 2900,
    });

    renderEditor();

    expect(await screen.findByText('Шпаклювання стін')).toBeTruthy();
    expect(screen.getByDisplayValue('20')).toBeTruthy();
    const totals = screen.getByText('Разом').parentElement as HTMLElement;
    expect(totals.textContent?.replace(/\s+/g, ' ')).toContain(moneyExact(2900));
  });

  it('names the group after the ACT when the estimate cannot be named at all', async () => {
    // `work_act_item.estimate_id` is ON DELETE SET NULL: the object was tidied up, the estimate is
    // gone, the signed act is not. A dated «Кошторис від …» heading there points at nothing.
    vi.mocked(actsApi.progress).mockResolvedValue({ lines: [] });
    vi.mocked(actsApi.get).mockResolvedValue({
      ...draftAct(), status: 'SIGNED', signedAt: '2026-08-20',
      items: [item({ estimateId: null })], total: 2900, payable: 2900,
    });

    renderEditor();

    expect(await screen.findByText('Позиції акта')).toBeTruthy();
  });

  it('adds a DRAFT line the feed no longer offers back, and saves it again', async () => {
    // Un-billing work the master already entered is the one failure a money screen may not have:
    // he saved 20 м², the estimate line was renumbered away, and the next «Зберегти» wrote an act
    // without it — silently, on a document he then signed.
    vi.mocked(actsApi.progress).mockResolvedValue({
      lines: progress().lines.filter((l) => l.estimateItemId !== 'i1'),
    });
    vi.mocked(actsApi.get).mockResolvedValue({ ...draftAct(), items: [item()], total: 2900, payable: 2900 });

    renderEditor();

    expect(await screen.findByText('Шпаклювання стін')).toBeTruthy();

    fireEvent.click(screen.getAllByText(/^Зберегти/)[0]);
    await waitFor(() => expect(actsApi.replaceItems).toHaveBeenCalled());
    const saved = vi.mocked(actsApi.replaceItems).mock.calls[0][1].items;
    expect(saved.find((l) => l.estimateItemId === 'i1')).toMatchObject({ quantity: 20, unitPrice: 145 });
  });

  it('shows the SERVER\'s payable while the form is clean, and its own arithmetic once it is not', async () => {
    // The server\'s figure is what the PDF prints, what the portal shows the client and what the
    // economy counts. Two answers to «До сплати» on one object is the one thing a money screen may
    // not produce — so while there is nothing unsaved, there is only the server\'s.
    vi.mocked(actsApi.get).mockResolvedValue({
      ...draftAct(), items: [item()], total: 2900, receiptsTotal: 0, payable: 2222.22,
    });

    renderEditor();

    await screen.findByText('Шпаклювання стін');
    const payable = () => (screen.getByText('До сплати').parentElement as HTMLElement)
      .textContent?.replace(/\s+/g, ' ');
    expect(payable()).toContain(moneyExact(2222.22));

    // One keystroke and the act on the server is no longer what is on the screen: the local sum is
    // then the only honest answer, and it says so by moving.
    fireEvent.change(screen.getByDisplayValue('20'), { target: { value: '10' } });
    await waitFor(() => expect(payable()).toContain(moneyExact(1450)));
  });

  it('adds lines in kopecks, so the act agrees with the server to the kopeck', async () => {
    // 2,5 × 10,25 = 25,625 and a float chain lands on 25,624999…; the server stores 25,63. The
    // client signs one of those two numbers.
    vi.mocked(actsApi.progress).mockResolvedValue({
      lines: [{
        estimateId: 'e1', estimateName: 'Чорнові', estimateCreatedAt: '2026-08-01',
        estimateItemId: 'i1', type: 'WORK', name: 'Крайова стрічка', category: null, unit: 'LINEAR_METER',
        unitPrice: 10.25, estimateQuantity: 100, done: 0, remaining: 100,
      }],
    });

    renderEditor();

    const row = (await screen.findByText('Крайова стрічка')).closest('.rounded-card') as HTMLElement;
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: '2,5' } });

    const totals = screen.getByText('Разом').parentElement as HTMLElement;
    await waitFor(() => expect(totals.textContent?.replace(/\s+/g, ' ')).toContain(moneyExact(25.63)));
  });
});

/**
 * Review P-35. A money field that cannot be read is not worth 0 ₴. Every one of these used to be
 * accepted in silence and written into a document the client then signed.
 */
describe('ActEditorPage — an unreadable field is refused, never rounded to zero (P-35)', () => {
  it('refuses to save a quantity it cannot read, and says which field', async () => {
    renderEditor();

    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.change(within(row).getByRole('textbox'), { target: { value: '12а' } });

    expect(within(row).getByText(/Вкажіть кількість/)).toBeTruthy();

    fireEvent.click(screen.getAllByText(/^Зберегти/)[0]);
    const { toast } = await import('@/hooks/useToast.ts');
    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalled());
    expect(actsApi.replaceItems).not.toHaveBeenCalled();
    expect(actsApi.updateHeader).not.toHaveBeenCalled();
  });

  it('reads a price typed the way a phone keyboard offers it — «1 200» is 1 200 ₴, not 0', async () => {
    renderEditor();

    await screen.findByText('Шпаклювання стін');
    fireEvent.click(screen.getByText('+ Додати роботу'));

    const rows = screen.getAllByPlaceholderText('Ціна');
    fireEvent.change(rows[rows.length - 1], { target: { value: '1 200' } });
    const qtys = screen.getAllByPlaceholderText('К-сть');
    fireEvent.change(qtys[qtys.length - 1], { target: { value: '1' } });

    const totals = screen.getByText('Разом').parentElement as HTMLElement;
    await waitFor(() => expect(totals.textContent?.replace(/\s+/g, ' ')).toContain(moneyExact(1200)));
  });

  it('refuses a credited advance it cannot read instead of crediting nothing', async () => {
    // «−5» with a real minus sign, pasted from a message. It used to read as 0: the act billed the
    // client the advance a second time, and nothing on the screen said so.
    renderEditor();

    await screen.findByText('Шпаклювання стін');
    fireEvent.change(advanceInput(), { target: { value: '−5000' } });

    expect(screen.getAllByText(/Вкажіть число/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByText(/^Зберегти/)[0]);
    const { toast } = await import('@/hooks/useToast.ts');
    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalled());
    expect(actsApi.updateHeader).not.toHaveBeenCalled();
  });

  it('leaves a blank additional row alone — it is the empty row the «+» just added', async () => {
    renderEditor();

    const row = (await screen.findByText('Шпаклювання стін')).closest('.rounded-card') as HTMLElement;
    fireEvent.click(within(row).getByRole('checkbox'));
    fireEvent.click(screen.getByText('+ Додати роботу'));

    fireEvent.click(screen.getAllByText(/^Зберегти/)[0]);
    await waitFor(() => expect(actsApi.replaceItems).toHaveBeenCalled());
  });
});

describe('ActEditorPage — offline, an act never opened on this device (review P0-6)', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('says why and keeps a way out, instead of a spinner with no «←»', async () => {
    onlineManager.setOnline(false);
    const { router } = renderEditor();

    expect(await screen.findByText(/акт відкриється, щойно з'явиться мережа/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Спробувати знову' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/acts/a1'));
  });
});

describe('ActEditorPage (FINAL act, iteration-final-act)', () => {
  const kindButton = (name: string) => screen.getAllByRole('button', { name }).find((b) => b.textContent === name) as HTMLButtonElement;

  it('«Фінальний» is off while anything stays open on the object, and says how much', async () => {
    renderEditor();
    await screen.findByText('Шпаклювання стін');
    expect(kindButton('Фінальний').disabled).toBe(true);
    // 66,5 × 145 + 30 × 50 + 100 × 20 + 40 × 90 — every open line of every estimate.
    const hint = screen.getByText(/Ще відкрито робіт на/);
    expect(hint.textContent?.replace(/\s+/g, ' ')).toContain(money(66.5 * 145 + 30 * 50 + 100 * 20 + 40 * 90));
  });

  it('«Фінальний» opens once this act closes everything that is left', async () => {
    renderEditor();
    await screen.findByText('Шпаклювання стін');
    for (const name of ['Шпаклювання стін', 'Ґрунтування стін', 'Шпаклівка', 'Фарбування стель']) {
      const row = screen.getByText(name).closest('.rounded-card') as HTMLElement;
      fireEvent.click(within(row).getByRole('checkbox'));
    }
    await waitFor(() => expect(kindButton('Фінальний').disabled).toBe(false));
  });

  it('a signed FINAL act offers «Зробити проміжним», and asks first', async () => {
    vi.mocked(actsApi.get).mockResolvedValue({ ...draftAct(), kind: 'FINAL', status: 'SIGNED' });
    renderEditor();
    fireEvent.click(await screen.findByRole('button', { name: 'Дії з актом' }));
    fireEvent.click(await screen.findByText('Зробити проміжним'));
    expect(await screen.findByText('Зробити акт проміжним?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Так, зробити проміжним' }));
    await waitFor(() => expect(actsApi.makeInterim).toHaveBeenCalledWith('a1'));
  });
});
