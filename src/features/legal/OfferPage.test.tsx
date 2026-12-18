import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@/lib/i18n.ts';
import { OfferPage } from './OfferPage.tsx';
import { FREE_LIMITS, PLAN_PRICES } from '@/features/plan/planPrices.ts';
import { routes } from '@/lib/config.ts';

function renderPage() {
  return render(
    <MemoryRouter>
      <OfferPage />
    </MemoryRouter>,
  );
}

describe('OfferPage', () => {
  it('prints the prices from planPrices.ts, the mirrored pair with the backend', () => {
    const { container } = renderPage();
    const text = container.textContent ?? '';

    expect(text).toContain(`1 місяць (30 днів) — ${PLAN_PRICES.proMonth} ₴`);
    expect(text).toContain(`6 місяців (180 днів) — ${PLAN_PRICES.proHalfYear} ₴`);
    expect(text).toContain(`12 місяців (360 днів) — ${PLAN_PRICES.proYear} ₴`);
    expect(text).toContain(`${PLAN_PRICES.oneObject} ₴`);
    expect(text).toContain(`до ${FREE_LIMITS.objects} об'єктів`);
  });

  it('states what a recurring charge needs: sum, timing, reminder, how to switch off, refunds', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: '6. Автопродовження (регулярні списання)' })).toBeTruthy();
    expect(screen.getByText(/за 1 день до кінця оплаченого періоду/)).toBeTruthy();
    expect(screen.getByText(/приблизно за 3 дні до списання/)).toBeTruthy();
    expect(screen.getByText(/через 1 і через 3 дні після першої/)).toBeTruthy();
    expect(screen.getByText(/«Профіль» → «Вимкнути автопродовження»/)).toBeTruthy();
    expect(screen.getByText(/протягом 14\s+днів після списання/)).toBeTruthy();
  });

  it('names the seller as the e-commerce law asks and links the privacy policy', () => {
    const { container } = renderPage();
    const text = container.textContent ?? '';

    expect(text).toContain('ФОП Кушка Андрій Юліанович');
    expect(text).toContain('РНОКПП 3102907410');
    expect(text).toContain('м. Добромиль');
    expect(screen.getAllByRole('link', { name: /Політиц|Політику/ })[0].getAttribute('href')).toBe(routes.privacy);
  });

  it('is served as a page of its own on the static host', () => {
    const redirects = readFileSync(resolve(__dirname, '../../../public/_redirects'), 'utf8');
    expect(redirects).toMatch(/^\/oferta\s+\/\s+200$/m);
    expect(routes.offer).toBe('/oferta');
  });
});
