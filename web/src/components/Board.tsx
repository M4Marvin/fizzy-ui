import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "@tanstack/react-form";
import * as z from "zod";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  pointerWithin,
  useDroppable,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Ellipsis, Expand, Plus, Settings2, Star, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, type Bucket, type Task } from "@/lib/api";
import { dueChip, initials, stepCount } from "@/lib/format";
import { colorName, DONE_COLOR, GOLD_GRADIENT, GOLD_INK, MAYBE_COLOR, NOTNOW_COLOR, PALETTE } from "@/lib/palette";
import { getBucketColors, setBucketColor, useApp } from "@/lib/store";
import {
  useBucketMutations,
  useBuckets,
  useBucketTasks,
  useKanbanView,
  useLabels,
  useMe,
  usePlaceTask,
  useProjectTasks,
  useProjects,
  useUpdateTask,
} from "@/lib/queries";
import { AddCardDialog } from "@/components/AddDialogs";

const STALLED_DAYS = 10;

function tint(hex: string, pct: number) {
  return `color-mix(in srgb, ${hex} ${pct}%, var(--tint-base))`;
}

export interface BoardSettings {
  postponeDays: number | null;
  lastTidy?: string;
}
const SETTINGS_KEY = "fizzy-ui-board-settings";
export function getBoardSettings(): Record<number, BoardSettings> {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
  } catch {
    return {};
  }
}
function saveBoardSettings(pid: number, s: BoardSettings) {
  const all = getBoardSettings();
  all[pid] = s;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(all));
}

function stalledDays(t: Task): number {
  const u = new Date(t.updated).getTime();
  if (!u) return 0;
  return Math.floor((Date.now() - u) / 86400000);
}

function CardView({ t, project, color, done, overlay }: { t: Task; project: string; color: string; done?: boolean; overlay?: boolean }) {
  const { openCard } = useApp();
  const steps = stepCount(t.description);
  const due = done ? null : dueChip(t.due_date);
  const stalled = !done && !t.is_favorite ? stalledDays(t) : 0;
  const creator = t.created_by;
  return (
    <article
      className={`relative rounded-[10px] border border-ctp-surface1 bg-ctp-mantle p-2 shadow-sm ${t.is_favorite ? "border-ctp-peach shadow-[0_0_0_1px_var(--color-ctp-peach),0_4px_14px_rgba(250,179,135,0.45)]" : ""} ${done ? "opacity-75" : ""} ${overlay ? "rotate-2 shadow-2xl transition-transform duration-150 ease-out" : ""}`}
      style={{
        borderLeft: `6px solid ${color}`,
        background: t.is_favorite ? GOLD_GRADIENT : undefined,
        color: t.is_favorite ? GOLD_INK : undefined,
      }}
    >
      {done && (
        <span className="pointer-events-none absolute right-2 top-1.5 rotate-6 rounded border-2 border-ctp-green px-1 text-[0.68rem] font-black uppercase text-ctp-green opacity-75">
          Done
        </span>
      )}
      <div className="mb-1 flex flex-wrap items-center gap-1.5">
        <Badge style={{ background: color, color: GOLD_INK }}>{project}</Badge>
        {(t.labels || []).map((l) => (
          <span key={l.id} className="text-[0.7rem] font-bold uppercase text-ctp-subtext0">{l.title}</span>
        ))}
        {due && <span className={`rounded px-1 py-px text-[0.7rem] font-bold ${due.cls}`}>📅 {due.text}</span>}
        {stalled >= STALLED_DAYS && (
          <span className="rounded-full border border-ctp-sky px-1.5 py-px text-[0.7rem] font-bold text-ctp-sky" title="No activity for a while">
            🫧 stalled {stalled}d
          </span>
        )}
      </div>
      <h3 className={`mb-0.5 text-[0.95rem] font-semibold ${done ? "line-through" : ""}`}>
        <button type="button" onClick={() => openCard(t.id)} className="rounded text-left outline-none hover:text-ctp-sapphire focus-visible:ring-2 focus-visible:ring-ring">
          {t.is_favorite && "🎫 "}{t.title}
        </button>
      </h3>
      <div className="flex flex-wrap items-center gap-2 text-xs text-ctp-subtext0">
        {creator && (
          <span className="inline-flex items-center gap-1" title={`Added by ${creator.name || creator.username}`}>
            <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-ctp-surface2 text-[0.62rem] font-extrabold text-ctp-text">
              {initials(creator.name || creator.username)}
            </span>
          </span>
        )}
        {(t.assignees?.length ?? 0) > 0 && (
          <span className="inline-flex">
            {(t.assignees || []).map((a) => (
              <span key={a.id} title={`Assigned to ${a.name || a.username}`} className="-ml-1.5 inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 border-ctp-mantle bg-ctp-sapphire text-[0.62rem] font-extrabold text-ctp-crust first:ml-0">
                {initials(a.name || a.username)}
              </span>
            ))}
          </span>
        )}
        {(t.attachments?.length ?? 0) > 0 && <span title="Has attachments">📎</span>}
        {steps.total > 0 && <span>☑ {steps.done}/{steps.total}</span>}
        <span>#{t.id}</span>
      </div>
    </article>
  );
}

