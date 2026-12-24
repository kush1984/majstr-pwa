import { photosApi } from '@/api/photos.ts';
import { photoMarkupApi } from '@/api/photoMarkup.ts';
import { parseLayer, routeTotals, type RouteType } from '@/features/photos/markup/markupModel.ts';

/** The route types that are cable in a chase. */
const ELECTRICAL_ROUTES: readonly RouteType[] = ['sockets', 'lighting', 'power'];

/**
 * The metres of electrical routes the master drew on this object's «Розмітка на фото» (iteration-assistant-3): the
 * pre-fill of the chase and cable questions, shown «з розмітки» — his own measurement, computed with the markup's own
 * geometry (`routeTotals`), never a figure of ours. A route of unknown length adds nothing. Null = no such routes, or
 * anything failed: the field is then empty, and nothing blocks.
 */
export async function electricalMarkupMetres(projectId: string): Promise<number | null> {
  try {
    const photos = (await photosApi.list(projectId)).filter((p) => p.markupUrl);
    let mm = 0;
    for (const photo of photos) {
      const markup = await photoMarkupApi.get(projectId, photo.id);
      const layer = markup ? parseLayer(markup.layer) : null;
      if (!layer) continue;
      const totals = routeTotals(layer);
      for (const type of ELECTRICAL_ROUTES) mm += totals.get(type)?.mm ?? 0;
    }
    return mm > 0 ? Math.round(mm / 100) / 10 : null;
  } catch {
    return null;
  }
}
