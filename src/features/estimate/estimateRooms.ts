import type { EstimateItemResponse } from '@/api/types.ts';

/**
 * A room of a consolidated estimate (V232): its name (null = the lines no room claims) and its lines.
 */
export interface Room {
  name: string | null;
  items: EstimateItemResponse[];
}

/**
 * The lines by room, rooms in the order their first line comes, the room-less lines last. Null for an
 * ordinary estimate — no line has a room — which then renders exactly as it always did.
 *
 * Mirrors `EstimatePdfService.rooms` and the portal's `toRooms`, so the board, the PDF and the client's
 * page show the same rooms in the same order.
 */
export function toRooms(items: EstimateItemResponse[]): Room[] | null {
  if (!items.some((i) => i.room?.trim())) return null;
  const sorted = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const rooms: Room[] = [];
  const byName = new Map<string, Room>();
  const roomless: EstimateItemResponse[] = [];
  for (const item of sorted) {
    const name = item.room?.trim();
    if (!name) {
      roomless.push(item);
      continue;
    }
    let room = byName.get(name);
    if (!room) {
      room = { name, items: [] };
      byName.set(name, room);
      rooms.push(room);
    }
    room.items.push(item);
  }
  if (roomless.length > 0) rooms.push({ name: null, items: roomless });
  return rooms;
}

/**
 * The whole estimate after one room's lines were rearranged: that room takes the new order, every
 * other room keeps its own, rooms stay where they are.
 */
export function placeRoom(rooms: Room[], room: Room, arranged: EstimateItemResponse[]): EstimateItemResponse[] {
  return rooms.flatMap((r) => (r === room ? arranged : r.items));
}

/**
 * The whole estimate with one line moved into another room (null = out of every room), as the last
 * line of that room — where a master looks for what he just moved.
 */
export function moveToRoom(
  items: EstimateItemResponse[], itemId: string, room: string | null,
): EstimateItemResponse[] {
  const moved = items.find((i) => i.id === itemId);
  if (!moved) return items;
  const rest = [...items].sort((a, b) => a.sortOrder - b.sortOrder).filter((i) => i.id !== itemId);
  const key = (i: EstimateItemResponse) => i.room?.trim() || null;
  let last = -1;
  rest.forEach((i, idx) => { if (key(i) === room) last = idx; });
  const at = last < 0 ? rest.length : last + 1;
  return [...rest.slice(0, at), { ...moved, room }, ...rest.slice(at)];
}
