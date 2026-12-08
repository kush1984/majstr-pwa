import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { ActReceiptsSection } from './ActReceiptsSection.tsx';
import { takeable } from './useReceiptLink.ts';
import { actsApi } from '@/api/acts.ts';
import { projectReceiptsApi } from '@/api/projectReceipts.ts';
import { useOnline } from '@/lib/useOnline.ts';
import type { ProjectReceiptResponse, WorkActReceiptResponse } from '@/api/types.ts';

vi.mock('@/api/acts.ts', () => ({
  actsApi: {
    addReceiptFromObject: vi.fn((_a: string, id: string) => Promise.resolve({ id: 'n-' + id })),
    answerReceiptTwin: vi.fn(() => Promise.resolve({})),
    receiptFileUrl: (actId: string, receiptId: string) => `/api/acts/${actId}/receipts/${receiptId}/file`,
  },
}));
vi.mock('@/api/projectReceipts.ts', () => ({
  projectReceiptsApi: {
    list: vi.fn(),
    fileUrl: (projectId: string, id: string) => `/api/projects/${projectId}/receipts/${id}/file`,
  },
}));
vi.mock('@/api/photos.ts', () => ({
  photosApi: { list: vi.fn(() => Promise.resolve([])), fetchBlobUrl: vi.fn(() => Promise.resolve('blob:x')) },
}));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/useOnline.ts', async (orig) => ({
  ...(await orig<typeof import('@/lib/useOnline.ts')>()),
  useOnline: vi.fn(() => true),
}));

function objectReceipt(over: Partial<ProjectReceiptResponse> = {}): ProjectReceiptResponse {
  return { id: 'o1', label: 'Ринок', amount: 3000, issuedAt: '2026-12-02', hasPhoto: false, reimbursable: true,
    hasExpense: false, sortOrder: 0, ...over } as ProjectReceiptResponse;
}

function actReceipt(over: Partial<WorkActReceiptResponse> = {}): WorkActReceiptResponse {
  return { id: 'r1', label: 'Ринок', amount: 3000, returnedAmount: 0, issuedAt: '2026-12-03', hasPhoto: false,
    itemized: false, sortOrder: 0, ...over };
}

function renderSection(receipts: WorkActReceiptResponse[] = []) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return render(
    <ActReceiptsSection actId="a1" projectId="p1" receipts={receipts} signed={false} sent={false}
      queued={new Map()} onQueuedChanged={() => {}} toExpenses onToExpensesChange={() => {}}
      showPhotosInPdf onShowPhotosInPdfChange={() => {}} />,
    { wrapper },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useOnline).mockReturnValue(true);
  vi.mocked(projectReceiptsApi.list).mockResolvedValue({
    items: [
      objectReceipt(),
      objectReceipt({ id: 'o2', label: 'База', amount: 0, reimbursable: false }),
      objectReceipt({ id: 'billed', billedOnActId: 'x', billedOnActNumber: '1' }),
      objectReceipt({ id: 'inact', inOpenActId: 'y', inOpenActNumber: '2' }),
    ],
    reimbursableTotal: 3000, ownTotal: 0, unpricedCount: 1,
  });
});

describe('takeable', () => {
  it('leaves out what a signed act billed and what an open act already took', () => {
    expect(takeable([objectReceipt(), objectReceipt({ id: 'b', billedOnActId: 'x' }),
      objectReceipt({ id: 'c', inOpenActId: 'y' })]).map((r) => r.id)).toEqual(['o1']);
  });
});

describe('«Взяти з чеків обʼєкта»', () => {
  it('says how many papers are already on the object, above the camera', async () => {
    renderSection();
    expect(await screen.findByText(/На обʼєкті вже є 2 чеки/)).toBeTruthy();
  });

  it('the sheet lists the takeable ones, and one tap takes the ticked', async () => {
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: /Взяти з чеків обʼєкта/ }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Ринок')).toBeTruthy();
    expect(within(sheet).getByText('без суми')).toBeTruthy();
    expect(within(sheet).getByText(/моя витрата/)).toBeTruthy();
    expect(within(sheet).getAllByRole('button', { pressed: false })).toHaveLength(2);

    within(sheet).getAllByRole('button', { pressed: false }).forEach((b) => fireEvent.click(b));
    fireEvent.click(within(sheet).getByRole('button', { name: /Додати 2 чеки/ }));

    await waitFor(() => expect(actsApi.addReceiptFromObject).toHaveBeenCalledTimes(2));
    expect(vi.mocked(actsApi.addReceiptFromObject).mock.calls.map((c) => c[1])).toEqual(['o1', 'o2']);
  });

  it('offline the action is off, and says why', async () => {
    vi.mocked(useOnline).mockReturnValue(false);
    renderSection();
    const button = await screen.findByRole('button', { name: /Взяти з чеків обʼєкта/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Потрібен інтернет: фото копіюється на сервері/)).toBeTruthy();
  });
});

describe('«це той самий чек?»', () => {
  const asked = () => actReceipt({ possibleTwins: [{ projectReceiptId: 'o1', label: 'Ринок', amount: 3000,
    date: '2026-12-02', reimbursable: true }] });

  it('«Так, це він» links the act receipt to the object one', async () => {
    renderSection([asked()]);
    expect(await screen.findByText(/Схоже, цей чек уже є в чеках обʼєкта/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Так, це він' }));
    await waitFor(() => expect(actsApi.answerReceiptTwin).toHaveBeenCalledWith('a1', 'r1', 'o1'));
  });

  it('«Ні, інший» answers null — never asked again', async () => {
    renderSection([asked()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Ні, інший' }));
    await waitFor(() => expect(actsApi.answerReceiptTwin).toHaveBeenCalledWith('a1', 'r1', null));
  });

  it('a receipt taken from the object says so, and asks nothing', async () => {
    renderSection([actReceipt({ sourceProjectReceiptId: 'o1' })]);
    expect(await screen.findByText('Взято з чеків обʼєкта')).toBeTruthy();
    expect(screen.queryByText(/це він\?/)).toBeNull();
  });
});
