import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssistantChoice, AssistantView } from '@/api/types.ts';
import { authApi } from '@/api/auth.ts';
import { Button } from '@/components/Button.tsx';
import { Spinner } from '@/components/Spinner.tsx';
import { toast } from '@/hooks/useToast.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { useSpeechDictation } from '@/hooks/useSpeechDictation.ts';
import { cn } from '@/lib/cn.ts';
import { AssistantSteps } from './AssistantSteps.tsx';
import { AssistantHeader } from './AssistantHeader.tsx';
import { exampleKind } from './exampleKind.ts';
import { setBottomBarHeight } from '@/lib/bottomBar.ts';
import { ReadOnlyObjectBanner } from '@/features/plan/ReadOnlyObjectBanner.tsx';
import { isTerminalStage, useProjects } from '@/features/projects/useProjects.ts';

const MAX_TEXT = 4000;

/**
 * «Розкажи» (iteration-assistant-2a). One big microphone when the browser can listen; otherwise — the installed
 * app on an iPhone has no Web Speech — straight to the field with «натисни 🎤 на клавіатурі»: never a silent
 * microphone. What he said stays editable before «Скласти ціну». A run that is waiting (an unconfirmed email, a
 * limit, nothing heard) shows here with his words kept on the server and one way on.
 */