function DraggableCard({ t, project, color, done }: { t: Task; project: string; color: string; done?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: t.id, data: { task: t } });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className={`touch-none transition-opacity duration-150 ease-out ${isDragging ? "opacity-40" : "opacity-100"}`} data-task-card={t.id}>
      <CardView t={t} project={project} color={color} done={done} />
    </div>
  );
}

export interface Filters {
  text: string;
  golden: boolean;
  mine: boolean;
  labelId: number | null;
}

function ColumnSection(props: {
  bucket: Bucket | null;
  title: string;
  list: Task[];
  color: string;
  project: string;
  pid: number;
  expanded: boolean;
  bare?: boolean;
  dropId: string | null;
  onToggle: () => void;
  onZoom: () => void;
  onMenu: () => void;
  onAddCard: () => void;
}) {
  const { bucket, title, list, color, project, expanded, bare, dropId, onToggle, onZoom, onMenu, onAddCard } = props;
  const { setNodeRef, isOver } = useDroppable({ id: dropId ?? `nodrop:${title}`, disabled: !dropId });
  return (
    <section
      ref={dropId ? setNodeRef : undefined}
      className={`flex shrink-0 flex-col rounded-xl border transition-[width] duration-200 ease-in-out ${expanded ? "w-[300px]" : "w-11"} ${isOver ? "ring-2 ring-ctp-sapphire" : ""}`}
      style={{ background: tint(color, 13), borderColor: isOver ? undefined : tint(color, 35) }}
    >
      <div className={`grid items-center gap-1 p-2 ${expanded ? "grid-cols-[auto_1fr_auto]" : "grid-cols-1 justify-items-center"}`}>
        {!bare && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button aria-label="Column options" className="rounded-md px-1 text-ctp-subtext0 outline-none transition-colors duration-150 ease-out hover:bg-ctp-surface1 hover:text-ctp-text focus-visible:ring-2 focus-visible:ring-ring" title="Column options">
                <Ellipsis className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={onMenu}>Rename / recolor / delete…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <button
          className="m-0 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap rounded text-left text-[0.92rem] font-extrabold outline-none transition-[color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring"
          style={{ writingMode: expanded ? undefined : "vertical-rl" }}
          aria-expanded={expanded}
          aria-label={expanded ? `Collapse ${title}` : `Open ${title}`}
          title={expanded ? "Collapse" : "Open"}
          onClick={onToggle}
        >
          {title}
        </button>
        <span className={`flex items-center gap-1 ${expanded ? "" : "flex-col"}`}>
          <span className="min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-bold text-ctp-crust" style={{ background: color }}>
            {list.length > 99 ? "99+" : list.length}
          </span>
          {!bare && (
            <button aria-label="Zoom into grid" className="rounded-md px-1 text-ctp-subtext0 outline-none transition-colors duration-150 ease-out hover:bg-ctp-surface1 hover:text-ctp-text focus-visible:ring-2 focus-visible:ring-ring" title="Zoom into grid" onClick={onZoom}>
              <Expand className="h-4 w-4" />
            </button>
          )}
        </span>
      </div>
      {expanded && (
        <>
          <div className="flex min-h-10 flex-col gap-2 px-2 pb-2">
            {list.map((t) => (
              <DraggableCard key={t.id} t={t} project={project} color={color} done={bucket === null} />
            ))}
          </div>
          {!bare && (
            <button onClick={onAddCard} className="mx-2 mb-2 rounded-lg border border-dashed border-ctp-overlay0 p-1.5 text-ctp-subtext0 transition-colors duration-150 ease-out active:scale-[0.99] hover:border-ctp-overlay2 hover:text-ctp-text">
              + Add a card
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function Board({ pid, onTitle }: { pid: number; onTitle: (t: string) => void }) {
  const { toast, labelFilter, setLabelFilter } = useApp();
  const { data: projects = [] } = useProjects();
  const { data: me } = useMe();
  const { data: allLabels = [] } = useLabels();
  const project = projects.find((p) => p.id === pid);
  const kanban = useKanbanView(pid);
  const vid = kanban.data?.id;
  const bucketsQ = useBuckets(pid, vid);
  const placedQ = useBucketTasks(pid, vid);
  const allTasksQ = useProjectTasks(pid);
  const [openId, setOpenId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`fizzy-ui-open:${pid}`);
    } catch {
      return null;
    }
  });
  const [cardOpen, setCardOpen] = useState(false);
  const [cardBucket, setCardBucket] = useState<number | undefined>(undefined);
  const [colDialog, setColDialog] = useState<{ mode: "create" } | { mode: "edit"; bucket: Bucket } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [zoom, setZoom] = useState<{ bucket: Bucket; color: string } | null>(null);
  const [zoomClosing, setZoomClosing] = useState(false);
  const zoomTimer = useRef(0);
  const [filters, setFilters] = useState<Filters>({ text: "", golden: false, mine: false, labelId: labelFilter });
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const place = usePlaceTask(pid, vid ?? 0);
  const updateTask = useUpdateTask(pid);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } })
  );

  useEffect(() => onTitle(project?.title ?? ""), [project, onTitle]);

  // Surface the "no kanban view" error without calling setState during render.
  const kanbanMissing = kanban.isFetched && !kanban.data && !!project;
  useEffect(() => {
    if (kanban.isError || kanbanMissing) toast("No kanban view on this project", "error");
  }, [kanban.isError, kanbanMissing, toast]);

  // Zoom overlay exits with an animation; unmount after the keyframe ends.
  const closeZoom = useCallback(() => {
    setZoomClosing(true);
    window.clearTimeout(zoomTimer.current);
    zoomTimer.current = window.setTimeout(() => {
      setZoom(null);
      setZoomClosing(false);
    }, 140);
  }, []);
  useEffect(() => () => window.clearTimeout(zoomTimer.current), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === "Escape" && zoom) {
        closeZoom();
        return;
      }
      if ((e.key === "c" || e.key === "C") && !document.querySelector('[role="dialog"], [data-modal]')) {
        e.preventDefault();
        setCardBucket(undefined);
        setCardOpen(true);
      }
    };
    const onCard = () => {
      setCardBucket(undefined);
      setCardOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("fizzy:add-card", onCard);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("fizzy:add-card", onCard);
    };
  }, [zoom, closeZoom]);

  // Tag chosen from the J-menu applies to whichever board is open.
  useEffect(() => {
    setFilters((f) => ({ ...f, labelId: labelFilter }));
  }, [labelFilter]);

  const zones = useMemo(() => {
    const buckets = bucketsQ.data ?? [];
    const notNow = buckets.find((b) => /not now/i.test(b.title));
    const maybe = buckets.find((b) => /maybe/i.test(b.title));
    const rest = buckets.filter(
      (b) => b !== notNow && b !== maybe && !/^(done|completed|archived|read)$/i.test(b.title)
    );
    return { notNow, maybe, rest };
  }, [bucketsQ.data]);

  const defaultOpen = useMemo(() => {
    const buckets = bucketsQ.data ?? [];
    const counts = new Map<number, number>();
    (placedQ.data ?? []).forEach((b) => counts.set(b.id, (b.tasks || []).filter((t) => !t.done).length));
    const rest = buckets.filter((b) => !/not now/i.test(b.title) && !/maybe/i.test(b.title) && !/^(done|completed|archived|read)$/i.test(b.title));
    const nonEmpty = rest.find((b) => (counts.get(b.id) ?? 0) > 0);
    const pick = nonEmpty ?? rest[0];
    return pick ? `bucket:${pick.id}` : null;
  }, [bucketsQ.data, placedQ.data]);
  const effectiveOpen = openId ?? defaultOpen;

  const boardLabels = useMemo(() => {
    const m = new Map<number, string>();
    (placedQ.data ?? []).forEach((b) => (b.tasks || []).forEach((t) => (t.labels || []).forEach((l) => m.set(l.id, l.title))));
    return [...m.entries()];
  }, [placedQ.data]);

  // Keep the active tag selectable even when no card on this board carries it.
  const labelOptions = useMemo(() => {
    const m = new Map<number, string>(boardLabels);
    if (filters.labelId && !m.has(filters.labelId)) {
      const l = allLabels.find((x) => x.id === filters.labelId);
      if (l) m.set(l.id, l.title);
    }
    return [...m.entries()];
  }, [boardLabels, filters.labelId, allLabels]);

  const boardData = useMemo(() => {
    const match = (t: Task) => {
      if (filters.golden && !t.is_favorite) return false;
      if (filters.mine && !(t.assignees || []).some((a) => a.id === me?.id)) return false;
      if (filters.labelId && !(t.labels || []).some((l) => l.id === filters.labelId)) return false;
      const q = filters.text.toLowerCase().trim();
      if (q && !(t.title + " " + (t.description || "")).toLowerCase().includes(q)) return false;
      return true;
    };
    const sortCards = (list: Task[]) =>
      [...list].sort((a, b) => {
        if (!!a.is_favorite !== !!b.is_favorite) return a.is_favorite ? -1 : 1;
        return +new Date(b.updated) - +new Date(a.updated);
      });
    const rawByBucket = new Map<number, Task[]>();
    (placedQ.data ?? []).forEach((b) => rawByBucket.set(b.id, b.tasks || []));
    const byBucket = new Map<number, Task[]>();
    rawByBucket.forEach((list, bid) => byBucket.set(bid, sortCards(list.filter((t) => !t.done && match(t)))));
    const placedIds = new Set<number>();
    rawByBucket.forEach((list) => list.forEach((t) => placedIds.add(t.id)));
    const orphans = (allTasksQ.data ?? []).filter((t) => !t.done && !placedIds.has(t.id) && match(t));
    const maybeTasks = sortCards([...(byBucket.get(zones.maybe?.id ?? -1) || []), ...orphans]);
    const seen = new Set<number>();
    const maybeUnique = maybeTasks.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
    const doneList = sortCards((placedQ.data ?? []).flatMap((b) => b.tasks || []).filter((t) => t.done));
    return { byBucket, orphans, maybeUnique, doneList };
  }, [placedQ.data, allTasksQ.data, filters, me, zones.maybe?.id]);
  const { byBucket, orphans, maybeUnique, doneList } = boardData;

  if (!project) return <p role="alert">Unknown board.</p>;
  const pname = project.title;
  if (kanban.isLoading || bucketsQ.isLoading || placedQ.isLoading) return <p role="status" className="text-ctp-subtext0">Loading…</p>;
  if (kanban.isError || !kanban.data) {
    return <p className="text-ctp-subtext0">No kanban view.</p>;
  }

  const overrides = getBucketColors();
  const colorFor = (b: Bucket, zone: string, idx: number) =>
    overrides[b.id] ?? (zone === "notnow" ? NOTNOW_COLOR : zone === "maybe" ? MAYBE_COLOR : PALETTE[idx % PALETTE.length]);

  const setOpen = (id: string | null) => {
    setOpenId(id);
    try {
      if (id) localStorage.setItem(`fizzy-ui-open:${pid}`, id);
      else localStorage.removeItem(`fizzy-ui-open:${pid}`);
    } catch {
      /* storage unavailable */
    }
  };
  const isOpen = (id: string) => id === effectiveOpen;

  function onDragStart(e: DragStartEvent) {
    setActiveTask((e.active.data.current?.task as Task) ?? null);
  }
  function onDragEnd(e: DragEndEvent) {
    const task = (e.active.data.current?.task as Task | undefined) ?? activeTask;
    setActiveTask(null);
    const tid = e.active.id;
    const over = e.over?.id;
    if (typeof tid !== "number" || typeof over !== "string") return;
    if (over === "done") {
      if (task?.done) return;
      updateTask.mutate(
        { tid, patch: { done: true } },
        { onSuccess: () => toast("Done"), onError: (err) => toast(err instanceof Error ? err.message : "Failed", "error") }
      );
      return;
    }
    if (!over.startsWith("bucket:")) return;
    const bid = +over.slice("bucket:".length);
    if (!bid || !vid) return;
    const ops: Promise<unknown>[] = [];
    if (task?.done) ops.push(updateTask.mutateAsync({ tid, patch: { done: false } }));
    ops.push(place.mutateAsync({ tid, bid }));
    Promise.all(ops).then(
      () => toast(task?.done ? "Reopened" : "Moved"),
      (err) => toast(err instanceof Error ? err.message : "Move failed", "error")
    );
  }
  function onDragCancel() {
    setActiveTask(null);
  }

  const filtering = filters.text || filters.golden || filters.mine || filters.labelId;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          value={filters.text}
          onChange={(e) => setFilters({ ...filters, text: e.target.value })}
          placeholder="Filter cards… (F)"
          className="w-56"
        />
        <Button size="sm" variant={filters.golden ? "default" : "secondary"} onClick={() => setFilters({ ...filters, golden: !filters.golden })}>
          <Star /> Golden
        </Button>
        <Button size="sm" variant={filters.mine ? "default" : "secondary"} onClick={() => setFilters({ ...filters, mine: !filters.mine })}>
          <User /> Mine
        </Button>
        {labelOptions.length > 0 && (
          <select
            aria-label="Filter by tag"
            className="h-8 rounded-md border border-ctp-surface1 bg-ctp-mantle px-2 text-sm"
            value={filters.labelId ?? ""}
            onChange={(e) => {
              const id = e.target.value ? +e.target.value : null;
              setFilters({ ...filters, labelId: id });
              setLabelFilter(id);
            }}
          >
            <option value="">All tags</option>
            {labelOptions.map(([id, title]) => (
              <option key={id} value={id}>{title}</option>
            ))}
          </select>
        )}
        {filtering ? (
          <Button size="sm" variant="ghost" onClick={() => { setFilters({ text: "", golden: false, mine: false, labelId: null }); setLabelFilter(null); }}>Clear</Button>
        ) : null}
        <span className="flex-1" />
        <Button size="sm" variant="secondary" title="Board settings" onClick={() => setSettingsOpen(true)}>
          <Settings2 /> Board
        </Button>
      </div>
      <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
        <div className="flex max-w-full items-start gap-3 overflow-x-auto pb-2 [justify-content:safe_center]">
          <div className="flex shrink-0 items-start gap-3">
            {zones.notNow && (
              <ColumnSection
                bucket={zones.notNow}
                title={zones.notNow.title}
                list={byBucket.get(zones.notNow.id) || []}
                color={colorFor(zones.notNow, "notnow", 0)}
                project={pname}
                pid={pid}
                expanded={isOpen(`bucket:${zones.notNow.id}`)}
                dropId={`bucket:${zones.notNow.id}`}
                onToggle={() => (isOpen(`bucket:${zones.notNow!.id}`) ? setOpen(null) : setOpen(`bucket:${zones.notNow!.id}`))}
                onZoom={() => setZoom({ bucket: zones.notNow!, color: colorFor(zones.notNow!, "notnow", 0) })}
                onMenu={() => setColDialog({ mode: "edit", bucket: zones.notNow! })}
                onAddCard={() => { setCardBucket(zones.notNow!.id); setCardOpen(true); }}
              />
            )}
          </div>
          <div className="shrink-0">
            {zones.maybe ? (
              <ColumnSection
                bucket={zones.maybe}
                title={zones.maybe.title}
                list={maybeUnique}
                color={colorFor(zones.maybe, "maybe", 0)}
                project={pname}
                pid={pid}
                expanded
                dropId={`bucket:${zones.maybe.id}`}
                onToggle={() => {}}
                onZoom={() => setZoom({ bucket: zones.maybe!, color: colorFor(zones.maybe!, "maybe", 0) })}
                onMenu={() => setColDialog({ mode: "edit", bucket: zones.maybe! })}
                onAddCard={() => { setCardBucket(zones.maybe!.id); setCardOpen(true); }}
              />
            ) : orphans.length > 0 ? (
              <ColumnSection
                bucket={null}
                title="Maybe?"
                list={orphans}
                color={MAYBE_COLOR}
                project={pname}
                pid={pid}
                expanded
                dropId={null}
                onToggle={() => {}}
                onZoom={() => {}}
                onMenu={() => {}}
                onAddCard={() => {}}
              />
            ) : null}
          </div>
          <div className="flex shrink-0 items-start gap-3">
            {zones.rest.map((b, i) => (
              <ColumnSection
                key={b.id}
                bucket={b}
                title={b.title}
                list={byBucket.get(b.id) || []}
                color={colorFor(b, "col", i)}
                project={pname}
                pid={pid}
                expanded={isOpen(`bucket:${b.id}`)}
                dropId={`bucket:${b.id}`}
                onToggle={() => (isOpen(`bucket:${b.id}`) ? setOpen(null) : setOpen(`bucket:${b.id}`))}
                onZoom={() => setZoom({ bucket: b, color: colorFor(b, "col", i) })}
                onMenu={() => setColDialog({ mode: "edit", bucket: b })}
                onAddCard={() => { setCardBucket(b.id); setCardOpen(true); }}
              />
            ))}
            <ColumnSection
              bucket={null}
              title="Done"
              list={doneList}
              color={DONE_COLOR}
              project={pname}
              pid={pid}
              expanded={isOpen("done")}
              bare
              dropId="done"
              onToggle={() => (isOpen("done") ? setOpen(null) : setOpen("done"))}
              onZoom={() => {}}
              onMenu={() => {}}
              onAddCard={() => {}}
            />
            <button onClick={() => setColDialog({ mode: "create" })} aria-label="Add column" title="Add column" className="self-start rounded-xl border border-dashed border-ctp-overlay0 px-3 py-2 text-xl text-ctp-subtext0 outline-none transition-[color,border-color,transform] duration-150 ease-out active:scale-[0.97] hover:border-ctp-overlay2 hover:text-ctp-text focus-visible:ring-2 focus-visible:ring-ring">
              <Plus className="h-5 w-5" />
            </button>
          </div>
        </div>
        <DragOverlay dropAnimation={{ duration: 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }}>
          {activeTask ? <CardView t={activeTask} project={pname} color={MAYBE_COLOR} overlay /> : null}
        </DragOverlay>
      </DndContext>
      {zoom && (
        <div data-modal role="dialog" aria-modal="true" aria-label={`${zoom.bucket.title} cards`} className={`fixed inset-0 z-40 overflow-auto bg-ctp-crust/80 p-6 ${zoomClosing ? "animate-fade-out" : "animate-fade-in"}`} onClick={closeZoom}>
          <div className={`mx-auto max-w-6xl ${zoomClosing ? "animate-pop-out" : "animate-pop-in"}`} onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-xl font-extrabold">{zoom.bucket.title}</h2>
              <span className="rounded-full px-2 py-0.5 text-xs font-bold text-ctp-crust" style={{ background: zoom.color }}>
                {(byBucket.get(zoom.bucket.id) || []).length}
              </span>
              <span className="flex-1" />
              <Button variant="secondary" onClick={closeZoom}><X /> Close (Esc)</Button>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
              {(byBucket.get(zoom.bucket.id) || []).map((t) => (
                <CardView key={t.id} t={t} project={pname} color={zoom.color} />
              ))}
            </div>
          </div>
        </div>
      )}
      <AddCardDialog open={cardOpen} onOpenChange={setCardOpen} projectId={pid} bucketId={cardBucket} onDone={() => {}} />
      <ColumnDialog pid={pid} viewId={vid ?? 0} state={colDialog} onClose={() => setColDialog(null)} />
      <BoardSettingsDialog pid={pid} viewId={vid ?? 0} open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

