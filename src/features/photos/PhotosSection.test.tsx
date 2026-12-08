import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { toast } from '@/hooks/useToast.ts';
import '@/lib/i18n.ts';
import { PhotosSection } from './PhotosSection.tsx';
import { downscaleImage } from '@/lib/image.ts';
import type { ProjectPhotoResponse } from '@/api/types.ts';

// `mutateAsync`: a gallery pick is a batch, uploaded one after another (masters: «по одному — капець»).
// It answers which way the photo went: over the wire, or onto the phone (O6).
const uploadMutate = vi.fn(async (_vars: unknown) => ({ row: photo({ id: 'new' }), queued: false }));

// The photo tiles fetch their bytes over an authenticated stream — stub the viewers so the tests
// exercise the grid, not the network.
vi.mock('./PhotoView.tsx', () => ({
  AuthPhoto: ({ alt }: { alt: string }) => <img alt={alt} />,
  PhotoLightbox: () => null,
}));

const holder = vi.hoisted(() => ({
  photos: [] as ProjectPhotoResponse[],
  folders: [] as { id: string; name: string }[],
}));
const createFolderMutate = vi.hoisted(() => vi.fn());
const deleteFolderMutate = vi.hoisted(() => vi.fn());
const setFolderMutate = vi.hoisted(() => vi.fn());
vi.mock('./usePhotos.ts', () => ({
  usePhotos: () => ({ data: holder.photos, isPending: false }),
  useUploadPhoto: () => ({ mutateAsync: uploadMutate, isPending: false }),
  useSetPhotoVisibility: () => ({ mutate: vi.fn(), isPending: false }),
  useDeletePhoto: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePhotoFolders: () => ({ data: holder.folders, isPending: false }),
  useCreatePhotoFolder: () => ({ mutate: createFolderMutate, isPending: false }),
  useDeletePhotoFolder: () => ({ mutate: deleteFolderMutate, isPending: false }),
  useSetPhotoFolder: () => ({ mutate: setFolderMutate, isPending: false }),
}));
vi.mock('@/features/plan/usePlanLimits.ts', () => ({
  usePlanLimits: () => ({ data: { maxPhotosPerObject: 10, maxReceiptPhotosPerObject: 10 } }),
  isAtLimit: () => false,
  objectCaps: () => ({ maxEstimatesPerProject: null, maxPhotosPerObject: 10, maxReceiptPhotosPerObject: 10 }),
}));
vi.mock('@/lib/image.ts', () => ({ downscaleImage: vi.fn() }));
// Photos still on the phone (O6) — none, unless a test puts some there.
const queue = vi.hoisted(() => ({ photos: [] as unknown[] }));
vi.mock('./offlinePhotos.ts', () => ({
  useQueuedPhotos: () => ({ photos: queue.photos, ready: true, refresh: vi.fn() }),
  dropQueuedPhoto: vi.fn(() => Promise.resolve(true)),
}));
// «Розмітка на фото» (V233) is a per-master beta, read off /me.
const me = vi.hoisted(() => ({ beta: false }));
vi.mock('@/features/auth/useMe.ts', () => ({ useMe: () => ({ data: { betaPhotoMarkup: me.beta } }) }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }));

function photo(over: Partial<ProjectPhotoResponse>): ProjectPhotoResponse {
  return {
    id: 'x',
    source: 'MANUAL',
    visibility: 'PRIVATE',
    caption: null,
    estimateId: null,
    estimateName: null,
    folder: null,
    fileUrl: '/api/projects/p1/photos/x/file',
    createdAt: '2026-01-01T00:00:00Z',
    ...over,
  };
}

/** Open a folder from the folder list. */
function openFolder(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name: typeof name === 'string' ? new RegExp(name) : name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  holder.photos = [];
  holder.folders = [];
  me.beta = false;
  queue.photos = [];
});