export function TellStep({
  view,
  busy,
  startTyping,
  objectCap,
  objectName,
  onSubmit,
  onRetry,
  onBack,
  inProject = false,
  onChoose,
  onPickProject,
  onExample,
}: {
  view?: AssistantView;
  busy: boolean;
  startTyping: boolean;
  /** The object whose FREE limit stopped the run — its «Зняти ліміт» line shows here. */
  objectCap?: { projectId: string; reason: 'estimates' | 'readOnly' } | null;
  /** His existing object (from «Що далі?»), before the run has a view — named in the header, no address asked. */
  objectName?: string;
  onSubmit: (text: string, mode: 'voice' | 'text') => void;
  onRetry: () => void;
  onBack: () => void;
  /** Opened for his object (`?project=`): never «Новий об'єкт», also while the object is still loading. */
  inProject?: boolean;
  /** «Додати в «…»» (his object id) or «Новий об'єкт» (null), when what he said names one of his objects. */
  onChoose?: (projectId: string | null) => void;
  /** «У наявний» on a fresh start: his object picked from the list. */
  onPickProject?: (projectId: string) => void;
  /** «Спробувати на прикладі»: shown while «Помічник» never made him a price — the phrase is put in, priced in his sample. */
  onExample?: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(startTyping);
  const usedVoice = useRef(false);
  const mic = useSpeechDictation({
    onFinal: (heard) => {
      usedVoice.current = true;
      setText((s) => (s ? `${s} ${heard}` : heard).slice(0, MAX_TEXT));
    },
  });
  const voice = mic.available && !typing;
  const kept = view?.step === 'TELL';
  const inObject = Boolean(view?.projectId ?? objectName) || inProject;
  const kicker = view?.projectName ?? objectName ?? t(inObject ? 'assistant.tell.kickerObject' : 'assistant.tell.kickerNew');
  const [picking, setPicking] = useState(false);

  // The email confirmed in another tab or on the phone's mail app: carry on by itself, once.
  const me = useMe();
  const resumed = useRef(false);
  useEffect(() => {
    if (view?.waitingEmail && me.data?.emailVerified && !resumed.current) {
      resumed.current = true;
      onRetry();
    }
  }, [view?.waitingEmail, me.data?.emailVerified, onRetry]);

  const submit = () => {
    if (mic.listening) mic.stop();
    const value = text.trim();
    if (value) onSubmit(value, usedVoice.current ? 'voice' : 'text');
  };

  if (busy || view?.busy) {
    return (
      <div className="mx-auto flex min-h-[70dvh] max-w-xl flex-col items-center justify-center gap-3 px-4 text-center">
        <Spinner size="lg" />
        <p className="text-base font-semibold text-primary">{t('assistant.tell.working')}</p>
        <p className="text-sm text-muted">{t('assistant.tell.workingHint')}</p>
      </div>
    );
  }

  // What he said names one of his objects: the answer is the only thing on the screen — no field, no microphone to
  // start over with by mistake.
  if (kept && (view.choices?.length ?? 0) > 0) {
    return (
      <TellShell kicker={t('assistant.tell.kickerObject')} title={t('assistant.tell.choiceScreen')} onBack={onBack}>
        {objectCap && <ReadOnlyObjectBanner projectId={objectCap.projectId} reason={objectCap.reason} />}
        <ProjectChoiceCard choices={view.choices ?? []} onChoose={(id) => onChoose?.(id)} />
      </TellShell>
    );
  }

  if (kept && view.waitingEmail) {
    return (
      <TellShell kicker={kicker} title={t(inObject ? 'assistant.tell.titleObject' : 'assistant.tell.title')} onBack={onBack}>
        <div className="rounded-card border border-brand-soft-2 bg-brand-soft p-4">
          <p className="text-[15px] font-bold text-primary">{t('assistant.tell.emailTitle')}</p>
          <p className="mt-1 text-sm leading-snug text-secondary">{t('assistant.tell.emailText')}</p>
          <button
            type="button"
            className="mt-3 text-sm font-semibold text-brand-dark"
            onClick={() => {
              void authApi.resendVerification().then(
                () => toast.success(t('assistant.tell.emailResent')),
                () => toast.error(t('assistant.tell.emailResendFailed')),
              );
            }}
          >
            {t('assistant.tell.emailResend')}
          </button>
        </div>
        <Bottom>
          <Button fullWidth className="py-3.5 text-base" variant="secondary" onClick={onRetry}>
            {t('assistant.tell.emailConfirmed')}
          </Button>
        </Bottom>
      </TellShell>
    );
  }

  return (
    <TellShell kicker={kicker} title={t(inObject ? 'assistant.tell.titleObject' : 'assistant.tell.title')} onBack={onBack}>
      {objectCap && <ReadOnlyObjectBanner projectId={objectCap.projectId} reason={objectCap.reason} />}
      {!view && !inObject && onPickProject && (
        <div className="mb-3 grid grid-cols-2 gap-1 rounded-card bg-surface-sunken p-1" role="radiogroup" aria-label={t('assistant.tell.whereLabel')}>
          <button type="button" role="radio" aria-checked={!picking} onClick={() => setPicking(false)}
            className={cn('min-h-[40px] rounded-[10px] text-sm font-semibold', !picking ? 'bg-surface text-primary shadow-sm' : 'text-muted')}>
            {t('assistant.tell.whereNew')}
          </button>
          <button type="button" role="radio" aria-checked={picking} onClick={() => setPicking(true)}
            className={cn('min-h-[40px] rounded-[10px] text-sm font-semibold', picking ? 'bg-surface text-primary shadow-sm' : 'text-muted')}>
            {t('assistant.tell.whereExisting')}
          </button>
        </div>
      )}
      {picking && onPickProject && <ProjectPicker onPick={onPickProject} />}
      {kept && !text && !objectCap && (
        <div className="mb-3 rounded-card border border-amber bg-amber-soft p-3.5">
          <p className="text-sm font-bold text-amber-strong">
            {view.heardNothing ? t('assistant.tell.heardNothing') : t('assistant.tell.keptTitle')}
          </p>
          {!view.heardNothing && (
            <button type="button" className="mt-2 text-sm font-semibold text-brand-dark" onClick={onRetry}>
              {t('assistant.tell.keptRetry')}
            </button>
          )}
        </div>
      )}
      <div className="mb-3 rounded-card border border-border bg-surface p-3.5">
        <p className="text-[15px] font-bold text-primary">{t('assistant.tell.howTitle')}</p>
        <p className="mt-1 text-sm leading-snug text-muted">{t(inObject ? 'assistant.tell.howTextObject' : 'assistant.tell.howText')}</p>
        {onExample && !picking && !text && (
          <button
            type="button"
            className="mt-2 min-h-9 text-sm font-semibold text-brand-dark underline decoration-dotted underline-offset-2"
            onClick={() => {
              setText(t(`assistant.tell.examplePhrase.${exampleKind(me.data?.trades)}`));
              onExample();
            }}
          >
            {t('assistant.tell.example')}
          </button>
        )}
      </div>
      <div className={cn('rounded-card border bg-surface p-3.5', mic.listening ? 'border-brand' : 'border-border')}>
        {mic.listening && (
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-brand-dark">● {t('assistant.tell.hearing')}</p>
        )}
        <textarea
          value={mic.interim ? `${text}${text ? ' ' : ''}${mic.interim}` : text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT))}
          readOnly={mic.listening}
          rows={voice ? 5 : 7}
          maxLength={MAX_TEXT}
          aria-label={t('assistant.tell.fieldLabel')}
          placeholder={inObject
            ? t(voice ? 'assistant.tell.placeholderVoiceObject' : 'assistant.tell.placeholderTextObject')
            : t(voice ? 'assistant.tell.placeholderVoice' : 'assistant.tell.placeholderText')}
          className="w-full resize-none border-0 bg-transparent p-0 text-[15px] leading-relaxed text-primary placeholder:text-faint focus:outline-none focus:ring-0"
        />
        {!voice && <p className="mt-2 text-xs text-muted">{t('assistant.tell.keyboardMic')}</p>}
        {mic.heardNothing && voice && <p className="mt-2 text-xs text-amber-strong">{t('assistant.tell.micSilent')}</p>}
      </div>

      <Bottom>
        {voice && (mic.listening || !text.trim()) ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => (mic.listening ? mic.stop() : mic.start())}
              aria-label={mic.listening ? t('assistant.tell.stop') : t('assistant.tell.speak')}
              className={cn(
                'flex h-20 w-20 items-center justify-center rounded-full bg-brand text-3xl text-white shadow-cta',
                mic.listening && 'ring-8 ring-brand-soft',
              )}
            >
              {mic.listening ? '⏹' : '🎤'}
            </button>
            <p className="text-sm font-semibold text-primary">
              {mic.listening ? t('assistant.tell.listening') : t('assistant.tell.tapToSpeak')}
            </p>
            <button type="button" className="text-sm font-semibold text-brand-dark" onClick={() => setTyping(true)}>
              ✍️ {t('assistant.tell.rather')}
            </button>
          </div>
        ) : (
          <div className="space-y-1">
            <Button fullWidth className="py-3.5 text-base shadow-cta" disabled={!text.trim()} onClick={submit}>
              {t('assistant.tell.submit')}
            </Button>
            {voice && (
              <button type="button" className="w-full py-2 text-center text-sm font-semibold text-muted" onClick={() => mic.start()}>
                🎤 {t('assistant.tell.more')}
              </button>
            )}
          </div>
        )}
      </Bottom>
    </TellShell>
  );
}

