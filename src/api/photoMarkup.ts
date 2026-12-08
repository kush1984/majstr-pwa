import { api, uploadTimeoutMs } from './client.ts';
import type { BetaFeature, PhotoMarkupResponse } from './types.ts';

/**
 * «Розмітка на фото» (V233, beta). The layer and the composite drawn from it go up together in one
 * PUT, so the client never sees a picture that disagrees with the layer. PUT replaces — a queued
 * offline save replayed twice lands the same markup twice, which is no harm.
 */
export const photoMarkupApi = {
  /** Null when the photo has no markup yet (204). */
  get(projectId: string, photoId: string): Promise<PhotoMarkupResponse | null> {
    return api
      .get<PhotoMarkupResponse | ''>(`/api/projects/${projectId}/photos/${photoId}/markup`)
      .then((r) => (r.status === 204 || !r.data ? null : r.data));
  },

  save(
    projectId: string,
    photoId: string,
    req: { layer: string; hiddenWorks: boolean; composite: Blob },
  ): Promise<PhotoMarkupResponse> {
    const form = new FormData();
    form.append('layer', req.layer);
    form.append('hiddenWorks', String(req.hiddenWorks));
    form.append('composite', req.composite, 'markup.jpg');
    return api
      .put<PhotoMarkupResponse>(`/api/projects/${projectId}/photos/${photoId}/markup`, form, {
        headers: { 'Content-Type': undefined } as unknown as Record<string, string>,
        timeout: uploadTimeoutMs(req.composite.size),
      })
      .then((r) => r.data);
  },

  remove(projectId: string, photoId: string): Promise<void> {
    return api.delete(`/api/projects/${projectId}/photos/${photoId}/markup`).then(() => undefined);
  },
};

/** «Написати відгук» from a beta screen → the admin's «Від майстрів → Бета». */
export const betaFeedbackApi = {
  send(feature: BetaFeature, text: string): Promise<void> {
    return api.post('/api/beta-feedback', { feature, text }).then(() => undefined);
  },
};
