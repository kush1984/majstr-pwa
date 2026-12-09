import { describe, it, expect } from 'vitest';
import { canUndo, editorReducer, initialState, type EditorAction, type EditorState } from './editorState.ts';
import { emptyLayer } from './markupModel.ts';

const run = (s: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);
const tap = (x: number, y: number, id = `n${x}-${y}`): EditorAction => ({ type: 'tap', p: { x, y }, tolerance: 30, id });
const fresh = () => initialState(emptyLayer(2000, 1500), false);

describe('dimension — two taps, the keypad, the tool stays', () => {
  it('first tap waits, second tap draws (snapped level) and opens the keypad for it', () => {
    let s = run(fresh(), tap(100, 100));
    expect(s.pending).toEqual({ x: 100, y: 100 });
    expect(s.layer.items).toHaveLength(0);

    s = run(s, tap(900, 108, 'd1'));
    expect(s.layer.items[0]).toMatchObject({ id: 'd1', kind: 'dim', b: { x: 900, y: 100 }, mm: null, source: 'manual', color: 'green' });
    expect(s.panel).toEqual({ kind: 'dim', id: 'd1' });
    expect(s.tool).toBe('dim');
  });

  it('«Готово» stores the value; «Наступний» also starts the next one at this one’s end', () => {
    let s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'setDim', id: 'd1', mm: 2450, next: true });
    expect(s.layer.items[0]).toMatchObject({ mm: 2450 });
    expect(s.pending).toEqual({ x: 900, y: 100 });
    s = run(s, tap(1500, 100, 'd2'));
    expect(s.layer.items[1]).toMatchObject({ a: { x: 900, y: 100 }, b: { x: 1500, y: 100 } });
  });

  it('a second tap on the same spot is not a line', () => {
    const s = run(fresh(), tap(100, 100), tap(105, 102));
    expect(s.layer.items).toHaveLength(0);
    expect(s.pending).toBeNull();
  });
});

describe('tapping a number edits it; elsewhere the tool places', () => {
  it('a tap on a dimension’s number opens its keypad instead of starting a new one', () => {
    const s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'setDim', id: 'd1', mm: 1000 }, tap(500, 110));
    expect(s.pending).toBeNull();
    expect(s.panel).toEqual({ kind: 'dim', id: 'd1' });
  });

  it('a tap at the END of a dimension starts the next one (chain dimensions)', () => {
    const s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'setDim', id: 'd1', mm: 1000 }, tap(902, 100));
    expect(s.pending).toEqual({ x: 902, y: 100 });
  });

  it('a tap anywhere ALONG a wrong line picks it — then it can be deleted, not drawn over', () => {
    let s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'setDim', id: 'd1', mm: 1000 }, tap(250, 112));
    expect(s.pending).toBeNull();
    expect(s.selectedId).toBe('d1');
    s = run(s, { type: 'deleteSelected' });
    expect(s.layer.items).toHaveLength(0);
    expect(canUndo(s)).toBe(true);
  });

  it('a tap along a route picks the route', () => {
    const s = run(
      { ...fresh(), tool: 'route' },
      tap(100, 100), tap(900, 100), tap(900, 700), tap(900, 700, 'r1'),
      { type: 'setTool', tool: 'dim' },
      tap(905, 300),
    );
    expect(s.layer.items[0]).toMatchObject({ id: 'r1', kind: 'route' });
    expect(s.selectedId).toBe('r1');
    expect(s.pending).toBeNull();
  });
});

