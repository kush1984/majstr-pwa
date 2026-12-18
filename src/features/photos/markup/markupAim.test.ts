import { describe, it, expect } from 'vitest';
import { aim } from './markupAim.ts';
import { editorReducer, initialState, type EditorAction, type EditorState } from './editorState.ts';
import type { MarkupLayer } from './markupModel.ts';

const layer = (items: MarkupLayer['items'] = []): MarkupLayer =>
  ({ v: 2, w: 1000, h: 800, unit: 'm', items } as unknown as MarkupLayer);
const socket = (id: string, x: number, y: number) =>
  ({ id, kind: 'point', p: { x, y }, type: 'socket', color: 'blue' }) as MarkupLayer['items'][number];
const opts = { straight: false, corner: false };

/** Where «＋» lands is the spot the screen showed (owner, 2026-12-12). */
describe('aim — guides to what is already placed', () => {
  it('a second socket a few pixels off the first one\'s height lands AT that height, with its guide', () => {
    const a = aim(layer([socket('s1', 100, 300)]), null, { x: 600, y: 306 }, 30, opts);
    expect(a.p).toEqual({ x: 600, y: 300 });
    expect(a.guideY).toEqual({ x: 100, y: 300 });
    expect(a.guideX).toBeNull();
  });

  it('beyond a third of a finger nothing pulls — a weak snap, never a jump', () => {
    const a = aim(layer([socket('s1', 100, 300)]), null, { x: 600, y: 315 }, 30, opts);
    expect(a.p).toEqual({ x: 600, y: 315 });
    expect(a.guideY).toBeNull();
  });

  it('the spot ON an element is not a guide to itself', () => {
    const a = aim(layer([socket('s1', 100, 300)]), null, { x: 104, y: 303 }, 30, opts);
    expect(a.p).toEqual({ x: 104, y: 303 });
    expect(a.guideX).toBeNull();
    expect(a.guideY).toBeNull();
  });

  it('a route corner on a socket lands ON it', () => {
    const a = aim(layer([socket('s1', 100, 300)]), [{ x: 400, y: 300 }], { x: 110, y: 290 }, 30,
      { straight: false, corner: true });
    expect(a).toMatchObject({ p: { x: 100, y: 300 }, onPoint: true });
  });

  it('of two sockets side by side, the corner lands on the NEAREST — not on the one placed last', () => {
    // owner, 2026-12-18: the drop from the corner ran aslant onto the newer socket, past the one under it
    const two = layer([socket('s5', 277, 1247), socket('s6', 337, 1247)]);
    const a = aim(two, [{ x: 277, y: 817 }], { x: 281, y: 1245 }, 80, { straight: true, corner: true });
    expect(a).toMatchObject({ p: { x: 277, y: 1247 }, onPoint: true });
  });
});

describe('«Рівно» — every leg level or plumb', () => {
  const route = [{ x: 100, y: 100 }];

  it('off: a leg is levelled only when it is within 6° of level', () => {
    expect(aim(layer(), route, { x: 500, y: 120 }, 30, { straight: false, corner: true }).p).toEqual({ x: 500, y: 100 });
    expect(aim(layer(), route, { x: 500, y: 300 }, 30, { straight: false, corner: true }).p).toEqual({ x: 500, y: 300 });
  });

  it('on: the leg goes along its longer side, whatever the angle', () => {
    expect(aim(layer(), route, { x: 500, y: 300 }, 30, { straight: true, corner: true }).p).toEqual({ x: 500, y: 100 });
    expect(aim(layer(), route, { x: 300, y: 600 }, 30, { straight: true, corner: true }).p).toEqual({ x: 100, y: 600 });
  });

  it('on: the free end still lines up with a socket', () => {
    const a = aim(layer([socket('s1', 497, 700)]), route, { x: 500, y: 300 }, 30, { straight: true, corner: true });
    expect(a.p).toEqual({ x: 497, y: 100 });
    expect(a.guideX).toEqual({ x: 497, y: 700 });
  });

  it('the reducer lays the corner where `aim` showed it, and the switch is the master\'s', () => {
    const run = (s: EditorState, ...as: EditorAction[]) => as.reduce(editorReducer, s);
    let s = run(initialState(layer(), false), { type: 'setTool', tool: 'route' }, { type: 'setStraight', straight: true });
    s = run(s, { type: 'routeAdd', p: { x: 100, y: 100 }, tolerance: 30 }, { type: 'routeAdd', p: { x: 500, y: 300 }, tolerance: 30 });
    expect(s.route).toEqual([{ x: 100, y: 100 }, { x: 500, y: 100 }]);
    expect(initialState(layer(), false).straight).toBe(false); // off until he turns it on
  });
});
