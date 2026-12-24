import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/lib/i18n.ts';
import { ProPlusSheet } from './ProPlusSheet.tsx';
import { upgradeApi } from '@/api/upgrade.ts';

vi.mock('@/api/upgrade.ts', () => ({
  upgradeApi: { click: vi.fn(() => Promise.resolve()), interest: vi.fn(() => Promise.resolve()) },
}));
vi.mock('@/hooks/useToast.ts', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

beforeEach(() => vi.clearAllMocks());

describe('PRO+ — готуємо (iteration-assistant-5)', () => {
  it('says what is coming, names no price, and «Хочу спробувати першим» is a PRO_PLUS click', () => {
    render(<ProPlusSheet open onClose={() => undefined} />);
    expect(screen.getByText('Дизайн-проєкт → кошториси')).toBeTruthy();
    expect(screen.getByText('Розбір після об\'єкта')).toBeTruthy();
    expect(screen.getByText('Нічого не списуємо. Напишемо, коли відкриємо.')).toBeTruthy();
    expect(screen.queryByText(/₴|грн/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Хочу спробувати першим' }));
    expect(upgradeApi.click).toHaveBeenCalledWith('PRO_PLUS');
    expect(screen.getByText(/Записали!/)).toBeTruthy();
  });

  it('the wish goes with its trigger; no wish — nothing more is sent', () => {
    const onClose = vi.fn();
    const { unmount } = render(<ProPlusSheet open onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Хочу спробувати першим' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'дизайн-проєкт на 3 поверхи' } });
    fireEvent.click(screen.getByRole('button', { name: 'Надіслати' }));
    expect(upgradeApi.interest).toHaveBeenCalledWith('дизайн-проєкт на 3 поверхи', 'PRO_PLUS');
    expect(onClose).toHaveBeenCalled();
    unmount();

    vi.clearAllMocks();
    render(<ProPlusSheet open onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Хочу спробувати першим' }));
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(upgradeApi.interest).not.toHaveBeenCalled();
  });
});
