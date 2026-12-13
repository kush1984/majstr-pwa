import { describe, it, expect } from 'vitest';
import { canUndo, editorReducer, initialState, type EditorAction, type EditorState, type Tool } from './editorState.ts';
import { emptyLayer } from './markupModel.ts';
import uk from '@/locales/uk.json';
import en from '@/locales/en.json';

const run = (s: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);
const tap = (x: number, y: number, id = `n${x}-${y}`): EditorAction => ({ type: 'tap', p: { x, y }, tolerance: 30, id });
const arm = (tool: 'dim' | 'opening' | 'point' | 'label' | 'route'): EditorAction => ({ type: 'setTool', tool });
const fresh = () => initialState(emptyLayer(2000, 1500), false);
/** A dimension drawn the way the editor sends it: arm, first end, second end. */
const dim = (ax: number, ay: number, bx: number, by: number, id: string): EditorAction[] =>
  [arm('dim'), tap(ax, ay), tap(bx, by, id)];
const placeAt = (x: number, y: number, id: string): EditorAction => ({ type: 'placeAt', p: { x, y }, tolerance: 30, id });

describe('VIEW: nothing is armed, a tap never places (redesign 2026-12-09)', () => {
  it('the editor opens in VIEW; taps on the photo leave no dot and no half-drawn start', () => {
    const s = run(fresh(), tap(100, 100), tap(500, 500));
    expect(s.armed).toBe(false);
    expect(s.pending).toBeNull();
    expect(s.layer.items).toHaveLength(0);
  });

  it('a tap on an element picks it; a tap on nothing lets it go', () => {
    let s = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), { type: 'setDim', id: 'd1', mm: 1000 });
    expect(s.armed).toBe(false);
    s = run(s, tap(500, 110));
    expect(s.selectedId).toBe('d1');
    expect(s.panel).toEqual({ kind: 'dim', id: 'd1' });
    s = run(s, { type: 'panel', panel: null }, tap(1500, 1200));
    expect(s.selectedId).toBeNull();
    expect(s.layer.items).toHaveLength(1);
  });
});

describe('dimension — armed for ONE, then back to VIEW with its keypad open', () => {
  it('first end waits, second draws (snapped level), the keypad opens, the tool is put down', () => {
    let s = run(fresh(), arm('dim'), tap(100, 100));
    expect(s.pending).toEqual({ x: 100, y: 100 });
    s = run(s, tap(900, 108, 'd1'));
    expect(s.layer.items[0]).toMatchObject({ id: 'd1', kind: 'dim', b: { x: 900, y: 100 }, mm: null, source: 'manual', color: 'green' });
    expect(s.panel).toEqual({ kind: 'dim', id: 'd1' });
    expect(s.armed).toBe(false);
    expect(s.tool).toBe('dim'); // remembered for «+ Розмір»
  });

  it('«Наступний» re-arms and starts the next one at this one’s end', () => {
    let s = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), { type: 'setDim', id: 'd1', mm: 2450, next: true });
    expect(s.layer.items[0]).toMatchObject({ mm: 2450 });
    expect(s.armed).toBe(true);
    expect(s.pending).toEqual({ x: 900, y: 100 });
    s = run(s, tap(1500, 100, 'd2'));
    expect(s.layer.items[1]).toMatchObject({ a: { x: 900, y: 100 }, b: { x: 1500, y: 100 } });
  });

  it('a second end on the same spot is not a line', () => {
    const s = run(fresh(), arm('dim'), tap(100, 100), tap(105, 102));
    expect(s.layer.items).toHaveLength(0);
    expect(s.pending).toBeNull();
  });

  it('a tap ALONG a wrong line in VIEW picks it — then it can be deleted', () => {
    let s = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), { type: 'setDim', id: 'd1', mm: 1000 }, tap(250, 112));
    expect(s.selectedId).toBe('d1');
    s = run(s, { type: 'deleteSelected' });
    expect(s.layer.items).toHaveLength(0);
    expect(canUndo(s)).toBe(true);
  });

  it('the first end can be moved before the second, and cancelled', () => {
    let s = run(fresh(), arm('dim'), tap(100, 100), { type: 'movePending', p: { x: 300, y: 120 } });
    expect(s.pending).toEqual({ x: 300, y: 120 });
    s = run(s, tap(900, 125, 'd1'));
    expect(s.layer.items[0]).toMatchObject({ a: { x: 300, y: 120 } });
    const c = run(fresh(), arm('dim'), tap(100, 100), { type: 'cancelPending' });
    expect(c.pending).toBeNull();
    expect(c.layer.items).toHaveLength(0);
  });
});