describe('opening, point, label', () => {
  it('an opening is two corners, then width × height × count', () => {
    const s = run(fresh(), { type: 'setTool', tool: 'opening' }, tap(100, 100), tap(400, 700, 'o1'),
      { type: 'setOpening', id: 'o1', widthMm: 900, heightMm: 2100, count: 2 });
    expect(s.layer.items[0]).toMatchObject({ kind: 'opening', widthMm: 900, heightMm: 2100, count: 2 });
  });

  it('points are placed one tap each, the type sticks, and its colour follows the type', () => {
    const s = run(fresh(), { type: 'setPointType', pointType: 'water' }, tap(100, 100, 'p1'), tap(600, 600, 'p2'));
    expect(s.layer.items.map((i) => i.kind)).toEqual(['point', 'point']);
    expect(s.layer.items[1]).toMatchObject({ type: 'water', color: 'blue' });
  });

  it('a label asks for its words; empty words place nothing', () => {
    let s = run(fresh(), { type: 'setTool', tool: 'label' }, tap(300, 300));
    expect(s.panel).toEqual({ kind: 'label', id: null, p: { x: 300, y: 300 } });
    s = run(s, { type: 'setLabel', id: null, p: { x: 300, y: 300 }, text: '  ', newId: 'l1' });
    expect(s.layer.items).toHaveLength(0);
    s = run(s, tap(300, 300), { type: 'setLabel', id: null, p: { x: 300, y: 300 }, text: 'Стояк', newId: 'l1' });
    expect(s.layer.items[0]).toMatchObject({ kind: 'label', text: 'Стояк' });
  });
});

describe('colour, delete, undo, hidden works', () => {
  it('a colour recolours the selected element and is used for what comes next', () => {
    let s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'setColor', color: 'red' });
    expect(s.layer.items[0].color).toBe('red');
    s = run(s, { type: 'panel', panel: null }, tap(100, 500), tap(900, 500, 'd2'));
    expect(s.layer.items[1].color).toBe('red');
  });

  it('undo takes back a waiting first tap before anything drawn', () => {
    let s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), tap(100, 400));
    expect(canUndo(s)).toBe(true);
    s = run(s, { type: 'undo' });
    expect(s.pending).toBeNull();
    expect(s.layer.items).toHaveLength(1);
    s = run(s, { type: 'undo' });
    expect(s.layer.items).toHaveLength(0);
    expect(canUndo(s)).toBe(false);
  });

  it('dragging an end is one undo step, however many frames it took', () => {
    // A handle only touched, not moved, is no step: «↶» goes straight to the last real change.
    const touched = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'dragStart' });
    expect(run(touched, { type: 'undo' }).layer.items).toHaveLength(0);
    let s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'dragStart' });
    for (let x = 900; x <= 1000; x += 10) s = run(s, { type: 'drag', id: 'd1', part: 'b', p: { x, y: 103 } });
    expect(s.layer.items[0]).toMatchObject({ b: { x: 1000, y: 100 } });
    s = run(s, { type: 'undo' });
    expect(s.layer.items[0]).toMatchObject({ b: { x: 900, y: 100 } });
  });

  it('delete removes only the selected element', () => {
    const s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'deleteSelected' });
    expect(s.layer.items).toHaveLength(0);
  });

  it('«Приховані роботи» is a switch on the photo', () => {
    expect(run(fresh(), { type: 'toggleHidden' }).hiddenWorks).toBe(true);
  });

  it('the marks\' size is a change of the layer, undone like any other', () => {
    const s = run(fresh(), { type: 'setSize', size: 's' });
    expect(s.layer.size).toBe('s');
    expect(run(s, { type: 'undo' }).layer.size).toBe('m');
    expect(run(fresh(), { type: 'setSize', size: 'm' })).toEqual(fresh());
  });
});

describe('press and drag an item that is not selected (owner, 2026-12-09)', () => {
  it('grabbing an end selects the line, puts the panel away and moves as ONE undo step', () => {
    let s = run(fresh(), tap(100, 100), tap(900, 100, 'd1'), { type: 'panel', panel: null }, { type: 'setTool', tool: 'point' });
    s = { ...s, selectedId: null };
    s = run(s, { type: 'dragStart', id: 'd1' }, { type: 'drag', id: 'd1', part: 'b', p: { x: 1200, y: 140 } });
    expect(s.selectedId).toBe('d1');
    expect(s.panel).toBeNull();
    expect(s.layer.items[0]).toMatchObject({ b: { x: 1200, y: 100 } });
    s = run(s, { type: 'undo' });
    expect(s.layer.items[0]).toMatchObject({ b: { x: 900, y: 100 } });
  });
});