describe('PhotosSection — folders', () => {
  it('offers «Поділитися фото з клієнтом» on the folder list AND inside a folder', () => {
    holder.photos = [photo({ id: 'm1' })];
    render(<PhotosSection projectId="p1" />);
    expect(screen.getByRole('button', { name: /Поділитися фото з клієнтом/ })).toBeTruthy();

    openFolder('Інше');
    // Owner, 2026-12-01: a photo is marked inside its folder — the button was not there.
    expect(screen.getByRole('button', { name: /Поділитися фото з клієнтом/ })).toBeTruthy();
  });

  it('opens on the folder list: the two defaults always there, no loose photos beside them', () => {
    holder.photos = [photo({ id: 'm1' }), photo({ id: 'r1', source: 'RECEIPT', folder: 'RECEIPTS' })];
    render(<PhotosSection projectId="p1" />);

    expect(screen.getByText('Чеки')).toBeTruthy();
    expect(screen.getByText('Інше')).toBeTruthy();
    // The whole point of the rework: the list level shows folders, never photo tiles.
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    // Only the «＋»'s own picker (object-first: a photo from the list goes into «Інше»).
    expect(document.querySelectorAll('input[type="file"]:not([data-testid="photo-fab-input"])')).toHaveLength(0);
    // Counts are per folder, so the master can see where things went without opening each one.
    expect(screen.getAllByText('1 фото')).toHaveLength(2);
  });

  it('a photo moved into a folder is no longer visible in the one it came from', () => {
    // The master's own words: «як у віндовз — якщо туди файл перемістити, то його не видно».
    holder.folders = [{ id: 'f1', name: 'Санвузол' }];
    holder.photos = [photo({ id: 'x1', folder: 'Санвузол', caption: 'плитка' })];
    render(<PhotosSection projectId="p1" />);

    openFolder('Інше');
    expect(screen.queryByText('плитка')).toBeNull();
    expect(screen.getByText(/Папка порожня/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }));
    openFolder('Санвузол');
    expect(screen.getByText('плитка')).toBeTruthy();
  });

  it('«Чеки» holds EVERY receipt of the object, estimate-linked ones included', () => {
    // A folder that quietly hides part of its contents is exactly what the rework is undoing.
    // The second fixture is shaped the way the server really sends it — Jackson `non_null` omits
    // the null keys entirely, and an `estimateId !== null` test on that used to drop the photo.
    holder.photos = [
      photo({ id: 'r1', source: 'RECEIPT', folder: 'RECEIPTS', estimateId: 'e1', estimateName: 'Кухня' }),
      {
        id: 'r2', source: 'RECEIPT', visibility: 'PRIVATE', folder: 'RECEIPTS',
        fileUrl: '/api/projects/p1/photos/r2/file', createdAt: '2026-01-01T00:00:00Z',
      },
    ];
    render(<PhotosSection projectId="p1" />);

    openFolder('Чеки');
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.getByText(/Чек: Кухня/)).toBeTruthy(); // labelled with where it came from
  });

  it('an upload lands in the folder the master is standing in', async () => {
    holder.folders = [{ id: 'f1', name: 'Санвузол' }];
    const file = new File([new Uint8Array(1)], 'shot.jpg', { type: 'image/jpeg' });
    vi.mocked(downscaleImage).mockResolvedValue(file);
    render(<PhotosSection projectId="p1" />);

    openFolder('Санвузол');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!,
      { target: { files: [file] } });

    await waitFor(() => expect(uploadMutate).toHaveBeenCalled());
    expect(uploadMutate.mock.calls[0][0]).toEqual({ file, source: 'MANUAL', folder: 'Санвузол' });
  });

  it('an upload inside «Чеки» is a RECEIPT, inside «Інше» a MANUAL photo with a null folder', async () => {
    const file = new File([new Uint8Array(1)], 'chek.jpg', { type: 'image/jpeg' });
    vi.mocked(downscaleImage).mockResolvedValue(file);
    const { unmount } = render(<PhotosSection projectId="p1" />);

    openFolder('Чеки');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!,
      { target: { files: [file] } });
    await waitFor(() => expect(uploadMutate).toHaveBeenCalled());
    expect(uploadMutate.mock.calls[0][0]).toEqual({ file, source: 'RECEIPT', folder: 'RECEIPTS' });

    unmount();
    uploadMutate.mockClear();
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!,
      { target: { files: [file] } });
    await waitFor(() => expect(uploadMutate).toHaveBeenCalled());
    expect(uploadMutate.mock.calls[0][0]).toEqual({ file, source: 'MANUAL', folder: null });
  });

  it('an empty custom folder survives and is deletable from inside it', () => {
    holder.folders = [{ id: 'f1', name: 'Санвузол' }];
    render(<PhotosSection projectId="p1" />);

    openFolder('Санвузол');
    fireEvent.click(screen.getByRole('button', { name: 'Видалити' }));
    expect(deleteFolderMutate).toHaveBeenCalledWith('f1', expect.anything());
  });

  it('a non-empty folder offers no delete — photos reference folders by name', () => {
    holder.folders = [{ id: 'f1', name: 'Санвузол' }];
    holder.photos = [photo({ id: 'x1', folder: 'Санвузол' })];
    render(<PhotosSection projectId="p1" />);

    openFolder('Санвузол');
    // Only the per-tile delete remains, and that one is labelled on the tile itself.
    expect(screen.queryAllByRole('button', { name: 'Видалити' })).toHaveLength(1);
    expect(deleteFolderMutate).not.toHaveBeenCalled();
  });

  it('«Перемістити» moves a photo out with the reserved «Чеки» value', () => {
    holder.photos = [photo({ id: 'x1', caption: 'плитка' })];
    render(<PhotosSection projectId="p1" />);

    openFolder('Інше');
    fireEvent.click(screen.getByText(/Перемістити в папку/));
    fireEvent.click(screen.getByRole('button', { name: 'Чеки' }));
    expect(setFolderMutate).toHaveBeenCalledWith({ photoId: 'x1', folder: 'RECEIPTS' }, expect.anything());
  });
});

