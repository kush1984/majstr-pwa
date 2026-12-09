import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, closestCorners, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ConfirmDialog } from '@/components/ConfirmDialog.tsx';
import { DragGrip } from '@/components/DragGrip.tsx';
import { LineNote } from './LineNote.tsx';
import { TradeBadge } from '@/components/TradeBadge.tsx';
import { useCollapsedCategories } from './useCollapsedCategories.ts';
import { formatMoney, formatNumber } from '@/lib/format.ts';
import { cn } from '@/lib/cn.ts';
import { percentLabel } from './percentLine.ts';
import { InlineItemBody, type InlineCommit } from './InlineItemBody.tsx';
import type { EstimateItemResponse, Trade } from '@/api/types.ts';
import {
  flatten, ITEM_ID, resolveDrag, SECTION_ID, sectionId, toSections, type Section,
} from './estimateArrange.ts';
import { placeRoom, toRooms } from './estimateRooms.ts';

/**
 * Which droppable a drag is over.
 *
 * Dragging a SECTION only ever considers other sections, and by corners rather than centres. Both
 * halves matter. With every line also a candidate, the nearest thing to a moving category was
 * almost always a line — lines are small and there are dozens of them, while a section's centre
 * sits buried in the middle of its own block. And with `closestCenter` between blocks of wildly
 * different heights, a short category had to be dragged past the MIDDLE of a thirty-line one before
 * it would give way, which is the "то тягнеться, то не тягнеться". Corners react at the edge.
 *
 * Dragging a line is left alone: a line is dropped on another line, and that already worked.
 */
const collisionDetection: CollisionDetection = (args) => {
  if (!String(args.active.id).startsWith(SECTION_ID)) return closestCenter(args);
  return closestCorners({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith(SECTION_ID)),
  });
};

/**
 * The estimate's lines, grouped into sections and rearrangeable by dragging.
 *
 * <p>Three moves: a line inside its section, a line into ANOTHER section (which changes its category,
 * so it asks first), and a whole section with everything in it.</p>
 *
 * Dragging is on a dedicated grip, never the row. The row is a button that opens the line for editing,
 * and making the whole thing draggable would turn every tap into a coin flip between editing and
 * moving — on a phone, with a hand in a work glove, that is not a trade worth making.
 *
 * Sections are not stored anywhere: a section IS the lines sharing a category, ordered by the first of
 * them. So moving a section is moving its lines together, and the whole feature reduces to one
 * renumbering — see estimateArrange.
 */
/**
 * A bundle lands every line at quantity 0: priced, not yet measured. On the board it must not read
 * like a filled line worth 0 ₴. A «%» line has its own rules, and a signed estimate is final.
 */
function isUnquantified(item: EstimateItemResponse, signed: boolean): boolean {
  return !signed && item.unit !== 'PERCENT' && Number(item.quantity) === 0;
}

interface BoardProps {
  items: EstimateItemResponse[];
  /** Keys the per-estimate collapse memory in `localStorage`. See `useCollapsedCategories`. */
  estimateId: string;
  /** A signed estimate is read-only: no grips, no drags. */
  signed: boolean;
  /** Ids added/edited this session — faintly highlighted so a change isn't lost in a long list. */
  touched?: ReadonlySet<string>;
  /** Ids from the MOST RECENT add/edit — a step brighter than the rest of `touched`, so the master
   *  can see at a glance which line he last worked on while stepping through a long estimate. */
  lastTouched?: ReadonlySet<string>;
  onEdit: (item: EstimateItemResponse) => void;
  /** Present = rows edit in place (INLINE_ITEM_EDITING); absent = a tap opens the dialog. */
  onInline?: InlineCommit;
  /** The new arrangement, flat and in order, each line carrying the section it now belongs to. */
  onArrange: (arranged: EstimateItemResponse[]) => void;
  /**
   * Selection mode, when the master is picking lines to delete or to mark up.
   *
   * Absent = the ordinary board. Present, it takes over the row's tap: dragging and editing are
   * both out of the way, because a tap that might mean three different things is worse than three
   * modes that each mean one.
   */
  selection?: Selection;
  /** «Додати позицію» under a room of a consolidated estimate (V232): the new line goes into it. */
  onAddInRoom?: (room: string | null) => void;
}

