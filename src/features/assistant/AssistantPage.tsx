import { useGoBack } from '@/hooks/useGoBack.ts';
import { useEffect, useRef, useState } from 'react';
import { useProject } from '@/features/projects/useProjects.ts';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { assistantApi } from '@/api/assistant.ts';
import { ASSISTANT_SUMMARY_KEY } from './assistantKeys.ts';
import { newUuid } from '@/lib/uuid.ts';
import type { AssistantView } from '@/api/types.ts';
import { toAppError } from '@/api/errors.ts';
import { Spinner } from '@/components/Spinner.tsx';
import { ErrorState } from '@/components/ErrorState.tsx';
import { routes } from '@/lib/config.ts';
import { toast } from '@/hooks/useToast.ts';
import { track } from '@/lib/posthog.ts';
import { useObjectPurchase } from '@/features/upgrade/useObjectPurchase.tsx';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { TellStep } from './TellStep.tsx';
import { PriceStep } from './PriceStep.tsx';
import { SendStep } from './SendStep.tsx';
import { CheckStep } from './CheckStep.tsx';
import { DoneStep } from './DoneStep.tsx';
import { AssistantStepNav } from './AssistantSteps.tsx';

export const ASSISTANT_OPEN_KEY = ['assistant', 'open'] as const;
const runKey = (id: string) => ['assistant', 'run', id] as const;

/**
 * «Помічник» (iteration-assistant-2a): «Розкажи → Ціна → Клієнту», one screen per step. A run starts here
 * (`/projects/assistant`, `?project=` for an existing object, `?mode=text` to type) and continues at
 * `/projects/assistant/:sessionId` — the step lives on the server, so leaving half-way loses nothing.
 */
