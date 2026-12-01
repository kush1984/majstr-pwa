import { api } from './client.ts';
import type { PhotosLinkState } from './types.ts';

/**
 * Owner-side control of the object's photos link (V231) — what a master sends when the client should
 * see the photos and receipts he marked «Показати клієнту», and nothing else: no estimate, no price.
 * The portal link always travels with its estimates, so this is a link of its own.
 *
 * `state` mints on first ask and reuses after, so a URL already sent in a chat keeps working.
 */
export const photosLinkApi = {
  state(projectId: string): Promise<PhotosLinkState> {
    return api
      .get<PhotosLinkState>(`/api/projects/${projectId}/photos-link`)
      .then((r) => r.data);
  },

  /** Anyone still holding the old URL gets a 404; the next `state` mints a fresh one. */
  revoke(projectId: string): Promise<void> {
    return api.delete(`/api/projects/${projectId}/photos-link`).then(() => undefined);
  },
};
