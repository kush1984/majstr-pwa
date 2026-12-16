import { describe, it, expect } from 'vitest';
import { shareUrl, sharedCalc } from './calcShare.ts';

describe('«Надіслати розрахунок» — a link that reopens the result', () => {
  it('carries the form\'s answers and go=1, nothing else', () => {
    const url = shareUrl('https://majstr.pro', '/kalkulyator-plytky', {
      area: 12.5, wastePercent: 10, format: 'T300X600', layout: 'STRAIGHT', jointMm: 3,
      email: 'm@x.ua', phone: '+380', name: 'Олена',
    });
    expect(url).toBe('https://majstr.pro/kalkulyator-plytky?area=12.5&wastePercent=10&jointMm=3&format=T300X600&layout=STRAIGHT&go=1');
    expect(url).not.toMatch(/email|phone|name|%40/);
  });

  it('reads back exactly what it wrote', () => {
    const inputs = { area: 18, thicknessMm: 50, perimeter: 17, screed: 'CEMENT', withMesh: true, withFilm: false };
    const back = sharedCalc(new URL(shareUrl('https://majstr.pro', '/kalkulyator-styazhky', inputs)).search);
    expect(back).toEqual({
      numbers: { area: 18, perimeter: 17, thicknessMm: 50 },
      words: { screed: 'CEMENT' },
      flags: { withMesh: true },
      go: true,
    });
  });

  it('ignores anything that is not a positive number or an enum word', () => {
    const back = sharedCalc('?area=-3&perimeter=abc&format=<script>&work=CEILING&go=0');
    expect(back.numbers).toEqual({});
    expect(back.words).toEqual({ work: 'CEILING' });
    expect(back.go).toBe(false);
  });
});