describe('opening, point, label', () => {
  it('an opening is two corners, then width × height × count', () => {
    const s = run(fresh(), arm('opening'), tap(100, 100), tap(400, 700, 'o1'),
      { type: 'setOpening', id: 'o1', widthMm: 900, heightMm: 2100, count: 2 });
    expect(s.layer.items[0]).toMatchObject({ kind: 'opening', widthMm: 900, heightMm: 2100, count: 2 });
    expect(s.armed).toBe(false);
  });

  it('points go at the crosshair by the button, never by a tap; the tool stays armed for the next', () => {
    let s = run(fresh(), { type: 'setPointType', pointType: 'water' }, tap(100, 100));
    expect(s.layer.items).toHaveLength(0); // a tap with the point tool armed places nothing
    s = run(s, placeAt(100, 100, 'p1'), placeAt(600, 600, 'p2'));
    expect(s.layer.items.map((i) => i.kind)).toEqual(['point', 'point']);
    expect(s.layer.items[1]).toMatchObject({ type: 'water', color: 'blue' });
    expect(s.armed).toBe(true);
    expect(run(s, { type: 'disarm' }).armed).toBe(false);
  });

  it('a label asks for its words at the crosshair; empty words place nothing', () => {
    let s = run(fresh(), arm('label'), placeAt(300, 300, 'x'));
    expect(s.panel).toEqual({ kind: 'label', id: null, p: { x: 300, y: 300 } });
    s = run(s, { type: 'setLabel', id: null, p: { x: 300, y: 300 }, text: '  ', newId: 'l1' });
    expect(s.layer.items).toHaveLength(0);
    s = run(s, placeAt(300, 300, 'x'), { type: 'setLabel', id: null, p: { x: 300, y: 300 }, text: 'Стояк', newId: 'l1' });
    expect(s.layer.items[0]).toMatchObject({ kind: 'label', text: 'Стояк' });
    expect(s.armed).toBe(false);
  });
});

describe('colour, delete, undo, hidden works', () => {
  it('a colour recolours the selected element and is used for what comes next', () => {
    let s = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), { type: 'setColor', color: 'red' });
    expect(s.layer.items[0].color).toBe('red');
    s = run(s, { type: 'panel', panel: null }, ...dim(100, 500, 900, 500, 'd2'));
    expect(s.layer.items[1].color).toBe('red');
  });

  it('undo takes back a waiting first end before anything drawn', () => {
    let s = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), arm('dim'), tap(100, 400));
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
    const touched = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), { type: 'dragStart' });
    expect(run(touched, { type: 'undo' }).layer.items).toHaveLength(0);
    let s = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), { type: 'dragStart' });
    for (let x = 900; x <= 1000; x += 10) s = run(s, { type: 'drag', id: 'd1', part: 'b', p: { x, y: 103 } });
    expect(s.layer.items[0]).toMatchObject({ b: { x: 1000, y: 100 } });
    s = run(s, { type: 'undo' });
    expect(s.layer.items[0]).toMatchObject({ b: { x: 900, y: 100 } });
  });

  it('delete removes only the selected element', () => {
    const s = run(fresh(), ...dim(100, 100, 900, 100, 'd1'), { type: 'deleteSelected' });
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

describe('«＋ tool» repeat button', () => {
  // It renders `markup.toolNames.<tool>` built at runtime, which the static key scan cannot see — so
  // «Еталон стіни» shipped as «＋ markup.toolNames.plane». `Record<Tool, …>` fails the type check
  // the day a tool is added without its line here.
  const TOOLS: Record<Tool, true> = { dim: true, opening: true, point: true, label: true, route: true, plane: true };

  it('has a name for every tool in both bundles', () => {
    for (const bundle of [uk, en]) {
      const names = (bundle as { markup: { toolNames: Record<string, unknown> } }).markup.toolNames;
      const missing = Object.keys(TOOLS).filter((tool) => typeof names[tool] !== 'string');
      expect(missing).toEqual([]);
    }
  });
});