/**
 * «Додати в «Садова 14» чи новий об'єкт?» — what he said names one of his live objects. Nothing is made until he
 * answers; a view-only object is shown as such (choosing it says why it cannot take the estimate).
 */
function ProjectChoiceCard({ choices, onChoose }: { choices: AssistantChoice[]; onChoose: (projectId: string | null) => void }) {
  const { t } = useTranslation();
  return (
    <div className="mb-3 rounded-card border border-brand bg-brand-soft p-3.5">
      <p className="text-[15px] font-bold text-primary">{t('assistant.tell.choiceTitle')}</p>
      <div className="mt-2 space-y-1.5">
        {choices.map((c) => (
          <button key={c.projectId} type="button" onClick={() => onChoose(c.projectId)}
            className="flex min-h-[48px] w-full flex-col items-start justify-center rounded-xl bg-surface px-3 py-2 text-left">
            <span className="text-sm font-bold text-primary">{t('assistant.tell.choiceInto', { name: c.name })}</span>
            {c.readOnly
              ? <span className="text-xs text-amber-strong">{t('assistant.tell.choiceReadOnly')}</span>
              : c.address && <span className="text-xs text-muted">{c.address}</span>}
          </button>
        ))}
        <button type="button" onClick={() => onChoose(null)}
          className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm font-semibold text-brand-dark">
          {t('assistant.tell.choiceNew')}
        </button>
      </div>
    </div>
  );
}

/** «У наявний»: his live objects — not the sample, not completed or cancelled — newest first. */
function ProjectPicker({ onPick }: { onPick: (projectId: string) => void }) {
  const { t } = useTranslation();
  const list = useProjects();
  const live = (list.data ?? []).filter((p) => !p.sample && !isTerminalStage(p.stage) && p.stage !== 'AWAITING_PAYMENT');
  return (
    <div className="mb-3 overflow-hidden rounded-card border border-border bg-surface">
      {list.isPending && <div className="flex justify-center p-4 text-brand"><Spinner /></div>}
      {list.isSuccess && live.length === 0 && <p className="p-3.5 text-sm text-muted">{t('assistant.tell.noObjects')}</p>}
      {live.map((p) => (
        <button key={p.id} type="button" onClick={() => onPick(p.id)}
          className="flex min-h-[48px] w-full flex-col items-start justify-center border-b border-border px-3.5 py-2 text-left last:border-b-0">
          <span className="text-sm font-semibold text-primary">{p.name}</span>
          {p.address && <span className="text-xs text-muted">{p.address}</span>}
        </button>
      ))}
    </div>
  );
}

/** The screen around «Розкажи»: header, steps, content. Outside the step so the field never remounts. */
function TellShell({ kicker, title, onBack, children }: {
  kicker: string;
  title: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <div className="flex flex-1 flex-col px-4 pt-4">
        <AssistantHeader kicker={kicker} title={title} onBack={onBack} />
        <AssistantSteps current="tell" />
        {children}
      </div>
    </div>
  );
}

/** The thumb zone: the screen's one action, pinned to the bottom. */
export function Bottom({ children }: { children: ReactNode }) {
  // Its height goes to the toasts, so on a phone they show above this bar — never over «Далі» (owner, 2026-12-24).
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setBottomBarHeight(el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return () => setBottomBarHeight(0);
    const watch = new ResizeObserver(() => setBottomBarHeight(el.offsetHeight));
    watch.observe(el);
    return () => {
      watch.disconnect();
      setBottomBarHeight(0);
    };
  }, []);
  return (
    <div ref={ref} className="sticky bottom-0 -mx-4 mt-auto border-t border-border bg-surface px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3">
      {children}
    </div>
  );
}