export function AssistantPage() {
  const { sessionId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { openPurchase, purchaseModal } = useObjectPurchase();
  const projectId = params.get('project') ?? undefined;
  // From «Що далі?» in his object: the object is already there — the screen names it and asks only for the job.
  const object = useProject(projectId ?? '');
  const [busy, setBusy] = useState(false);
  /** This object's FREE limit stopped the run — its estimate cap, or a view-only object past the FREE objects: the
   *  same line the object shows (PRO or 149 ₴ once), the words kept. */
  const [objectCap, setObjectCap] = useState<{ projectId: string; reason: 'estimates' | 'readOnly' } | null>(null);

  const run = useQuery({
    queryKey: runKey(sessionId ?? ''),
    queryFn: () => assistantApi.get(sessionId as string),
    enabled: Boolean(sessionId),
    // Another request is reading the words (a double tap, a second tab): look again until it is done.
    refetchInterval: (q) => (q.state.data?.busy ? 2000 : false),
  });
  // How this run was opened (`state.entry`): 'new' — just made from the home screen, 'object' — started in an
  // object (or its sketch), 'resume' — «Продовжити»; nothing (a link, a reload without it) — back or the fallback.
  const entry = (useLocation().state as { entry?: 'new' | 'object' | 'resume' } | null)?.entry;
  const runObject = run.data?.projectId ?? projectId;
  const goBack = useGoBack(runObject ? routes.project(runObject) : routes.home);

  useEffect(() => {
    if (!sessionId) track('assistant_opened', { entry: projectId ? 'object' : 'new_object' });
  }, [sessionId, projectId]);

  const show = (view: AssistantView) => {
    qc.setQueryData(runKey(view.id), view);
    void qc.invalidateQueries({ queryKey: ASSISTANT_OPEN_KEY });
    if (view.id !== sessionId) {
      void navigate(routes.assistantRun(view.id), { replace: true, state: { entry: projectId ? 'object' : 'new' } });
    }
  };

  /**
   * A limit or a blocked call keeps the words on the server: open THIS attempt's run (its id was made here) so «ще
   * раз» is one tap — never another object's run. No run on the server: the words stay in the field.
   */
  const failed = async (err: unknown, attempt?: string, projectForCap?: string) => {
    // The answer may be what was lost, not the run (owner, 2026-12-24): a run this attempt made that got past «Розкажи»
    // is simply opened — at any step, with no error, since nothing failed on the server.
    const kept = !sessionId && attempt ? await assistantApi.get(attempt).catch(() => null) : null;
    if (kept && kept.step !== 'TELL') {
      attemptRef.current = null;
      show(kept);
      return;
    }
    const e = toAppError(err);
    if (e.code === 'PROJECT_LIMIT_REACHED') {
      void qc.invalidateQueries({ queryKey: PLAN_LIMITS_KEY });
      openPurchase();
    } else if ((e.code === 'ESTIMATE_LIMIT_REACHED' || e.code === 'OBJECT_READ_ONLY') && (projectForCap ?? run.data?.projectId ?? projectId)) {
      setObjectCap({
        projectId: (projectForCap ?? run.data?.projectId ?? projectId)!,
        reason: e.code === 'ESTIMATE_LIMIT_REACHED' ? 'estimates' : 'readOnly',
      });
    } else {
      toast.error(e.message);
    }
    if (kept) {
      // The run is open now (waiting at «Розкажи»): it is retried as itself, a new submit is a new attempt.
      attemptRef.current = null;
      show(kept);
    }
  };

  /**
   * One id per attempt (owner, 2026-12-24): the same words for the same object after a dropped connection go again
   * under the SAME id, so the server answers with the run it may already have made; other words are a new attempt.
   */
  const attemptRef = useRef<{ key: string; id: string } | null>(null);
  const attemptFor = (text: string, object: string | undefined) => {
    const key = `${object ?? ''}
${text}`;
    if (attemptRef.current?.key !== key) attemptRef.current = { key, id: newUuid() };
    return attemptRef.current.id;
  };

  const submit = async (text: string, mode: 'voice' | 'text') => {
    if (busy) return;
    setBusy(true);
    track('assistant_input', { mode });
    // This attempt's own id (newUuid: crypto.randomUUID is missing on older Safari, deep review A5): a retry of the
    // same words is the same run, and after an error exactly this run is read back.
    const object = run.data?.projectId ?? projectId;
    const attempt = attemptFor(text, object);
    try {
      // A run that heard nothing is put away: the new words start a fresh one.
      if (sessionId && run.data?.step === 'TELL') await assistantApi.dismiss(sessionId).catch(() => undefined);
      show(await assistantApi.start(text, object, attempt));
      attemptRef.current = null;
    } catch (err) {
      await failed(err, attempt);
    } finally {
      setBusy(false);
    }
  };

  // «Спробувати на прикладі» while «Помічник» has never made him a price (2026-12-24).
  const summary = useQuery({ queryKey: ASSISTANT_SUMMARY_KEY, queryFn: () => assistantApi.summary(), enabled: !sessionId });
  const example = async () => {
    if (busy) return;
    setBusy(true);
    track('assistant_input', { mode: 'example' });
    try {
      show(await assistantApi.example(newUuid()));
      void qc.invalidateQueries({ queryKey: ASSISTANT_SUMMARY_KEY });
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      show(await assistantApi.run(sessionId));
    } catch (err) {
      await failed(err);
    } finally {
      setBusy(false);
    }
  };

  const choose = async (choice: string | null) => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      show(await assistantApi.chooseProject(sessionId, choice));
    } catch (err) {
      await failed(err, undefined, choice ?? undefined);
    } finally {
      setBusy(false);
    }
  };

  if (sessionId && run.isPending) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center text-brand">
        <Spinner size="lg" />
      </div>
    );
  }
  if (sessionId && run.isError) {
    return <ErrorState error={run.error} onRetry={() => void run.refetch()} />;
  }

  const view = run.data;
  /**
   * «←» from «Ціна» (owner, 2026-12-25): a run just made from the home screen → its new object, REPLACING the run
   * (the system «Назад» then goes home, never back into it); started in the object or opened with «Продовжити» →
   * back where he came from. «До обʼєкта» on «Готово» the same, except that «Продовжити» lands on the object too.
   */
  const leave = (toObjectAlways: boolean) => {
    if (view?.projectId && (entry === 'new' || (toObjectAlways && entry !== 'object'))) {
      void navigate(routes.project(view.projectId), { replace: true });
    } else {
      goBack();
    }
  };
  const toObject = () => leave(false);
  /** «Назад» through the steps (owner's fixes, 2026-12-23): Клієнту → Перевірка → Ціна → об'єкт; nothing is lost. */
  const stepBack = async (step: 'PRICE' | 'CHECK') => {
    if (!view || busy) return;
    setBusy(true);
    try {
      show(await assistantApi.back(view.id, step));
    } catch (err) {
      toast.error(toAppError(err).message);
    } finally {
      setBusy(false);
    }
  };
  const back = () => {
    if (view?.step === 'SEND') void stepBack('CHECK');
    else if (view?.step === 'CHECK') void stepBack('PRICE');
    else toObject();
  };

  let screen;
  if (!view || view.step === 'TELL') {
    screen = (
      <TellStep
        view={view}
        busy={busy}
        startTyping={params.get('mode') === 'text'}
        objectCap={objectCap ?? (projectId && object.data?.readOnly ? { projectId, reason: 'readOnly' } : null)}
        objectName={object.data?.name}
        inProject={Boolean(projectId)}
        onSubmit={submit}
        onExample={!sessionId && !projectId && summary.data?.triedAny === false ? () => void example() : undefined}
        onRetry={retry}
        onChoose={choose}
        onPickProject={(id) => void navigate(`${routes.assistant}?project=${id}${params.get('mode') === 'text' ? '&mode=text' : ''}`, { replace: true })}
        onBack={toObject}
      />
    );
  } else if (view.step === 'PRICE') {
    screen = <PriceStep view={view} onChange={show} onBack={back} />;
  } else if (view.step === 'CHECK') {
    screen = <CheckStep view={view} onChange={show} onBack={back} />;
  } else if (view.step === 'SEND') {
    screen = <SendStep view={view} onSent={show} onBack={() => back()} />;
  } else {
    screen = <DoneStep view={view} onToObject={() => leave(true)} />;
  }

  return (
    <AssistantStepNav.Provider value={(step) => void stepBack(step === 'price' ? 'PRICE' : 'CHECK')}>
      <div className="min-h-dvh bg-canvas">
        {screen}
        {purchaseModal}
      </div>
    </AssistantStepNav.Provider>
  );
}
