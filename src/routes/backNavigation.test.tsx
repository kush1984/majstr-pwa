import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { createBrowserRouter, Outlet, RouterProvider, useLocation, useNavigate, type RouteObject } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { AssistantPage } from '@/features/assistant/AssistantPage.tsx';
import { AssistantResumeCard } from '@/features/assistant/AssistantResumeCard.tsx';
import { assistantApi } from '@/api/assistant.ts';
import type { AssistantView } from '@/api/types.ts';
import { ME_QUERY_KEY } from '@/features/auth/useMe.ts';
import { aUser } from '@/test/factories.ts';
import { useGoBack } from '@/hooks/useGoBack.ts';
import { routes } from '@/lib/config.ts';

vi.mock('@/api/assistant.ts', () => ({
  assistantApi: {
    start: vi.fn(), get: vi.fn(), open: vi.fn(), run: vi.fn(), chooseProject: vi.fn(), toCheck: vi.fn(), back: vi.fn(),
    summary: vi.fn(() => Promise.resolve({ triedAny: true })), dismiss: vi.fn(() => Promise.resolve()),
  },
}));
vi.mock('@/api/projects.ts', () => ({ projectsApi: { get: vi.fn(() => Promise.resolve({ id: 'p1', name: 'Садова 14' })), list: vi.fn(() => Promise.resolve([])) } }));
vi.mock('@/api/upgrade.ts', () => ({ upgradeApi: { click: vi.fn(() => Promise.resolve()) } }));
vi.mock('@/lib/posthog.ts', () => ({ track: vi.fn() }));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

/**
 * «←» = the system «Назад» (owner, 2026-12-25), with the REAL browser router: «Помічник» is the real page, the
 * other screens are stand-ins whose «←» is the same `useGoBack(fallback)` the real pages use (the source check at
 * the bottom holds every real page to it).
 */
const priced: AssistantView = {
  id: 's1', step: 'PRICE', waitingEmail: false, heardNothing: false, positions: 1, sections: [], approximate: [],
  questions: [], startedAt: '2026-12-25T10:00:00Z', projectId: 'p1', projectName: 'Садова 14', estimateId: 'e1',
  worksTotal: 18000,
};

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

function Home() {
  const navigate = useNavigate();
  return (
    <>
      <h1>Головна</h1>
      <button type="button" onClick={() => void navigate(routes.assistant)}>Порахувати</button>
      <button type="button" onClick={() => void navigate(routes.newObject)}>Новий обʼєкт</button>
      <button type="button" onClick={() => void navigate(routes.project('p1'))}>Обʼєкт</button>
      <AssistantResumeCard />
    </>
  );
}

/** A full-screen page: its «←» and nothing else. */
function Screen({ title, fallback, children }: { title: string; fallback: string; children?: React.ReactNode }) {
  const goBack = useGoBack(fallback);
  return (
    <>
      <button type="button" aria-label="Назад" onClick={goBack}>←</button>
      <h1>{title}</h1>
      {children}
    </>
  );
}

function ObjectPage() {
  const navigate = useNavigate();
  return (
    <Screen title="Обʼєкт" fallback={routes.projects}>
      {/* The real page writes its tab with replace (ProjectDetailPage.setTab). */}
      <button type="button" onClick={() => void navigate({ search: '?tab=acts' }, { replace: true })}>Акти</button>
      <button type="button" onClick={() => void navigate(routes.act('a1'))}>Відкрити акт</button>
    </Screen>
  );
}

const appRoutes: RouteObject[] = [{
  element: <><Outlet /><Where /></>,
  children: [
    { path: routes.home, element: <Home /> },
    { path: routes.projects, element: <h1>Обʼєкти</h1> },
    { path: routes.newObject, element: <Screen title="Новий обʼєкт" fallback={routes.projects} /> },
    { path: '/projects/assistant', element: <AssistantPage /> },
    { path: '/projects/assistant/:sessionId', element: <AssistantPage /> },
    { path: '/projects/:id', element: <ObjectPage /> },
    { path: '/estimates/:id', element: <Screen title="Кошторис" fallback={routes.project('p1')} /> },
    { path: '/acts/:id', element: <Screen title="Акт" fallback={`${routes.project('p1')}?tab=acts`} /> },
  ],
}];

