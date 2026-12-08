import { useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { actsApi } from '@/api/acts.ts';
import { useProjectReceipts, useProjectReceiptsWriter } from '@/features/receipts/useProjectReceipts.ts';
import { newUuid } from '@/lib/uuid.ts';
import { track } from '@/lib/posthog.ts';
import type { ProjectReceiptResponse } from '@/api/types.ts';
import { useActWriter } from './useActs.ts';

/**
 * Object receipts an act can still TAKE (V235): not billed on a signed act, not already in an act.
 * One paper — one act; the server asks again under the act's lock.
 */
export function takeable(receipts: ProjectReceiptResponse[]): ProjectReceiptResponse[] {
  return receipts.filter((r) => r.billedOnActId == null && r.inOpenActId == null);
}

export function useTakeableObjectReceipts(projectId: string) {
  const list = useProjectReceipts(projectId);
  const items = useMemo(() => takeable(list.data?.items ?? []), [list.data]);
  return { items, isLoading: list.isLoading };
}

/**
 * «Взяти з чеків обʼєкта»: each picked receipt becomes an act receipt, one request at a time (each
 * copies a photo on the server). Online only in v1 — the copy is made server-side.
 */
export function useTakeFromObject(actId: string, projectId: string) {
  const invalidateAct = useActWriter(actId, projectId);
  const invalidateObject = useProjectReceiptsWriter(projectId);
  return useMutation({
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await actsApi.addReceiptFromObject(actId, id, newUuid());
      return ids.length;
    },
    onSuccess: (count) => track('act_receipt_from_object', { count }),
    onSettled: () => {
      invalidateAct();
      invalidateObject();
    },
  });
}

/** The answer to «це той самий чек?»: link (an id) or «Ні, інший» (null). */
export function useAnswerReceiptTwin(actId: string, projectId: string) {
  const invalidateAct = useActWriter(actId, projectId);
  const invalidateObject = useProjectReceiptsWriter(projectId);
  return useMutation({
    mutationFn: (v: { receiptId: string; projectReceiptId: string | null }) =>
      actsApi.answerReceiptTwin(actId, v.receiptId, v.projectReceiptId),
    onSettled: () => {
      invalidateAct();
      invalidateObject(); // the object's list says «В акті № N», and the economy reads it
    },
  });
}