const columnSchema = z.object({
  title: z.string().min(1, "Column name is required.").max(100),
});

export function ColumnDialog({ pid, viewId, state, onClose }: {
  pid: number;
  viewId: number;
  state: { mode: "create" } | { mode: "edit"; bucket: Bucket } | null;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const muts = useBucketMutations(pid, viewId);
  const [color, setColor] = useState<string | null>(null);

  useEffect(() => {
    setColor(null);
  }, [state]);

  const form = useForm({
    defaultValues: { title: state?.mode === "edit" ? state.bucket.title : "" },
    validators: { onSubmit: columnSchema },
    onSubmit: async ({ value }) => {
      try {
        if (state?.mode === "create") {
          const bucket = await muts.create.mutateAsync(value.title.trim());
          if (color) setBucketColor(bucket.id, color);
        } else if (state?.mode === "edit") {
          await muts.update.mutateAsync({ bid: state.bucket.id, patch: { title: value.title.trim() } });
          if (color) setBucketColor(state.bucket.id, color);
        }
        form.reset();
        onClose();
        toast(state?.mode === "create" ? "Column added" : "Saved");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed", "error");
      }
    },
  });

  useEffect(() => {
    form.reset({ title: state?.mode === "edit" ? state.bucket.title : "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  if (!state) return null;
  const current = state.mode === "edit"
    ? (color ?? getBucketColors()[state.bucket.id] ?? PALETTE[0])
    : (color ?? PALETTE[0]);

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{state.mode === "create" ? "Add column" : "Edit column"}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            form.handleSubmit();
          }}
        >
          <FieldGroup>
            <form.Field
              name="title"
              children={(field) => {
                const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
                return (
                  <Field data-invalid={invalid}>
                    <FieldLabel htmlFor={field.name}>Column name</FieldLabel>
                    <Input id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={invalid} autoFocus />
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                );
              }}
            />
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-bold">Color</span>
              <div role="radiogroup" aria-label="Column color" className="flex flex-wrap gap-1.5">
                {PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    title={colorName(c)}
                    aria-label={`Color ${colorName(c)}`}
                    aria-pressed={current === c}
                    className={`h-7 w-7 rounded-full border-2 outline-none focus-visible:ring-2 focus-visible:ring-ring ${current === c ? "border-ctp-text" : "border-transparent"}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
          </FieldGroup>
          <div className="mt-3 flex justify-end gap-2">
            {state.mode === "edit" && (
              <Button
                type="button"
                variant="destructive"
                onClick={async () => {
                  if (!confirm(`Delete column "${state.bucket.title}"? Its cards leave this column.`)) return;
                  try {
                    await muts.remove.mutateAsync(state.bucket.id);
                    onClose();
                    toast("Column deleted");
                  } catch (err) {
                    toast(err instanceof Error ? err.message : "Delete failed", "error");
                  }
                }}
              >
                Delete
              </Button>
            )}
            <span className="flex-1" />
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <form.Subscribe selector={(s) => s.isSubmitting} children={(submitting) => <Button disabled={submitting}>{state.mode === "create" ? "Add column" : "Save"}</Button>} />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const POSTPONE_OPTIONS = [3, 7, 30, 90, 365];

export function BoardSettingsDialog({ pid, viewId, open, onClose }: { pid: number; viewId: number; open: boolean; onClose: () => void }) {
  const { toast } = useApp();
  const allTasksQ = useProjectTasks(pid);
  const [days, setDays] = useState<number | null>(() => getBoardSettings()[pid]?.postponeDays ?? 30);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setDays(getBoardSettings()[pid]?.postponeDays ?? 30);
  }, [open, pid]);

  if (!open) return null;
  const stale = (allTasksQ.data ?? []).filter((t) => {
    if (t.done || days === null) return false;
    const u = new Date(t.updated).getTime();
    return u && Date.now() - u > days * 86400000;
  });

  async function tidy() {
    if (days === null || stale.length === 0) return;
    if (!confirm(`Move ${stale.length} stale card(s) to Not Now?`)) return;
    setBusy(true);
    try {
      const buckets = await api.buckets(pid, viewId);
      const notNow = buckets.find((b) => /not now/i.test(b.title)) ?? (await api.createBucket(pid, viewId, "Not Now"));
      const results = await Promise.allSettled(stale.map((t) => api.placeTask(pid, viewId, notNow.id, t.id)));
      const failed = results.filter((r) => r.status === "rejected").length;
      saveBoardSettings(pid, { postponeDays: days, lastTidy: new Date().toISOString() });
      if (failed > 0) {
        toast(`${failed} of ${stale.length} cards failed to move`, "error");
      } else {
        toast(`Moved ${stale.length} card(s) to Not Now`);
        onClose();
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Tidy failed", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Board settings</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-ctp-subtext0">
          Cards nobody has touched for a while can be tidied into Not Now on demand.
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant={days === null ? "default" : "secondary"} onClick={() => { setDays(null); saveBoardSettings(pid, { postponeDays: null }); }}>
            Off
          </Button>
          {POSTPONE_OPTIONS.map((d) => (
            <Button key={d} size="sm" variant={days === d ? "default" : "secondary"} onClick={() => { setDays(d); saveBoardSettings(pid, { postponeDays: d }); }}>
              {d}d
            </Button>
          ))}
        </div>
        <div className="text-sm text-ctp-subtext0">
          {days === null ? "Tidy is off." : `${stale.length} card(s) untouched for ${days}+ days.`}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button disabled={busy || days === null || stale.length === 0} onClick={tidy}>
            {busy ? "Tidying…" : `Tidy now (${stale.length})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