function start(path: string) {
  window.history.replaceState(null, '', path);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(ME_QUERY_KEY, aUser({ emailVerified: true, fullName: 'Андрій' }));
  const router = createBrowserRouter(appRoutes);
  render(<QueryClientProvider client={qc}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const where = () => screen.getByTestId('where').textContent;
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
/** The phone's own «Назад», then where it landed — waited for, never a fixed pause (the full run is slow). */
const systemBackLandsOn = async (path: string) => {
  act(() => window.history.back());
  // The phone's «Назад» from the first screen of ours goes nowhere: the screen stays — still checked a moment later.
  await new Promise((r) => setTimeout(r, 50));
  await waitFor(() => expect(where()).toBe(path));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(assistantApi.open).mockResolvedValue(null);
  vi.mocked(assistantApi.get).mockResolvedValue(priced);
});
afterEach(() => cleanup());

describe('«←» = the system «Назад» (owner, 2026-12-25)', () => {
  it('головна → Порахувати → «←» → головна, and «Назад» does not bring «Розкажіть» back', async () => {
    start('/');
    fireEvent.click(screen.getByRole('button', { name: 'Порахувати' }));
    await waitFor(() => expect(where()).toBe('/projects/assistant'));
    back();
    await waitFor(() => expect(where()).toBe('/'));
    await systemBackLandsOn('/');
  });

  it('головна → Новий обʼєкт → «←» → головна (not the objects list)', async () => {
    start('/');
    fireEvent.click(screen.getByRole('button', { name: 'Новий обʼєкт' }));
    await screen.findByRole('heading', { name: 'Новий обʼєкт' });
    back();
    await waitFor(() => expect(where()).toBe('/'));
    await systemBackLandsOn('/');
  });

  it('головна → обʼєкт → «←» → головна', async () => {
    start('/');
    fireEvent.click(screen.getByRole('button', { name: 'Обʼєкт' }));
    await screen.findByRole('heading', { name: 'Обʼєкт' });
    back();
    await waitFor(() => expect(where()).toBe('/'));
  });

  it('Ціна → повний кошторис → «←» → Ціна again', async () => {
    const router = start('/');
    await act(() => router.navigate('/projects/assistant/s1'));
    fireEvent.click(await screen.findByRole('link', { name: 'Відкрити повний кошторис' }));
    await screen.findByRole('heading', { name: 'Кошторис' });
    back();
    await waitFor(() => expect(where()).toBe('/projects/assistant/s1'));
    await screen.findByRole('link', { name: 'Відкрити повний кошторис' });
  });

  it('головна → Продовжити → «←» on Ціна → головна', async () => {
    vi.mocked(assistantApi.open).mockResolvedValue(priced);
    start('/');
    fireEvent.click(await screen.findByRole('button', { name: /Продовжити/ }));
    await screen.findByRole('link', { name: 'Відкрити повний кошторис' });
    back();
    await waitFor(() => expect(where()).toBe('/'));
  });

  it('a run just made from the home screen: «←» on Ціна → its object, REPLACING the run — «Назад» then goes home', async () => {
    vi.mocked(assistantApi.start).mockResolvedValue(priced);
    const router = start('/');
    await act(() => router.navigate('/projects/assistant?mode=text'));
    const field = await screen.findByLabelText('Що робимо');
    fireEvent.change(field, { target: { value: 'Садова 14, ванна' } });
    fireEvent.click(screen.getByRole('button', { name: 'Скласти ціну ›' }));
    await screen.findByRole('link', { name: 'Відкрити повний кошторис' });
    expect(where()).toBe('/projects/assistant/s1');
    back();
    await waitFor(() => expect(where()).toBe('/projects/p1'));
    await systemBackLandsOn('/');
  });

  it('a link opened straight away (no history of ours) → the fallback, replacing the screen', async () => {
    start('/acts/a1');
    back();
    await waitFor(() => expect(where()).toBe('/projects/p1?tab=acts'));
    expect((window.history.state as { idx?: number }).idx).toBe(0);
  });

  it('обʼєкт (вкладка «Акти») → акт → «←» → the same tab', async () => {
    start('/');
    fireEvent.click(screen.getByRole('button', { name: 'Обʼєкт' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Акти' }));
    await waitFor(() => expect(where()).toBe('/projects/p1?tab=acts'));
    fireEvent.click(screen.getByRole('button', { name: 'Відкрити акт' }));
    await screen.findByRole('heading', { name: 'Акт' });
    back();
    await waitFor(() => expect(where()).toBe('/projects/p1?tab=acts'));
  });
});

/** Every full-screen page's «←» goes through useGoBack: a push in one place and -1 in another make the circle. */
describe('every «←» is useGoBack', () => {
  const pages = [
    'features/assistant/AssistantPage.tsx', 'features/assistant/SketchEstimatePage.tsx',
    'features/projects/NewObjectPage.tsx', 'features/projects/ProjectDetailPage.tsx',
    'features/estimate/EstimateEditorPage.tsx', 'features/estimate/EstimateImportPage.tsx',
    'features/acts/ActEditorPage.tsx', 'features/economy/ManualClosePage.tsx',
    'features/materials/MaterialCalculatorPage.tsx', 'features/materials/TileLayoutPage.tsx',
    'features/shopping/ShoppingListPage.tsx', 'features/receipts/ProjectReceiptsPage.tsx',
    'features/cash/CashFlowPage.tsx', 'features/inbox/InboxPage.tsx', 'features/transfer/TransferPage.tsx',
    'features/catalog/PriceListPage.tsx', 'features/photos/markup/PhotoMarkupPage.tsx',
    'features/nudges/NudgeSettingsPage.tsx', 'features/assistant/AssistantMemoryPage.tsx',
    'features/legal/PrivacyPage.tsx', 'features/legal/OfferPage.tsx',
  ];
  it.each(pages)('%s', (page) => {
    const src = readFileSync(resolve(__dirname, '..', page), 'utf8');
    expect(src).toContain('useGoBack(');
    expect(src).not.toMatch(/navigate\(-1\)/);
  });
});
