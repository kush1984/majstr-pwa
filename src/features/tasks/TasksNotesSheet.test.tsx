import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { TasksNotesSheet } from './TasksNotesSheet.tsx';
import { notesApi } from '@/api/notes.ts';
import { tasksApi } from '@/api/tasks.ts';
import type { NoteResponse, TaskResponse } from '@/api/types.ts';
import { asButton } from '@/test/dom.ts';

vi.mock('@/api/notes.ts', () => ({
  notesApi: { list: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/api/tasks.ts', () => ({
  tasksApi: { list: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));

const note = (over: Partial<NoteResponse> = {}): NoteResponse => ({
  id: 'n1',
  title: 'Архітектор Олег',
  phone: '067 123 45 67',
  body: 'ключі в консьєржа\nстояк до 9:00',
  createdAt: '2026-07-16T10:00:00Z',
  updatedAt: '2026-07-16T10:00:00Z',
  ...over,
});

const task = (over: Partial<TaskResponse> = {}): TaskResponse => ({
  id: 't1',
  body: 'замовити двері',
  done: false,
  createdAt: '2026-07-16T10:00:00Z',
  ...over,
});

function renderSheet(readOnly = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  render(<TasksNotesSheet open onClose={() => {}} objectId="p1" readOnly={readOnly} />, { wrapper });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(tasksApi.list).mockResolvedValue([]);
  vi.mocked(notesApi.list).mockResolvedValue([]);
});

describe('TasksNotesSheet', () => {
  it('one sheet holds both: the tasks on top, the notes under them', async () => {
    vi.mocked(tasksApi.list).mockResolvedValue([task()]);
    vi.mocked(notesApi.list).mockResolvedValue([note()]);
    renderSheet();

    expect(await screen.findByText('замовити двері')).toBeTruthy();
    expect(await screen.findByText('Архітектор Олег')).toBeTruthy();
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings.indexOf('☑️ Що треба зробити')).toBeLessThan(headings.indexOf('📝 Нотатки'));
  });

  it('renders a note with a title and a tel: call chip (spaces stripped from the href)', async () => {
    vi.mocked(notesApi.list).mockResolvedValue([note()]);
    renderSheet();

    await waitFor(() => expect(screen.getByText('Архітектор Олег')).toBeTruthy());
    // Body keeps its line breaks (pre-wrap) — the text node holds the newline.
    expect(screen.getByText(/ключі в консьєржа/)).toBeTruthy();
    const call = screen.getByRole('link', { name: /067 123 45 67/ });
    expect(call.getAttribute('href')).toBe('tel:0671234567');
  });

  it('both empty: ONE hint for both halves, not two empty states', async () => {
    renderSheet();

    expect(await screen.findByText(/Тут — що треба зробити на обʼєкті/)).toBeTruthy();
    expect(screen.queryByText('Задач немає')).toBeNull();
    expect(screen.queryByText(/Тут зручно тримати контакти/)).toBeNull();
    // The task field and «+ Нотатка» are still right there.
    expect(screen.getByPlaceholderText('Напр. «замовити двері»')).toBeTruthy();
    expect(screen.getByRole('button', { name: '+ Нотатка' })).toBeTruthy();
  });

  it('tasks but no notes: the notes half teaches with an example', async () => {
    vi.mocked(tasksApi.list).mockResolvedValue([task()]);
    renderSheet();

    expect(await screen.findByText(/«ключі в консьєржа»/)).toBeTruthy();
    expect(screen.queryByText(/Тут — що треба зробити на обʼєкті/)).toBeNull();
  });

  it('adds a note with only body (title & phone optional)', async () => {
    vi.mocked(notesApi.add).mockResolvedValue(note({ id: 'n2', title: null, phone: null, body: 'просто текст' }));
    renderSheet();

    await waitFor(() => expect(screen.getByRole('button', { name: '+ Нотатка' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '+ Нотатка' }));

    // Save stays disabled until the body has content.
    const save = screen.getByRole('button', { name: 'Зберегти' });
    expect(asButton(save).disabled).toBe(true);

    fireEvent.change(screen.getByPlaceholderText(/Текст нотатки/), { target: { value: 'ключі в консьєржа' } });
    expect(asButton(screen.getByRole('button', { name: 'Зберегти' })).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти' }));

    await waitFor(() => expect(notesApi.add).toHaveBeenCalledTimes(1));
    // The third argument is the client-generated id: notes are authored offline-first, so the
    // add carries an idempotency key and a replay returns the existing note instead of a copy.
    expect(notesApi.add).toHaveBeenCalledWith(
      'p1', { title: null, phone: null, body: 'ключі в консьєржа' }, expect.any(String));
  });

  it('read-only (terminal object stage): both are viewable but nothing can be added or edited', async () => {
    vi.mocked(tasksApi.list).mockResolvedValue([task()]);
    vi.mocked(notesApi.list).mockResolvedValue([note()]);
    renderSheet(true);

    // What exists still renders — access to it is never taken away.
    await waitFor(() => expect(screen.getByText('Архітектор Олег')).toBeTruthy());
    expect(screen.getByText('замовити двері')).toBeTruthy();
    // …but the create + per-row edit/delete controls are gone.
    expect(screen.queryByRole('button', { name: '+ Нотатка' })).toBeNull();
    expect(screen.queryByPlaceholderText('Напр. «замовити двері»')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Редагувати' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Видалити' })).toBeNull();
  });
});
