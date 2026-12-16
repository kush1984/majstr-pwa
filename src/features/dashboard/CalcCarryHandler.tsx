import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Modal, ModalFooter } from '@/components/Modal.tsx';
import { Button } from '@/components/Button.tsx';
import { toast } from '@/hooks/useToast.ts';
import { toAppError } from '@/api/errors.ts';
import { projectsApi } from '@/api/projects.ts';
import { useMe } from '@/features/auth/useMe.ts';
import { clearCarry, readCarry, type CalcCarry } from '@/lib/calcCarry.ts';
import { PLAN_LIMITS_KEY } from '@/features/plan/usePlanLimits.ts';
import { useCatalogNoticeOpen } from '@/features/catalog/CatalogUpdateNotice.tsx';

/** An account this young signed up FROM the calculator: its object is made without asking. */
const JUST_REGISTERED_MS = 2 * 60 * 60 * 1000;

export function justRegistered(createdAt: string | undefined, now: number): boolean {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(created) && now - created < JUST_REGISTERED_MS;
}

/**
 * The calculation a public calculator page carried through sign-up (src/lib/calcCarry.ts) becomes his first
 * object — on the home screen, i.e. past «Чим займаєтесь?», which ticked the calculator's trade so his catalog
 * holds its positions. A master who registered just now gets it at once; one who already had an account and
 * only signed in is ASKED «Створити обʼєкт з цього розрахунку?» — never an object made behind his back.
 */
export function CalcCarryHandler() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [asking, setAsking] = useState<CalcCarry | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const catalogNoticeOpen = useCatalogNoticeOpen();

  const create = async (carry: CalcCarry) => {
    setBusy(true);
    try {
      const made = await projectsApi.fromCalculator(carry.calculator, carry.inputs, carry.objectId);
      clearCarry();
      await qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: PLAN_LIMITS_KEY });
      toast.success(t(made.missing.length > 0 ? 'calcCarry.createdMissing' : 'calcCarry.created'));
      void navigate(`/projects/${made.projectId}`);
    } catch (err) {
      const e = toAppError(err);
      // A refusal (the FREE cap, a stale calculation) will not change on a retry; a lost connection may.
      if (e.status !== undefined && e.status >= 400 && e.status < 500) clearCarry();
      toast.error(e.status === 403 || e.status === 402 ? e.message : t('calcCarry.failed'));
    } finally {
      setBusy(false);
      setAsking(null);
    }
  };

  useEffect(() => {
    if (!me || started.current) return;
    const carry = readCarry();
    if (!carry) return;
    started.current = true;
    if (justRegistered(me.createdAt, Date.now())) void create(carry);
    else setAsking(carry);
    // `create` is stable enough for a run-once effect: it reads nothing that changes before it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  // One sheet at a time: «Ваш каталог оновлено» goes first, the question waits behind it.
  if (!asking || catalogNoticeOpen) return null;
  return (
    <Modal open onClose={() => { clearCarry(); setAsking(null); }} title={t('calcCarry.confirmTitle')}>
      <p className="text-sm text-secondary">{t('calcCarry.confirmText')}</p>
      <ModalFooter>
        <div className="flex flex-col gap-2">
          <Button fullWidth loading={busy} onClick={() => void create(asking)}>{t('calcCarry.create')}</Button>
          <Button fullWidth variant="ghost" onClick={() => { clearCarry(); setAsking(null); }}>
            {t('calcCarry.skip')}
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  );
}