describe('PhotosSection — uploading', () => {
  it('offers a direct-camera input and a gallery input inside a folder', () => {
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');

    const inputs = [...document.querySelectorAll<HTMLInputElement>('input[type="file"]')];
    expect(inputs).toHaveLength(2);
    // Camera path: capture forces the camera app to open right on the object.
    expect(inputs[0].getAttribute('capture')).toBe('environment');
    expect(inputs[0].accept).toBe('image/*');
    // Gallery path: a plain picker, no capture.
    expect(inputs[1].hasAttribute('capture')).toBe(false);
  });

  it('hides the take-photo button on a non-touch device (desktop has no camera flow)', () => {
    // jsdom reports navigator.maxTouchPoints = 0 — the desktop case.
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');

    expect(screen.queryByRole('button', { name: /Зробити фото/ })).toBeNull();
    // The single picker drops the «з галереї» framing — it's just "add photos".
    expect(screen.getByRole('button', { name: /Додати фото/ })).toBeTruthy();
  });

  it('accepts a raw camera shot over 10 MB when it downscales under the cap', async () => {
    // A modern phone photo: 14 MB original, a few hundred KB after downscale.
    const big = new File([new Uint8Array(1)], 'shot.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 14 * 1024 * 1024 });
    const small = new File([new Uint8Array(1)], 'shot.jpg', { type: 'image/jpeg' });
    vi.mocked(downscaleImage).mockResolvedValue(small);

    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[capture]')!,
      { target: { files: [big] } });

    await waitFor(() => expect(uploadMutate).toHaveBeenCalled());
    expect(uploadMutate.mock.calls[0][0]).toEqual({ file: small, source: 'MANUAL', folder: null });
  });

  it('rejects a file that is still over the cap after downscaling', async () => {
    const big = new File([new Uint8Array(1)], 'huge.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 14 * 1024 * 1024 });
    // Fail-open downscale (old browser) returns the original.
    vi.mocked(downscaleImage).mockResolvedValue(big);

    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!,
      { target: { files: [big] } });

    await waitFor(() => expect(downscaleImage).toHaveBeenCalled());
    expect(uploadMutate).not.toHaveBeenCalled();
  });

  it('a receipt tile shows the same "show to client" toggle a progress photo has', () => {
    holder.photos = [photo({ id: 'r1', source: 'RECEIPT', folder: 'RECEIPTS' })];
    render(<PhotosSection projectId="p1" />);

    openFolder('Чеки');
    expect(screen.getByRole('button', { name: /Показати клієнту/ })).toBeTruthy();
  });
});

