import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/lib/i18n.ts';
import { EstimateItemsBoard } from './EstimateItemsBoard.tsx';
import { moveToRoom, placeRoom, toRooms } from './estimateRooms.ts';
import type { EstimateItemResponse } from '@/api/types.ts';

/**
 * A consolidated estimate keeps its rooms (V232): a master rolled «Кухня», «Коридор», «Ванна» into
 * one estimate and the lines came out mixed — equal categories from different rooms merged and the
 * client could not tell which line was whose. The board now shows each room as its own small
 * estimate, with what it costs.
 */
const line = (over: Partial<EstimateItemResponse>): EstimateItemResponse => ({
  id: 'x', type: 'WORK', name: 'Позиція', category: null, unit: 'M2',
  quantity: 1, unitPrice: 100, lineTotal: 100, sortOrder: 0,
  measurementRefs: [], quantityManual: false,
  percentBaseKind: null, percentBaseItemId: null, baseDetached: false, baseOriginLabel: null, closedByActs: null,
  ...over,
});

const kitchenDemo = line({ id: 'k1', name: 'Демонтаж кухні', category: 'Демонтаж', room: 'Кухня', sortOrder: 0, lineTotal: 1000 });
const kitchenTile = line({ id: 'k2', name: 'Плитка кухні', category: 'Плитка', room: 'Кухня', sortOrder: 1, lineTotal: 2000 });
const bathDemo = line({ id: 'b1', name: 'Демонтаж ванни', category: 'Демонтаж', room: 'Ванна', sortOrder: 2, lineTotal: 500 });
const loose = line({ id: 'x1', name: 'Вивіз сміття', room: null, sortOrder: 3, lineTotal: 300 });

describe('toRooms', () => {
  it('is null on an ordinary estimate — it renders as before', () => {
    expect(toRooms([line({ id: 'a' }), line({ id: 'b', room: '  ' })])).toBeNull();
  });

  it('groups by room in the order the first line comes, the room-less lines last', () => {
    const rooms = toRooms([loose, bathDemo, kitchenTile, kitchenDemo])!;
    expect(rooms.map((r) => r.name)).toEqual(['Кухня', 'Ванна', null]);
    expect(rooms[0].items.map((i) => i.id)).toEqual(['k1', 'k2']);
  });
});

describe('placeRoom / moveToRoom', () => {
  it('a drag inside one room leaves every other room where it was', () => {
    const rooms = toRooms([kitchenDemo, kitchenTile, bathDemo])!;
    const arranged = placeRoom(rooms, rooms[0], [kitchenTile, kitchenDemo]);
    expect(arranged.map((i) => i.id)).toEqual(['k2', 'k1', 'b1']);
  });

  it('a moved line becomes the last line of its new room', () => {
    const moved = moveToRoom([kitchenDemo, kitchenTile, bathDemo, loose], 'k1', 'Ванна');
    expect(moved.map((i) => i.id)).toEqual(['k2', 'b1', 'k1', 'x1']);
    expect(moved.find((i) => i.id === 'k1')!.room).toBe('Ванна');
  });

  it('null takes a line out of every room', () => {
    const moved = moveToRoom([kitchenDemo, kitchenTile, bathDemo], 'k2', null);
    expect(moved.find((i) => i.id === 'k2')!.room).toBeNull();
  });
});

describe('EstimateItemsBoard — rooms', () => {
  it('shows each room with its total, the same category once per room', () => {
    render(
      <EstimateItemsBoard
        estimateId="rollup"
        items={[kitchenDemo, kitchenTile, bathDemo, loose]}
        signed={false}
        onEdit={vi.fn()}
        onArrange={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Кухня' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Ванна' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Інше' })).toBeTruthy();
    expect(screen.getByText('Разом по приміщенню «Кухня»')).toBeTruthy();
    // «Демонтаж» is a section in BOTH rooms — never one merged section.
    expect(screen.getAllByText('Демонтаж')).toHaveLength(2);
  });

  it('a room\'s own «Додати позицію» adds into that room', () => {
    const onAddInRoom = vi.fn();
    render(
      <EstimateItemsBoard
        estimateId="rollup"
        items={[kitchenDemo, bathDemo]}
        signed={false}
        onEdit={vi.fn()}
        onArrange={vi.fn()}
        onAddInRoom={onAddInRoom}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '+ Додати позицію: Ванна' }));
    expect(onAddInRoom).toHaveBeenCalledWith('Ванна');
  });

  it('a signed estimate offers no add', () => {
    render(
      <EstimateItemsBoard
        estimateId="rollup"
        items={[kitchenDemo, bathDemo]}
        signed
        onEdit={vi.fn()}
        onArrange={vi.fn()}
        onAddInRoom={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /Додати позицію/ })).toBeNull();
  });
});
