import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@/lib/i18n.ts';
import { ProjectCard } from './ProjectCard.tsx';
import type { ObjectStage, ProjectResponse } from '@/api/types.ts';

vi.mock('@/api/messageLink.ts', () => ({
  messageLinkApi: { state: vi.fn(), revoke: vi.fn() },
}));
vi.mock('@/api/projects.ts', () => ({
  projectsApi: { setStatus: vi.fn() },
}));
vi.mock('@/hooks/useToast.ts', () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

function project(overrides: Partial<ProjectResponse> = {}): ProjectResponse {
  return {
    id: 'p1', name: 'Хата', address: 'вул. 1', status: 'DRAFT', stage: 'ASSESSMENT',
    description: null, clientId: null, clientFullName: null,
    latestEstimateTotal: null, estimateStatus: null, unreadQuestions: 0,
    completedAt: null, createdAt: '', updatedAt: '',
    ...overrides,
  };
}

function renderCard(p: ProjectResponse) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><ProjectCard project={p} /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ProjectCard — the badge shows the ONE derived stage (object-status-unification)', () => {
  it('shows «Чернетка» for ASSESSMENT even with no estimate yet', () => {
    renderCard(project({ stage: 'ASSESSMENT', estimateStatus: null }));
    expect(screen.getByText('Чернетка')).toBeTruthy();
  });

  it('shows «В роботі» once there is a SIGNED estimate — not the estimate\'s own status label', () => {
    // The exact bug this replaces: an estimate-driven badge would have shown "Підписано" here
    // instead of the object-level stage.
    renderCard(project({ stage: 'IN_PROGRESS', estimateStatus: 'SIGNED', latestEstimateTotal: 1000 }));
    expect(screen.getByText('В роботі')).toBeTruthy();
    expect(screen.queryByText('Підписано')).toBeNull();
  });

  it('shows «Очікує» for PENDING_SIGNATURE (a SENT estimate, none signed)', () => {
    renderCard(project({ stage: 'PENDING_SIGNATURE', estimateStatus: 'SENT' }));
    expect(screen.getByText('Очікує')).toBeTruthy();
  });

  it('shows «Скасовано» for a CANCELLED object regardless of its estimate status', () => {
    renderCard(project({ stage: 'CANCELLED', estimateStatus: 'SIGNED' }));
    expect(screen.getByText('Скасовано')).toBeTruthy();
  });

  it('says «Лише перегляд» on an object the plan leaves view-only, and nothing on an ordinary one', () => {
    const { unmount } = renderCard(project({ readOnly: true }));
    expect(screen.getByTestId('read-only-badge').textContent).toContain('Лише перегляд');
    unmount();
    renderCard(project());
    expect(screen.queryByTestId('read-only-badge')).toBeNull();
  });

  const stages: ObjectStage[] = ['ASSESSMENT', 'PENDING_SIGNATURE', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
  it.each(stages)('renders a badge for every stage (%s) without crashing', (stage) => {
    renderCard(project({ stage }));
    expect(screen.getByText('Хата')).toBeTruthy();
  });
});

describe('ProjectCard — «Очікує оплату» (V238)', () => {
  it('says the stage and how much the client still owes, right on the card', () => {
    renderCard(project({ status: 'AWAITING_PAYMENT', stage: 'AWAITING_PAYMENT', clientOwes: 12500 }));
    expect(screen.getByText('Очікує оплату')).toBeTruthy();
    expect(screen.getByTestId('client-owes').textContent?.replace(/\s+/g, ' ')).toMatch(/Клієнт винен 12 500/);
  });

  it('no debt line on any other stage', () => {
    renderCard(project({ stage: 'COMPLETED', clientOwes: null }));
    expect(screen.queryByTestId('client-owes')).toBeNull();
  });
});

describe('ProjectCard — «Роботи N % · Оплата N %» on an object «В роботі» (object-card-progress)', () => {
  it('shows both shares of «За договором», a full payment over unfinished work included', () => {
    renderCard(project({ stage: 'IN_PROGRESS', progress: { contracted: 10000, done: 6000, paid: 10000 } }));
    const line = screen.getByTestId('card-progress');
    expect(line.textContent).toContain('Роботи 60%');
    expect(line.textContent).toContain('Оплата 100%');
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
  });

  it('nothing without a contract, and nothing on any other stage', () => {
    renderCard(project({ stage: 'IN_PROGRESS', progress: null }));
    expect(screen.queryByTestId('card-progress')).toBeNull();
    renderCard(project({ stage: 'COMPLETED', progress: { contracted: 10000, done: 10000, paid: 10000 } }));
    expect(screen.queryByTestId('card-progress')).toBeNull();
  });
});
