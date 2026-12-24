import { api } from './client.ts';
import type { AssistantMemory, AssistantSketchPlan, AssistantSketchRequest, AssistantSummary, AssistantView } from './types.ts';

/**
 * «Помічник» (iteration-assistant-2a): what the master said → an object and a priced estimate → the client.
 * The run lives on the server, so leaving half-way loses nothing and the home screen offers «Продовжити».
 */
export const assistantApi = {
  /** What he said → the run. Reading the words is a model call: client.ts gives it the long timeout. */
  start(text: string, projectId?: string, id?: string): Promise<AssistantView> {
    return api
      .post<AssistantView>('/api/assistant/sessions', { text, projectId: projectId ?? null, id: id ?? null })
      .then((r) => r.data);
  },
  /** «Додати в «…»» (his object) or «Новий об'єкт» (null) — the words are not read again. */
  chooseProject(id: string, projectId: string | null): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/project`, { projectId }).then((r) => r.data);
  },
  /** «Скласти кошторис?» from the object's measurements (iteration-assistant-3, PRO). */
  sketchPlan(projectId: string): Promise<AssistantSketchPlan> {
    return api
      .get<AssistantSketchPlan>('/api/assistant/sessions/sketch-plan', { params: { projectId } })
      .then((r) => r.data);
  },
  /** The ticked kinds of work + answers → a priced estimate by rooms; no model call. */
  startFromSketch(req: AssistantSketchRequest): Promise<AssistantView> {
    return api.post<AssistantView>('/api/assistant/sessions/sketch', req).then((r) => r.data);
  },
  get(id: string): Promise<AssistantView> {
    return api.get<AssistantView>(`/api/assistant/sessions/${id}`).then((r) => r.data);
  },
  /** The run to continue on the home screen, or null. */
  open(): Promise<AssistantView | null> {
    return api.get<AssistantView>('/api/assistant/sessions/open').then((r) => (r.status === 204 ? null : r.data));
  },
  /** The kept words again — after the email was confirmed, a limit lifted, or «ще раз». */
  run(id: string): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/run`).then((r) => r.data);
  },
  /** `remember` — a price for a work not in his catalog is also written there (iteration-assistant-6). */
  answer(id: string, key: string, value: number | null, skip: boolean, remember?: boolean): Promise<AssistantView> {
    return api
      .post<AssistantView>(`/api/assistant/sessions/${id}/answers`, { key, value, skip, remember: remember ?? null })
      .then((r) => r.data);
  },
  /** «Це не та робота»: the line becomes a row of his catalog; his words → that row are remembered. */
  replaceLine(id: string, itemId: string, catalogItemId: string): Promise<AssistantView> {
    return api
      .post<AssistantView>(`/api/assistant/sessions/${id}/lines/${itemId}/replace`, { catalogItemId })
      .then((r) => r.data);
  },
  /** «Вибрати з каталогу» in a question. */
  replaceQuestion(id: string, key: string, catalogItemId: string): Promise<AssistantView> {
    return api
      .post<AssistantView>(`/api/assistant/sessions/${id}/questions/${encodeURIComponent(key)}/replace`, { catalogItemId })
      .then((r) => r.data);
  },
  /** «Скасувати» the last correction: the line and the memory as they were. */
  undo(id: string): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/undo`).then((r) => r.data);
  },
  /** «Спробувати на прикладі»: priced in his training sample, no model call, never sent. */
  example(attemptId: string): Promise<AssistantView> {
    return api.post<AssistantView>('/api/assistant/sessions/example', { id: attemptId }).then((r) => r.data);
  },
  /** The home card's month line. */
  summary(): Promise<AssistantSummary> {
    return api.get<AssistantSummary>('/api/assistant/sessions/summary').then((r) => r.data);
  },
  /** «Я → Помічник запам'ятав». */
  memory(): Promise<AssistantMemory> {
    return api.get<AssistantMemory>('/api/assistant/memory').then((r) => r.data);
  },
  forgetWord(id: string): Promise<void> {
    return api.delete(`/api/assistant/memory/words/${id}`).then(() => undefined);
  },
  unmute(id: string): Promise<void> {
    return api.delete(`/api/assistant/memory/muted/${id}`).then(() => undefined);
  },
  /** «Ціна»: a heard quantity corrected on its row. */
  setQuantity(id: string, itemId: string, quantity: number): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/lines/${itemId}`, { quantity }).then((r) => r.data);
  },
  /** «Далі — перевірити»: «Друге око» looks at the estimate (iteration-assistant-2b). */
  toCheck(id: string): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/to-check`).then((r) => r.data);
  },
  /** «Так» (with the quantity he may have changed) or «Лишити». */
  decide(id: string, hintId: string, accept: boolean, quantity?: number): Promise<AssistantView> {
    return api
      .post<AssistantView>(`/api/assistant/sessions/${id}/hints/${hintId}`, { accept, quantity: quantity ?? null })
      .then((r) => r.data);
  },
  /** PRO: every open hint as offered. */
  acceptAll(id: string): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/hints/accept-all`).then((r) => r.data);
  },
  /** «Назад» to «Ціна» / «Перевірка»: the answers and decisions stay. */
  back(id: string, step: 'PRICE' | 'CHECK'): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/back`, { step }).then((r) => r.data);
  },
  toSend(id: string): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/to-send`).then((r) => r.data);
  },
  clientText(id: string): Promise<string> {
    return api.get<{ text: string }>(`/api/assistant/sessions/${id}/client-text`).then((r) => r.data.text);
  },
  sent(id: string, as: 'TEXT' | 'LINK' | 'PDF'): Promise<AssistantView> {
    return api.post<AssistantView>(`/api/assistant/sessions/${id}/sent`, { as }).then((r) => r.data);
  },
  dismiss(id: string): Promise<void> {
    return api.post(`/api/assistant/sessions/${id}/dismiss`).then(() => undefined);
  },
};