export function EstimateItemsBoard(props: BoardProps) {
  const { items, estimateId, signed, selection, onArrange, onAddInRoom } = props;
  const { t } = useTranslation();
  // Built once per render: a percentage row names the line it is measured against — in any room.
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // Distinct non-null trades in this estimate. NULL rows don't count (see V125 header): NULL means
  // "we don't know", not a real trade. The badge on category headers appears only when 2+.
  const showTradeBadges = useMemo(() => {
    const seen = new Set<Trade>();
    for (const it of items) {
      if (it.trade) seen.add(it.trade);
      if (seen.size >= 2) return true;
    }
    return false;
  }, [items]);
  // A consolidated estimate is shown as the estimates it was made of (V232): per room its own works
  // and materials, each still in its categories, and what the room costs. An ordinary estimate has
  // no rooms and renders exactly as before.
  const rooms = useMemo(() => toRooms(items), [items]);

  if (!rooms) {
    return (
      <ItemsBlock
        {...props}
        byId={byId}
        showTradeBadges={showTradeBadges}
        startNumber={1}
        collapseKey={estimateId}
      />
    );
  }

  // Numbering runs 1..N across every room, so the last number is still the estimate's line count.
  const firstNumbers = rooms.map((_, r) => rooms.slice(0, r).reduce((n, prev) => n + prev.items.length, 1));
  return (
    <>
      {rooms.map((room, r) => {
        const total = room.items.reduce((sum, i) => sum + i.lineTotal, 0);
        const name = room.name ?? t('estimate.noRoom');
        return (
          <section key={room.name ?? ''} className="mb-6">
            <div className="mb-3 flex items-baseline justify-between gap-2 border-b-2 border-brand pb-1.5">
              <h3 className="min-w-0 flex-1 truncate text-base font-extrabold">{name}</h3>
              <span className="whitespace-nowrap text-sm font-extrabold">{formatMoney(total)}</span>
            </div>
            <ItemsBlock
              {...props}
              items={room.items}
              byId={byId}
              showTradeBadges={showTradeBadges}
              startNumber={firstNumbers[r]}
              // Fold memory per room: «Демонтаж» folded in the kitchen stays open in the bathroom.
              collapseKey={`${estimateId}:room:${room.name ?? ''}`}
              onArrange={(arranged) => onArrange(placeRoom(rooms, room, arranged))}
            />
            {onAddInRoom && !signed && !selection && (
              <button
                type="button"
                onClick={() => onAddInRoom(room.name)}
                // ml-8: the card column starts past the w-7 grip gutter + gap-1 of every row.
                className="ml-8 flex min-h-11 w-[calc(100%-2rem)] items-center justify-center gap-2 rounded-xl border border-dashed border-brand py-2.5 text-sm font-semibold text-brand"
              >
                {t('estimate.addItemInRoom', { room: name })}
              </button>
            )}
            <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-border pt-2 pl-8 text-sm font-bold">
              <span className="min-w-0 truncate">{t('estimate.roomTotal', { room: name })}</span>
              <span className="whitespace-nowrap">{formatMoney(total)}</span>
            </div>
          </section>
        );
      })}
    </>
  );
}

/**
 * One set of lines — the whole estimate, or one room of a consolidated one — split into works and
 * materials and into their category sections, rearrangeable by dragging.
 */
