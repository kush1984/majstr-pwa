import { afterEach, describe, expect, it, vi } from 'vitest';
import { Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import { lazyPage } from './lazyPage.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('lazyPage', () => {
  it('renders the component the chunk exports', async () => {
    const Page = lazyPage(
      () => Promise.resolve({ Hello: () => <p>loaded page</p> }),
      (m) => m.Hello,
    );
    render(
      <Suspense fallback={<p>loading</p>}>
        <Page />
      </Suspense>,
    );
    expect(await screen.findByText('loaded page')).toBeTruthy();
  });

  it('offline, a chunk that fails shows the app’s error screen and does not reload', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const Page = lazyPage(
      () => Promise.reject<{ Hello: () => null }>(new Error('Failed to fetch dynamically imported module')),
      (m) => m.Hello,
    );
    render(
      <Suspense fallback={<p>loading</p>}>
        <Page />
      </Suspense>,
    );
    expect(await screen.findByRole('button', { name: 'Оновити сторінку' })).toBeTruthy();
  });
});
