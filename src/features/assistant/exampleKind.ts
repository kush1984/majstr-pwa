import type { Trade } from '@/api/types.ts';

export type ExampleKind = 'TILING' | 'PAINTER' | 'ELECTRICAL' | 'PLUMBING';

const ORDER: ExampleKind[] = ['TILING', 'PAINTER', 'ELECTRICAL', 'PLUMBING'];

/**
 * «Спробувати на прикладі» and the home card's example follow his trade (review 5, 2026-12-24): tiles, painting /
 * plaster, electrics, plumbing — in this order; none of them → tiles. The backend's `AssistantService.Example.forTrades`
 * is the same rule, and `assistant.tell.examplePhrase.<kind>` says what its example «says» — change both together.
 */
export function exampleKind(trades: readonly Trade[] | undefined): ExampleKind {
  return ORDER.find((k) => trades?.includes(k)) ?? 'TILING';
}