function ItemsBlock({
  items,
  signed,
  touched,
  lastTouched,
  onEdit,
  onInline,
  onArrange,
  selection,
  byId,
  showTradeBadges,
  startNumber,
  collapseKey,
}: BoardProps & {
  byId: Map<string, EstimateItemResponse>;
  showTradeBadges: boolean;
  /** Position number of this block's first line, counted from the top of the whole estimate. */
  startNumber: number;
  /** Keys the collapse memory — the estimate, or one room of it. */
  collapseKey: string;
}) {
  const { t } = useTranslation();
  // Split by TYPE first, like the PDF's РОБОТИ / МАТЕРІАЛИ sections. Each type gets its OWN
  // DndContext below, which is what makes the works↔materials boundary impossible to cross by
  // dragging: a drag started in one context can only ever drop on that context's droppables, so a
  // line's type can never change by a drag, and a whole category can't jump the divide either.
  const works = useMemo(() => items.filter((i) => i.type === 'WORK'), [items]);
  const materials = useMemo(() => items.filter((i) => i.type === 'MATERIAL'), [items]);
  const worksSections = useMemo(() => toSections(works), [works]);
  const materialsSections = useMemo(() => toSections(materials), [materials]);
  /** A cross-category move waiting on the master's yes — see the dialog at the bottom. */
  const [pending, setPending] = useState<{ arranged: EstimateItemResponse[]; from: string; to: string } | null>(null);

  // The saved order is always works-first: dragging within a type reorders that type, the other is
  // carried through untouched, and the flat result mirrors the PDF (all works, then all materials).
  const combine = (type: 'WORK' | 'MATERIAL', next: Section<EstimateItemResponse>[]) =>
    type === 'WORK'
      ? [...flatten(next), ...flatten(materialsSections)]
      : [...flatten(worksSections), ...flatten(next)];

  const onDragEndFor = (type: 'WORK' | 'MATERIAL', sections: Section<EstimateItemResponse>[]) =>
    ({ active, over }: DragEndEvent) => {
      const outcome = resolveDrag(sections, String(active.id), over ? String(over.id) : null);
      if (outcome.kind === 'apply') {
        onArrange(combine(type, outcome.sections));
      } else if (outcome.kind === 'confirm') {
        setPending({
          arranged: combine(type, outcome.sections),
          from: label(outcome.from, t),
          to: label(outcome.to, t),
        });
      }
    };

  // Headings only when the estimate actually has both — a works-only sheet (the common case, the
  // catalog is works-only) reads exactly as before, no «РОБОТИ» banner over a single block.
  const bothTypes = works.length > 0 && materials.length > 0;

  const collapse = useCollapsedCategories(collapseKey);

  return (
    <>
      {works.length > 0 && (
        <TypeGroup
          heading={bothTypes ? t('estimate.works') : null}
          sections={worksSections}
          startNumber={startNumber}
          signed={signed}
          touched={touched}
          lastTouched={lastTouched}
          onEdit={onEdit}
          onInline={onInline}
          selection={selection}
          byId={byId}
          onDragEnd={onDragEndFor('WORK', worksSections)}
          showTradeBadges={showTradeBadges}
          collapse={collapse}
        />
      )}
      {materials.length > 0 && (
        <TypeGroup
          heading={bothTypes ? t('estimate.materials') : null}
          sections={materialsSections}
          startNumber={startNumber + works.length}
          signed={signed}
          touched={touched}
          lastTouched={lastTouched}
          onEdit={onEdit}
          onInline={onInline}
          selection={selection}
          byId={byId}
          onDragEnd={onDragEndFor('MATERIAL', materialsSections)}
          showTradeBadges={showTradeBadges}
          collapse={collapse}
        />
      )}

      <ConfirmDialog
        open={pending !== null}
        title={t('estimate.moveSectionTitle')}
        message={t('estimate.moveSectionMessage', { from: pending?.from, to: pending?.to })}
        confirmLabel={t('estimate.moveSectionConfirm')}
        onConfirm={() => {
          if (pending) onArrange(pending.arranged);
          setPending(null);
        }}
        onClose={() => setPending(null)}
      />
    </>
  );
}

/**
 * One type's block: the РОБОТИ / МАТЕРІАЛИ heading (with its subtotal), then that type's category
 * sections inside their OWN DndContext. The separate context is the whole point — it fences dragging
 * to this type, so a line or a category can never cross into the other.
 */
