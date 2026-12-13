import { describe, expect, it, vi } from 'vitest';
import { reloadForStaleChunk, shouldReloadForChunkError } from './chunkReload.ts';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('shouldReloadForChunkError', () => {
  it('reloads on the first stale chunk', () => {
    expect(shouldReloadForChunkError(memoryStorage(), 1_000_000)).toBe(true);
  });

  it('does not reload again within the cooldown, so a missing chunk cannot loop', () => {
    const storage = memoryStorage();
    expect(shouldReloadForChunkError(storage, 1_000_000)).toBe(true);
    expect(shouldReloadForChunkError(storage, 1_010_000)).toBe(false);
  });

  it('reloads again for a later deploy once the cooldown has passed', () => {
    const storage = memoryStorage();
    shouldReloadForChunkError(storage, 1_000_000);
    expect(shouldReloadForChunkError(storage, 1_100_000)).toBe(true);
  });

  it('never reloads when storage is unavailable', () => {
    expect(shouldReloadForChunkError(undefined, 1_000_000)).toBe(false);
  });
});

describe('reloadForStaleChunk', () => {
  function fakeWindow(onLine: boolean, storage: Storage | (() => never)) {
    const reload = vi.fn();
    const win = {
      navigator: { onLine },
      location: { reload },
      get sessionStorage() {
        return typeof storage === 'function' ? storage() : storage;
      },
    } as unknown as Window;
    return { win, reload };
  }

  it('reloads online, once', () => {
    const { win, reload } = fakeWindow(true, memoryStorage());
    expect(reloadForStaleChunk(win)).toBe(true);
    expect(reloadForStaleChunk(win)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads offline — that would swap the app for the browser’s offline page', () => {
    const { win, reload } = fakeWindow(false, memoryStorage());
    expect(reloadForStaleChunk(win)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload when sessionStorage throws', () => {
    const { win, reload } = fakeWindow(true, () => {
      throw new Error('denied');
    });
    expect(reloadForStaleChunk(win)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