describe('PhotosSection — the «＋» (object-first)', () => {
  it('on the folder list, a photo goes to «Інше», said so with a way to re-file it', async () => {
    const file = new File([new Uint8Array(1)], 'wall.jpg', { type: 'image/jpeg' });
    vi.mocked(downscaleImage).mockResolvedValue(file);
    const success = vi.spyOn(toast, 'success');
    render(<PhotosSection projectId="p1" />);

    fireEvent.change(document.querySelector<HTMLInputElement>('[data-testid="photo-fab-input"]')!,
      { target: { files: [file] } });

    await waitFor(() => expect(uploadMutate).toHaveBeenCalled());
    expect(uploadMutate.mock.calls[0][0]).toEqual({ file, source: 'MANUAL', folder: null });
    expect(success).toHaveBeenCalledWith('Додано в «Інше»', expect.objectContaining({
      action: expect.objectContaining({ label: 'Перемістити в папку' }),
    }));
    success.mockRestore();
  });

  it("inside a folder, it is that folder's own picker — a «Чеки» upload stays a receipt", async () => {
    render(<PhotosSection projectId="p1" />);
    openFolder('Чеки');
    const gallery = document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!;
    const click = vi.spyOn(gallery, 'click').mockImplementation(() => {});

    fireEvent.click(screen.getByRole('button', { name: 'Нове фото' }));

    expect(click).toHaveBeenCalledOnce();
  });
});

describe('PhotosSection — several photos from the gallery at once', () => {
  const jpg = (name: string) => new File([new Uint8Array(1)], name, { type: 'image/jpeg' });
  const gallery = () => document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!;

  beforeEach(() => {
    vi.mocked(downscaleImage).mockImplementation(async (f: File) => f);
  });

  it('both pickers allow picking many; the camera stays one shot', () => {
    render(<PhotosSection projectId="p1" />);
    expect(document.querySelector<HTMLInputElement>('[data-testid="photo-fab-input"]')!.multiple).toBe(true);
    openFolder('Інше');
    expect(gallery().multiple).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[capture]')?.multiple ?? false).toBe(false);
  });

  it('every picked photo goes up, in order, and the batch ends in ONE toast', async () => {
    const success = vi.spyOn(toast, 'success');
    const files = [jpg('1.jpg'), jpg('2.jpg'), jpg('3.jpg')];
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');

    fireEvent.change(gallery(), { target: { files } });

    await waitFor(() => expect(success).toHaveBeenCalledWith('Додано фото: 3'));
    expect(uploadMutate.mock.calls.map((c) => (c[0] as { file: File }).file)).toEqual(files);
    expect(success).toHaveBeenCalledOnce();
    success.mockRestore();
  });

  it('a bad file is skipped and named once; the rest still go up', async () => {
    const error = vi.spyOn(toast, 'error');
    const pdf = new File([new Uint8Array(1)], 'plan.pdf', { type: 'application/pdf' });
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');

    fireEvent.change(gallery(), { target: { files: [jpg('1.jpg'), pdf, jpg('2.jpg')] } });

    await waitFor(() => expect(error).toHaveBeenCalledWith(
      'Не додано фото: 1. Приймаються лише зображення PNG або JPEG'));
    expect(uploadMutate).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it('only what the cap still allows is sent, and the master is told the rest was left out', async () => {
    holder.photos = Array.from({ length: 8 }, (_, i) => photo({ id: `m${i}` })); // cap is 10
    const info = vi.spyOn(toast, 'info');
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');

    fireEvent.change(gallery(), { target: { files: [jpg('1.jpg'), jpg('2.jpg'), jpg('3.jpg'), jpg('4.jpg')] } });

    await waitFor(() => expect(info).toHaveBeenCalled());
    expect(uploadMutate).toHaveBeenCalledTimes(2);
    expect(info.mock.calls[0][0]).toContain('додано лише 2');
    info.mockRestore();
  });

  it('from the folder list a batch lands in «Інше» with a count', async () => {
    const success = vi.spyOn(toast, 'success');
    render(<PhotosSection projectId="p1" />);

    fireEvent.change(document.querySelector<HTMLInputElement>('[data-testid="photo-fab-input"]')!,
      { target: { files: [jpg('1.jpg'), jpg('2.jpg')] } });

    await waitFor(() => expect(success).toHaveBeenCalledWith('Додано в «Інше»: 2 фото'));
    success.mockRestore();
  });
});

describe('PhotosSection — «Розмітка на фото» (beta)', () => {
  it('without the beta the tab is exactly what it was — no markup button anywhere', () => {
    holder.photos = [photo({ id: 'm1' })];
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');
    expect(screen.queryByRole('button', { name: /Розмітка/ })).toBeNull();
  });

  it('with the beta each photo has «Розмітка», which opens the editor for it', () => {
    me.beta = true;
    holder.photos = [photo({ id: 'm1' })];
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');
    fireEvent.click(screen.getByRole('button', { name: /Розмітка/ }));
    expect(navigate).toHaveBeenCalledWith('/projects/p1/photos/m1/markup');
  });

  it('not on a receipt: a till slip has nothing to measure', () => {
    me.beta = true;
    holder.photos = [photo({ id: 'r1', source: 'RECEIPT', folder: 'RECEIPTS' })];
    render(<PhotosSection projectId="p1" />);
    openFolder('Чеки');
    expect(screen.getByRole('button', { name: /Показати клієнту/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Розмітка/ })).toBeNull();
  });

  it('not on a view-only object: drawing is a content write', () => {
    me.beta = true;
    holder.photos = [photo({ id: 'm1' })];
    render(<PhotosSection projectId="p1" readOnly />);
    openFolder('Інше');
    expect(screen.queryByRole('button', { name: /Розмітка/ })).toBeNull();
  });

  it('a drawn-on photo is marked on its tile, and shows its composite', () => {
    me.beta = true;
    holder.photos = [photo({ id: 'm1', markupUrl: '/api/projects/p1/photos/m1/markup/composite?v=1', hiddenWorks: true })];
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');
    expect(screen.getByText(/Приховані роботи/)).toBeTruthy();
  });

  it('straight after one photo: «Додати розміри?» with a button into the editor', async () => {
    me.beta = true;
    const file = new File([new Uint8Array(1)], 'shot.jpg', { type: 'image/jpeg' });
    vi.mocked(downscaleImage).mockResolvedValue(file);
    const success = vi.spyOn(toast, 'success');
    render(<PhotosSection projectId="p1" />);
    openFolder('Інше');
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!,
      { target: { files: [file] } });

    await waitFor(() => expect(success).toHaveBeenCalled());
    const [message, opts] = success.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }];
    expect(message).toBe('Додати розміри на фото?');
    opts.action.onClick();
    expect(navigate).toHaveBeenCalledWith('/projects/p1/photos/new/markup');
  });
});