function TypeGroup({
  heading, sections, startNumber, signed, touched, lastTouched, onEdit, onInline, selection, byId, onDragEnd,
  showTradeBadges, collapse,
}: {
  /** The section heading, or null to render the block bare (a single-type estimate). */
  heading: string | null;
  sections: Section<EstimateItemResponse>[];
  /** Position number of this group's first line, so numbering runs 1..N across both groups. */
  startNumber: number;
  signed: boolean;
  touched?: ReadonlySet<string>;
  lastTouched?: ReadonlySet<string>;
  onEdit: (item: EstimateItemResponse) => void;
  onInline?: InlineCommit;
  selection?: Selection;
  byId: Map<string, EstimateItemResponse>;
  onDragEnd: (e: DragEndEvent) => void;
  /** True iff this estimate has ≥ 2 distinct non-null trades — decides whether to render the badge. */
  showTradeBadges: boolean;
  collapse: ReturnType<typeof useCollapsedCategories>;
}) {
  const sensors = useSensors(
    // 8px before a drag begins: a tap on the grip still registers as a tap, and a swipe to scroll
    // is not stolen. The grip also sets touch-action:none so the browser does not scroll instead.
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const subtotal = sections.reduce((sum, s) => sum + s.items.reduce((n, i) => n + i.lineTotal, 0), 0);

  return (
    <div className="mb-2">
      {heading && (
        <div className="mb-2 mt-1 flex items-center justify-between border-b border-border pb-1.5">
          <span className="text-sm font-extrabold uppercase tracking-wide text-primary">{heading}</span>
          <span className="text-sm font-bold text-muted">{formatMoney(subtotal)}</span>
        </div>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        modifiers={[restrictToVerticalAxis]}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={sections.map(sectionId)} strategy={verticalListSortingStrategy}>
          {/* The running number is continued from startNumber, across sections AND across the two
              groups, so the last number on screen is still the estimate's position count. */}
          {sections.map((section, s) => (
            <SectionBlock
              key={sectionId(section)}
              section={section}
              firstNumber={sections.slice(0, s).reduce((n, prev) => n + prev.items.length, startNumber)}
              signed={signed}
              touched={touched}
              lastTouched={lastTouched}
              onEdit={onEdit}
          onInline={onInline}
              selection={selection}
              byId={byId}
              showTradeBadges={showTradeBadges}
              collapse={collapse}
            />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}

function label(category: string, t: (k: string) => string): string {
  return category === '' ? t('catalog.noCategory') : category;
}

interface Selection {
  selected: Set<string>;
  /**
   * Which rows may be picked at all. Absent = every row, which is what deleting wants. A markup
   * applies only to WORK lines that are not «%», and a row outside that set carries NO tick rather
   * than a disabled one — the same rule the row checkbox was built on: a checkbox that does nothing
   * when you tap it is worse than no checkbox.
   */
  canSelect?: (item: EstimateItemResponse) => boolean;
  onToggle: (id: string) => void;
  /** Tick or clear a whole category at once — see the note where it is rendered. */
  onToggleSection: (ids: string[], select: boolean) => void;
}

/** The tick itself. `aria-hidden` — the pressed state is announced by the button that owns it. */
function Tick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex h-5 w-5 items-center justify-center rounded border text-[11px] font-bold ${
        on ? 'border-brand bg-brand text-white' : 'border-border text-transparent'
      }`}
    >
      ✓
    </span>
  );
}

function SectionBlock({
  section, firstNumber, signed, touched, lastTouched, onEdit, onInline, selection, byId,
  showTradeBadges, collapse,
}: {
  section: Section<EstimateItemResponse>;
  byId: Map<string, EstimateItemResponse>;
  /** Position number of this section's first line, counted from the top of the whole estimate. */
  firstNumber: number;
  signed: boolean;
  touched?: ReadonlySet<string>;
  lastTouched?: ReadonlySet<string>;
  onEdit: (item: EstimateItemResponse) => void;
  onInline?: InlineCommit;
  selection?: Selection;
  showTradeBadges: boolean;
  collapse: ReturnType<typeof useCollapsedCategories>;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sectionId(section),
    disabled: signed || !!selection,
  });
  // The section tick answers for the rows it can actually pick, not for every row it contains: in
  // markup mode a mixed section's materials are not part of the question.
  const canSelect = selection?.canSelect;
  const ids = (canSelect ? section.items.filter(canSelect) : section.items).map((i) => i.id);
  // `every` on an empty list is TRUE, which would paint a ticked box on a section that has nothing
  // to tick — hence the length guard rather than a bare `every`.
  const allPicked = selection ? ids.length > 0 && ids.every((id) => selection.selected.has(id)) : false;
  // What this stage costs. The master is asked it on site far more often than the grand total.
  const subtotal = section.items.reduce((sum, i) => sum + i.lineTotal, 0);
  const collapsed = collapse.isCollapsed(section.category);
  const unquantifiedCount = section.items.filter((i) => isUnquantified(i, signed)).length;
  // The header carries the section's dominant trade. A category almost always belongs to ONE trade
  // (a stage inside it); on the rare mix, the first item's trade is used — same rule as sortOrder,
  // «the section IS the run of lines sharing a category, ordered by the first of them».
  const trade = section.items.find((i) => i.trade)?.trade ?? null;

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`mb-4 rounded-xl ${isDragging ? 'bg-brand-soft/40 opacity-90 shadow-lg' : ''}`}
    >
      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-brand">
        {/* The category checkbox is what makes this feature worth building. A master who applies a
            167-position catalog keeps one trade's worth and drops the rest — he is not picking
            scattered lines, he is dropping whole categories. Ticking «Басейни» turns thirty taps
            into one, and it is the difference between a usable big template and an unusable one. */}
        {selection ? (
          ids.length === 0 ? (
            // Nothing here is pickable in this mode. An empty gutter, not a missing one, so the
            // header still lines up with the rows under it.
            <span aria-hidden className="w-7 flex-shrink-0" />
          ) : (
          <button
            type="button"
            onClick={() => selection.onToggleSection(ids, !allPicked)}
            aria-pressed={allPicked}
            aria-label={t('estimate.selectSection', { name: label(section.category, t) })}
            className="flex h-11 w-7 flex-shrink-0 items-center justify-center"
          >
            <Tick on={allPicked} />
          </button>
          )
        ) : (
          !signed && <DragGrip listeners={listeners} attributes={attributes} label={t('estimate.dragSection')} />
        )}
        {/* Chevron + name are ONE button — the whole header row is the fold target. A tiny 8-px
            chevron is unfairly hard to hit on a phone; a header-wide tap is the master's expected
            interaction. `type="button"` so the tap never accidentally submits an ancestor form. */}
        <button
          type="button"
          onClick={() => collapse.toggle(section.category)}
          aria-expanded={!collapsed}
          aria-label={t(collapsed ? 'estimate.expandSection' : 'estimate.collapseSection',
              { name: label(section.category, t) })}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {/* Larger than the surrounding uppercase `text-[11px]` header — master feedback
              2026-09-04: «іконка згортання дуже маленька». `w-4` gives a stable slot so the
              chevron doesn't jump 1 px when it rotates 90°. */}
          <span
            aria-hidden
            className={`inline-flex w-4 items-center justify-center text-base leading-none text-brand transition-transform ${collapsed ? '' : 'rotate-90'}`}
          >
            ▸
          </span>
          <span className="h-1.5 w-1.5 rounded-full bg-brand" />
          <span className="min-w-0 flex-1 truncate">{label(section.category, t)}</span>
          {showTradeBadges && trade && <TradeBadge trade={trade} />}
        </button>
        {collapsed && (
          // A collapsed section still tells the master how many lines it hides, so the fold is not
          // a "did I lose those?" moment. Rendered outside the button so it never becomes part of
          // the fold-toggle target area.
          <span className="font-normal normal-case text-muted">({section.items.length})</span>
        )}
        {/* The ONE place a missing quantity is announced: each such line just says «к-сть?» where
            its number goes, instead of a sentence under every one of them. */}
        {unquantifiedCount > 0 && (
          <span className="whitespace-nowrap rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-semibold normal-case tracking-normal text-amber-strong">
            {t('estimate.unquantifiedCount', { count: unquantifiedCount })}
          </span>
        )}
        <span className="font-bold normal-case text-muted">{formatMoney(subtotal)}</span>
      </div>

      {!collapsed && (
        // One white block per section, rows split by a hairline — a document, not a stack of cards.
        <div className="divide-y divide-divider rounded-xl border border-border bg-surface">
          <SortableContext
            items={section.items.map((i) => ITEM_ID + i.id)}
            strategy={verticalListSortingStrategy}
          >
            {section.items.map((item, i) => (
              <ItemRow
                key={item.id}
                item={item}
                number={firstNumber + i}
                signed={signed}
                touched={touched}
                lastTouched={lastTouched}
                onEdit={onEdit}
          onInline={onInline}
                selection={selection}
                byId={byId}
              />
            ))}
          </SortableContext>
        </div>
      )}
    </section>
  );
}

function ItemRow({
  item, number, signed, touched, lastTouched, onEdit, onInline, selection, byId,
}: {
  item: EstimateItemResponse;
  /** Every line by id, so a percentage row can name the line it is measured against. */
  byId: Map<string, EstimateItemResponse>;
  number: number;
  signed: boolean;
  touched?: ReadonlySet<string>;
  lastTouched?: ReadonlySet<string>;
  onEdit: (item: EstimateItemResponse) => void;
  onInline?: InlineCommit;
  selection?: Selection;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ITEM_ID + item.id,
    disabled: signed || !!selection,
  });
  const picked = selection ? selection.selected.has(item.id) : false;
  // Pickable in THIS mode. Deleting asks about every row; a markup asks only about WORK lines that
  // are not «%». Default true so the delete path keeps behaving exactly as it did.
  const selectable = selection ? (selection.canSelect?.(item) ?? true) : false;
  // Just-edited gets the brighter (success) highlight; touched-earlier-this-session keeps the
  // fainter brand one; neither applies while the selection state owns the row's look.
  const isLastTouched = !picked && (lastTouched?.has(item.id) ?? false);
  const isTouched = !picked && !isLastTouched && (touched?.has(item.id) ?? false);
  // Closed by SIGNED acts (acts iteration). The MEANING is always carried by the chip, never by
  // colour alone — that keeps it distinct from the transient (chip-less) last-touched highlight,
  // which also uses success, and keeps it accessible. A DRAFT act contributes nothing (the backend
  // only counts SIGNED into closedByActs), so this never shows work the client hasn't accepted.
  // Plus the master's own «Закрити позиції» marks (V236), said so on the chip («вручну»).
  const manual = item.closedManually ?? 0;
  const closed = (item.closedByActs ?? 0) + manual;
  const fullyClosed = closed > 0 && closed >= item.quantity;
  const unquantified = isUnquantified(item, signed);
  const partlyClosed = closed > 0 && !fullyClosed;

  // No frames, but the session's edits ARE painted (owner, 2026-11-14 — a dot was too little to find
  // them): the line just changed a soft green, the ones changed earlier this session faintly brand.
  const stateClass = picked ? 'bg-brand-soft/40'
    : isLastTouched ? 'bg-success-soft'
      : isTouched ? 'bg-brand-soft/30'
        : 'bg-surface';
  const marker = isLastTouched ? 'last' : isTouched ? 'touched' : null;
  // A cell is editable exactly where the server allows the edit: never on a signed estimate (an
  // addendum is always signed), and never while the row is a checkbox in selection mode.
  const inlineHere = onInline !== undefined && !signed && !selection;

  // `data-item-id` is the anchor the editor scrolls a just-added/edited line to. Rows are nested
  // inside category sections, so the page cannot hold a ref per line — it finds this by id instead.
  return (
    <div
      ref={setNodeRef}
      data-item-id={item.id}
      data-row-marker={marker ?? undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'flex items-stretch gap-1 first:rounded-t-xl last:rounded-b-xl has-[[data-inline-editing]]:bg-row-editing',
        stateClass,
        isDragging && 'relative z-10 opacity-90 shadow-card-md',
      )}
    >
      {selection ? (
        selectable ? (
          // A BUTTON, not a span. It was inert, and a checkbox that does nothing when you tap it is
          // worse than no checkbox: the card beside it was the only target, so the feature read as
          // "only whole categories can be picked". Both halves of the row toggle now.
          <button
            type="button"
            onClick={() => selection.onToggle(item.id)}
            aria-pressed={picked}
            aria-label={item.name}
            className="flex w-7 flex-shrink-0 items-center justify-center"
          >
            <Tick on={picked} />
          </button>
        ) : (
          // Outside this mode's question (a material, or a «%» line that rises with its base). An
          // empty gutter keeps it flush with the rows that DO offer a tick.
          <span aria-hidden className="w-7 flex-shrink-0" />
        )
      ) : (
        !signed && (
          <DragGrip listeners={listeners} attributes={attributes} label={t('estimate.dragItem')} stretch />
        )
      )}
      {inlineHere ? (
        <InlineItemBody
          item={item}
          number={number}
          percentText={item.unit === 'PERCENT' ? percentLabel(item, byId) : null}
          note={<LineNote item={item} />}
          onCommit={onInline}
          onMore={() => onEdit(item)}
        />
      ) : (
        <button
          type="button"
          // In selection mode the row IS the checkbox — the whole card, not a 20 px square, because
          // this is a thumb picking dozens of lines in a row.
          onClick={() => (selection ? selectable && selection.onToggle(item.id) : !signed && onEdit(item))}
          disabled={signed && !selection}
          aria-pressed={selection && selectable ? picked : undefined}
          title={signed && !selection ? t('estimate.signedNoEdit') : undefined}
          className={cn(
            'flex min-w-0 flex-1 gap-1.5 px-2 py-3 text-left transition disabled:cursor-default active:bg-surface-sunken disabled:active:bg-transparent',
          )}
        >
          {/* The number is a GUTTER for the whole card, not a word inside the name.
              Putting it in the name's text flow was the first attempt and it read as a mess: a name
              long enough to wrap — most of them, on a phone — sent its second line back to the left
              margin, underneath the number, so neither the text nor the column lined up with
              anything. As its own column it stays a column, and every line of the name shares one
              left edge.

              MIN-width, not a fixed one, and sized for two digits. Reserving three digits' worth on
              every row bought alignment for the rare 100+ estimate by taking a strip of a 375 px
              screen away from every ordinary one — the wrong trade, since the name is what the master
              reads and the number is only a reference mark. A three-digit row simply grows by a
              couple of pixels. Tabular figures keep the right edge straight, which is what lets him
              run a finger down the column and count. */}
          {/* self-center, not top-aligned: a name wraps to two or three lines on a phone, and a
              number pinned to the first line reads as if it belongs to that line rather than to the
              row. Centred on the row's height it belongs to the whole card. */}
          <span className="relative min-w-[1.35rem] flex-shrink-0 pt-[3px] text-right text-[13px] tabular-nums text-faint">
            {number}.
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0 flex-1 text-sm font-medium text-primary">{item.name}</span>
              {unquantified ? (
                <span className="whitespace-nowrap text-sm font-bold text-faint">—</span>
              ) : (
                <span className="whitespace-nowrap text-sm font-bold text-primary">
                  {formatMoney(item.lineTotal)}
                </span>
              )}
            </span>
            {/* No manual indent any more: the gutter above already holds the column open, so this
                line simply starts where the name starts. */}
            <span className="mt-1 flex items-center gap-2 text-xs text-muted">
              {unquantified ? (
                <span className="rounded-full border border-amber/60 bg-amber-soft px-2 py-0.5 text-[12px] font-semibold text-amber-strong">
                  {t('estimate.needsQuantity')}
                </span>
              ) : (
                // Never broken: a long «від «A», «B»» beside it split «25» from «%» (V221).
                <span className="shrink-0 whitespace-nowrap">
                  {formatNumber(item.quantity, 3)} {t('units.' + item.unit)}
                </span>
              )}
              <span className="h-[3px] w-[3px] shrink-0 rounded-full bg-faint" />
              {/* A percentage has no price per unit — «500 ₴/%» meant nothing. It says what it is a
                  percentage OF, in the same words the PDF and the client's portal use. */}
              <span className={cn('min-w-0', item.baseDetached && 'text-amber')}>
                {percentLabel(item, byId) ?? `${formatMoney(item.unitPrice)}/${t('units.' + item.unit)}`}
              </span>
              {fullyClosed && (
                <span className="ml-auto flex-shrink-0 whitespace-nowrap rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success">
                  {t('acts.closedFull')}{manual > 0 && ` · ${t('acts.closedManualSuffix')}`}
                </span>
              )}
              {partlyClosed && (
                <span className="ml-auto flex-shrink-0 whitespace-nowrap rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
                  {formatNumber(closed, 3)} / {formatNumber(item.quantity, 3)}
                  {manual > 0 && ` · ${t('acts.closedManualSuffix')}`}
                </span>
              )}
            </span>
          </span>
        </button>
      )}
      {/* The comment lives BESIDE the row, behind an (i) — the master's own, else the library's hint
          (V119/V206). Inline it ran the width of the board and pushed the estimate sideways
          («все пливе»); an estimate row already carries quantity, price and act progress. An inline row
          holds it on its name line instead, so its sum lines up with every other row's. */}
      {!inlineHere && <LineNote item={item} />}
    </div>
  );
}
