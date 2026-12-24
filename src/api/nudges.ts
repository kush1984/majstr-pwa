import { api } from './client.ts';
import type { NudgeKind, NudgePrefsView, NudgeView } from './types.ts';

/**
 * The master's nudges (iteration-assistant-4): the one card on the home screen, what he does with it, «Я → Підказки».
 * The server keeps every rule and every state; nothing here is ever sent to the client.
 */
export const nudgesApi = {
  /** The one nudge to show now, or null (204). Showing it counts as that day's reminder. */
  current(): Promise<NudgeView | null> {
    return api.get<NudgeView>('/api/nudges/current').then((r) => (r.status === 204 ? null : r.data));
  },
  /** «Завтра». */
  snooze(kind: NudgeKind, entityId: string): Promise<void> {
    return api.post(`/api/nudges/${kind}/${entityId}/snooze`).then(() => undefined);
  },
  /** «Не нагадувати про цей …». */
  mute(kind: NudgeKind, entityId: string): Promise<void> {
    return api.post(`/api/nudges/${kind}/${entityId}/mute`).then(() => undefined);
  },
  /** «Повернути». */
  unmute(kind: NudgeKind, entityId: string): Promise<NudgePrefsView> {
    return api.post<NudgePrefsView>(`/api/nudges/${kind}/${entityId}/unmute`).then((r) => r.data);
  },
  /** What he did that the server cannot see — for the admin's figures only. */
  acted(kind: NudgeKind, entityId: string, action: 'REMIND_CLIENT' | 'OPENED'): Promise<void> {
    return api.post(`/api/nudges/${kind}/${entityId}/acted`, { action }).then(() => undefined);
  },
  prefs(): Promise<NudgePrefsView> {
    return api.get<NudgePrefsView>('/api/nudges/prefs').then((r) => r.data);
  },
  setEnabled(kind: NudgeKind, enabled: boolean): Promise<NudgePrefsView> {
    return api.put<NudgePrefsView>(`/api/nudges/prefs/${kind}`, { enabled }).then((r) => r.data);
  },
};