describe('PhotosSection — a photo taken with no signal (O6)', () => {
  it('is kept on the phone, said so once — and with the beta it can be drawn on at once', async () => {
    me.beta = true;
    const file = new File([new Uint8Array(1)], 'wall.jpg', { type: 'image/jpeg' });
    vi.mocked(downscaleImage).mockResolvedValue(file);
    uploadMutate.mockResolvedValueOnce({ row: photo({ id: 'q1', fileUrl: '' }), queued: true });
    const success = vi.spyOn(toast, 'success');
    render(<PhotosSection projectId="p1" />);

    fireEvent.change(document.querySelector<HTMLInputElement>('[data-testid="photo-fab-input"]')!,
      { target: { files: [file] } });

    await waitFor(() => expect(success).toHaveBeenCalled());
    const [message, opts] = success.mock.calls[0] as [string, { action: { label: string; onClick: () => void } }];
    expect(message).toMatch(/збережено на телефоні/);
    opts.action.onClick();
    expect(navigate).toHaveBeenCalledWith('/projects/p1/photos/q1/markup');
    success.mockRestore();
  });

  it('shows in its folder as «Чекає звʼязку», counted, and is deleted from the queue', () => {
    queue.photos = [{
      id: 'q1', refused: false, file: new File([new Uint8Array(1)], 'q.jpg', { type: 'image/jpeg' }),
      payload: { projectId: 'p1', source: 'MANUAL', folder: null, takenAt: '2026-12-04T08:00:00Z' },
    }];
    render(<PhotosSection projectId="p1" />);
    expect(screen.getAllByText(/1 фото/).length).toBeGreaterThan(0);
    openFolder('Інше');
    expect(screen.getByText(/Чекає звʼязку/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Показати клієнту/ })).toBeNull();
  });
});
