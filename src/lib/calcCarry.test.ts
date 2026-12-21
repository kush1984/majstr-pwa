import { describe, it, expect, beforeEach } from 'vitest';
import { CARRY_TTL_MS, carryTrade, clearCarry, readCarry, saveCarry, type PublicCalculator } from './calcCarry.ts';

beforeEach(() => localStorage.clear());

describe('calcCarry — the calculation through sign-up', () => {
  it('keeps what the page sent, with an object id minted once', () => {
    saveCarry('TILE', { area: 12.5, format: 'T300X600' }, 1000);
    const carry = readCarry(2000);
    expect(carry?.calculator).toBe('TILE');
    expect(carry?.inputs).toEqual({ area: 12.5, format: 'T300X600' });
    expect(carry?.objectId).toMatch(/^[0-9a-f-]{36}$/);
    expect(readCarry(3000)?.objectId).toBe(carry?.objectId);
  });

  it('lives 24 hours, then is gone', () => {
    saveCarry('DRYWALL', { area: 8 }, 0);
    expect(readCarry(CARRY_TTL_MS)).not.toBeNull();
    expect(readCarry(CARRY_TTL_MS + 1)).toBeNull();
    expect(localStorage.getItem('majstr.calcCarry')).toBeNull();
  });

  it('is erased once used', () => {
    saveCarry('SCREED', { area: 18 });
    clearCarry();
    expect(readCarry()).toBeNull();
  });

  it('a damaged entry reads as nothing', () => {
    localStorage.setItem('majstr.calcCarry', '{not json');
    expect(readCarry()).toBeNull();
  });

  it('ticks the trade whose catalog holds the main position', () => {
    const at = (calculator: PublicCalculator, inputs: Record<string, unknown> = {}) =>
      carryTrade({ calculator, inputs, savedAt: 0, objectId: 'x' });
    expect(at('TILE')).toBe('TILING');
    expect(at('DRYWALL')).toBe('DRYWALL');
    expect(at('SCREED')).toBe('FLOORING');
    expect(at('PLASTER', { plaster: 'GYPSUM' })).toBe('PAINTER');
    expect(at('PLASTER', { plaster: 'CEMENT_LIME' })).toBe('TILING');
    expect(at('CONCRETE')).toBe('BUILDER');
    expect(at('GAS_BLOCK')).toBe('BUILDER');
    expect(carryTrade(null)).toBeNull();
  });
});
