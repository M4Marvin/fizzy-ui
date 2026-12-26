import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "@tanstack/react-form";
import * as z from "zod";
import {
  ArrowRight,
  Bookmark,
  Check,
  Eye,
  MoreHorizontal,
  Pencil,
  Tag,
  Ticket,
  Trash2,
  Undo2,
  UserPlus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { RichOrMarkdown } from "@/components/RichText";
import { api, type Task } from "@/lib/api";
import { dueChip, flipStep, initials, parseSteps, stripSteps, type Step } from "@/lib/format";
import { GOLD_GRADIENT, GOLD_INK, PALETTE } from "@/lib/palette";
import { getBucketColors, getPins, setPins, useApp } from "@/lib/store";
import {
  isDoneBucketTitle,
  qk,
  queryClient,
  useAddComment,
  useBucketTasks,
  useBuckets,
  useKanbanView,
  useLabels,
  useMe,
  usePlaceTask,
  useProjects,
  useSetLabels,
  useTask,
  useTaskComments,
  useUpdateTask,
} from "@/lib/queries";
import { cn } from "@/lib/utils";

const editSchema = z.object({
  title: z.string().min(1, "Title is required.").max(255),
  desc: z.string().max(50000),
  due: z.string(),
});

const commentSchema = z.object({
  comment: z.string().min(1, "Write something first.").max(10000),
});

const labelSchema = z.object({
  name: z.string().min(1, "Tag name is required.").max(100),
});

const PALETTE_FALLBACK = PALETTE;

const CHECKLIST_LINE = /^\s*[-*+]\s*\[( |x|X)\]/;

function checklistLines(description: string): string[] {
  return description.split(/\r?\n/).filter((line) => CHECKLIST_LINE.test(line));
}

/** Keep the user's edited prose but take the latest server checklist lines. */
function mergeDescription(edited: string, latest: string): string {
  const latestSteps = checklistLines(latest);
  const eol = latest.includes("\r\n") ? "\r\n" : "\n";
  const prose = stripSteps(edited);
  if (latestSteps.length === 0) return prose;
  return prose ? [prose, ...latestSteps].join(eol) : latestSteps.join(eol);
}

const DELETE_DELAY_MS = 5500;

export function CardDialog() {
  const { cardId, openCard, toast } = useApp();
  const taskQuery = useTask(cardId);
  const task = taskQuery.data;
  const { isPending: taskPending, isError: taskError, error: taskErrorObj } = taskQuery;
  const { data: projects = [] } = useProjects();
  const { data: allLabels = [] } = useLabels();
  const { data: me } = useMe();
  const { data: comments = [] } = useTaskComments(cardId);
  const project = projects.find((p) => p.id === task?.project_id);
  const kanban = useKanbanView(task?.project_id ?? 0);
  const vid = kanban.data?.id;
  const update = useUpdateTask(task?.project_id ?? 0);
  const place = usePlaceTask(task?.project_id ?? 0, vid ?? 0);
  const addComment = useAddComment(cardId ?? 0);
  const setLabels = useSetLabels(cardId ?? 0);

  const [editing, setEditing] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [watching, setWatching] = useState<boolean | null>(null);
  const [stepText, setStepText] = useState("");
  const [movePid, setMovePid] = useState<number | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const moveKanban = useKanbanView(movePid ?? 0);
  const { data: placement } = useBucketTasks(task?.project_id ?? 0, vid);
  const currentBid = useMemo(() => {
    if (!task) return null;
    // A done card belongs to the Done stage only, never an open column.
    if (task.done) {
      const doneBucket = placement?.find(
        (b) => isDoneBucketTitle(b.title) || b.id === kanban.data?.done_bucket_id
      );
      return doneBucket?.id ?? null;
    }
    if (!placement) return null;
    for (const b of placement) {
      if ((b.tasks || []).some((t) => t.id === task.id)) return b.id;
    }
    return null;
  }, [kanban.data?.done_bucket_id, placement, task]);
  const accent = useMemo(() => {
    if (task?.is_favorite) return "var(--color-ctp-yellow)";
    if (currentBid == null) return "var(--color-ctp-blue)";
    const overrides = getBucketColors();
    if (overrides[currentBid]) return overrides[currentBid];
    const idx = (placement ?? []).findIndex((b) => b.id === currentBid);
    return PALETTE_FALLBACK[idx] ?? "var(--color-ctp-blue)";
  }, [currentBid, placement, task?.is_favorite]);

  const cardIdRef = useRef<number | null>(cardId);
  cardIdRef.current = cardId;
  const deleteTimer = useRef<number | null>(null);
  const deletingTaskRef = useRef<Task | null>(null);
  const moveRef = useRef<HTMLDivElement>(null);
  const labelQueue = useRef<Promise<void>>(Promise.resolve());

  // Commit a pending deferred delete when the dialog closes or unmounts.
  function flushPendingDelete() {
    const timer = deleteTimer.current;
    if (timer === null) return;
    clearTimeout(timer);
    deleteTimer.current = null;
    const t = deletingTaskRef.current;
    deletingTaskRef.current = null;
    if (!t) return;
    void api
      .deleteTask(t.id)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: qk.projectTasks(t.project_id) });
        queryClient.invalidateQueries({ queryKey: ["bucketTasks", t.project_id] });
        queryClient.invalidateQueries({ queryKey: qk.task(t.id) });
      })
      .catch(() => {});
  }

  useEffect(() => {
    flushPendingDelete();
    setEditing(false);
    setLabelsOpen(false);
    setWatching(null);
    setStepText("");
    setMovePid(null);
    setMoreOpen(false);
    setDeleting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId]);

  useEffect(() => {
    return () => flushPendingDelete();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize watch state from the task payload when available.
  const taskId = task?.id;
  useEffect(() => {
    if (!task) return;
    const raw = task as Task & { subscribed?: boolean; watching?: boolean; is_subscribed?: boolean };
    const sub = raw.subscribed ?? raw.watching ?? raw.is_subscribed;
    setWatching(typeof sub === "boolean" ? sub : null);
    // Re-read only when the card identity changes, not on every optimistic patch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  // Card-level shortcuts advertised by the action bar titles.
  useEffect(() => {
    if (!cardId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (deleting) return;
      const el = document.activeElement as HTMLElement | null;
      if (el) {
        if (el.isContentEditable) return;
        if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return;
        // Checkboxes keep card shortcuts alive; only text-like inputs block them.
        if (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "checkbox") return;
        if (el.closest("a, [data-md-scroll]")) return;
      }
      const k = e.key.toLowerCase();
      if (e.shiftKey) {
        if (k === "g") {
          e.preventDefault();
          void toggleGolden();
        } else if (k === "p") {
          e.preventDefault();
          togglePin();
        }
        return;
      }
      if (k === "e") {
        e.preventDefault();
        setEditing((v) => !v);
      } else if (k === "d") {
        e.preventDefault();
        void toggleDone();
      } else if (k === "t") {
        e.preventDefault();
        setLabelsOpen((v) => !v);
      } else if (k === "m") {
        e.preventDefault();
        void toggleAssign();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId, task, me, deleting]);

  const editForm = useForm({
    defaultValues: { title: task?.title ?? "", desc: task?.description ?? "", due: (task?.due_date || "").slice(0, 10) },
    validators: { onSubmit: editSchema },
    onSubmit: async ({ value }) => {
      if (!task) return;
      const latest = queryClient.getQueryData<Task>(qk.task(task.id))?.description ?? task.description ?? "";
      const description = mergeDescription(value.desc, latest);
      try {
        await update.mutateAsync({
          tid: task.id,
          patch: {
            title: value.title,
            description,
            due_date: value.due ? new Date(value.due + "T12:00:00Z").toISOString() : null,
          },
        });
        setEditing(false);
        toast("Saved");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Could not save", "error");
      }
    },
  });

  useEffect(() => {
    if (task) editForm.reset({ title: task.title, desc: task.description || "", due: (task.due_date || "").slice(0, 10) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id]);

  const commentForm = useForm({
    defaultValues: { comment: "" },
    validators: { onSubmit: commentSchema },
    onSubmit: async ({ value }) => {
      try {
        await addComment.mutateAsync(value.comment.trim());
        commentForm.reset();
        toast("Comment posted");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Could not post comment", "error");
      }
    },
  });

  const labelForm = useForm({
    defaultValues: { name: "" },
    validators: { onSubmit: labelSchema },
    onSubmit: async ({ value }) => {
      if (!task) return;
      try {
        const l = await api.createLabel(value.name.trim());
        const latestLabels = queryClient.getQueryData<Task>(qk.task(task.id))?.labels ?? task.labels ?? [];
        await setLabels.mutateAsync([...latestLabels.map((x) => x.id), l.id]);
        queryClient.invalidateQueries({ queryKey: ["labels"] });
        labelForm.reset();
        toast("Tag added");
      } catch (err) {
        toast(err instanceof Error ? err.message : "Could not add tag", "error");
      }
    },
  });

  if (!cardId) return null;

  const body = stripSteps(task?.description || "");
  const steps = parseSteps(task?.description || "");
  const pinned = task ? getPins().some((p) => p.id === task.id) : false;
  const assignedToMe = !!me && (task?.assignees || []).some((a) => a.id === me.id);

  function togglePin() {
    if (!task) return;
    const list = getPins();
    const has = list.some((p) => p.id === task.id);
    setPins(
      has
        ? list.filter((p) => p.id !== task.id)
        : [{ id: task.id, title: task.title, project: project?.title || "", pid: task.project_id }, ...list]
    );
    toast(has ? "Unpinned" : "Pinned");
  }

  async function toggleGolden() {
    if (!task) return;
    const next = !task.is_favorite;
    try {
      await update.mutateAsync({ tid: task.id, patch: { is_favorite: next } });
      toast(next ? "Golden ticket" : "Golden ticket removed");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  }

  async function toggleDone() {
    if (!task) return;
    const next = !task.done;
    try {
      await update.mutateAsync({ tid: task.id, patch: { done: next } });
      openCard(null);
      toast(next ? "Done" : "Reopened");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  }

  async function toggleAssign() {
    if (!task || !me) return;
    const assigned = (task.assignees || []).some((a) => a.id === me.id);
    const prev = queryClient.getQueryData<Task>(qk.task(task.id));
    const nextAssignees = assigned
      ? (task.assignees || []).filter((a) => a.id !== me.id)
      : [...(task.assignees || []), { id: me.id, username: me.username, name: me.name }];
    queryClient.setQueryData<Task>(qk.task(task.id), (old) => (old ? { ...old, assignees: nextAssignees } : old));
    try {
      await api.toggleAssignee(task.id, me.id, assigned);
      queryClient.invalidateQueries({ queryKey: qk.task(task.id) });
      toast(assigned ? "Unassigned" : "Assigned to you");
    } catch (err) {
      if (prev) queryClient.setQueryData(qk.task(task.id), prev);
      toast(err instanceof Error ? err.message : "Could not change assignee", "error");
    }
  }

  async function toggleWatch() {
    if (!task) return;
    const next = !(watching === true);
    const prev = watching;
    setWatching(next);
    try {
      await api.subscribe(task.id, next);
      toast(next ? "Watching" : "Unwatched");
    } catch (err) {
      setWatching(prev);
      toast(err instanceof Error ? err.message : "Could not change watch", "error");
    }
  }

  function syncEditDesc(nextDescription: string) {
    if (!editing) return;
    const current = editForm.getFieldValue("desc") || "";
    editForm.setFieldValue("desc", mergeDescription(current, nextDescription));
  }

  async function toggleStep(s: Step) {
    if (!task) return;
    const latest = queryClient.getQueryData<Task>(qk.task(task.id))?.description ?? task.description ?? "";
    const next = flipStep(latest, s.index);
    try {
      await update.mutateAsync({ tid: task.id, patch: { description: next } });
      syncEditDesc(next);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  }

  async function addStep() {
    if (!task) return;
    const text = stepText.trim();
    if (!text) return;
    const latest = queryClient.getQueryData<Task>(qk.task(task.id))?.description ?? task.description ?? "";
    const eol = latest.includes("\r\n") ? "\r\n" : "\n";
    const next = latest ? `${latest}${eol}- [ ] ${text}` : `- [ ] ${text}`;
    setStepText("");
    try {
      await update.mutateAsync({ tid: task.id, patch: { description: next } });
      syncEditDesc(next);
    } catch (err) {
      setStepText(text);
      toast(err instanceof Error ? err.message : "Could not add step", "error");
    }
  }

  function toggleLabel(labelId: number) {
    if (!task) return;
    const tid = task.id;
    const prev = queryClient.getQueryData<Task>(qk.task(tid));
    const latest = prev ?? task;
    const current = latest.labels ?? [];
    const on = current.some((x) => x.id === labelId);
    const nextIds = new Set(current.map((x) => x.id));
    if (on) nextIds.delete(labelId);
    else nextIds.add(labelId);
    const nextLabels = allLabels.filter((l) => nextIds.has(l.id));
    queryClient.setQueryData<Task>(qk.task(tid), (old) => (old ? { ...old, labels: nextLabels } : old));
    const ids = [...nextIds];
    labelQueue.current = labelQueue.current.then(async () => {
      try {
        await setLabelsAction(ids);
      } catch (err) {
        if (prev) queryClient.setQueryData(qk.task(tid), prev);
        toast(err instanceof Error ? err.message : "Could not update tags", "error");
      }
    });
  }

  async function moveToColumn(bid: number, targetTitle: string) {
    if (!task || bid === currentBid) return;
    try {
      await place.mutateAsync({
        tid: task.id,
        bid,
        targetTitle,
        task,
        from: { pid: task.project_id, vid },
      });
      openCard(null);
      toast("Moved");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Move failed", "error");
    }
  }

  async function moveToBoard(targetPid: number, bid: number, targetTitle: string) {
    if (!task) return;
    const v = moveKanban.data ?? (await api.kanbanView(targetPid).catch(() => undefined));
    if (!v) {
      toast("This board has no columns yet", "error");
      return;
    }
    try {
      await place.mutateAsync({
        tid: task.id,
        bid,
        targetTitle,
        task,
        targetPid,
        targetVid: v.id,
        from: { pid: task.project_id, vid },
      });
      openCard(null);
      toast("Moved");
      location.hash = `#/board/${targetPid}`;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Move failed", "error");
    }
  }

  function startDelete() {
    if (!task || deleting) return;
    deletingTaskRef.current = task;
    setDeleting(true);
    const tid = task.id;
    const pid = task.project_id;
    deleteTimer.current = window.setTimeout(async () => {
      deleteTimer.current = null;
      deletingTaskRef.current = null;
      try {
        await api.deleteTask(tid);
        queryClient.invalidateQueries({ queryKey: qk.projectTasks(pid) });
        queryClient.invalidateQueries({ queryKey: ["bucketTasks", pid] });
        queryClient.invalidateQueries({ queryKey: qk.task(tid) });
        if (cardIdRef.current === tid) openCard(null);
        toast("Deleted");
      } catch (err) {
        setDeleting(false);
        toast(err instanceof Error ? err.message : "Delete failed", "error");
      }
    }, DELETE_DELAY_MS);
  }

  function undoDelete() {
    if (deleteTimer.current !== null) {
      clearTimeout(deleteTimer.current);
      deleteTimer.current = null;
    }
    deletingTaskRef.current = null;
    setDeleting(false);
    toast("Deletion cancelled");
  }

  function focusMoveSection() {
    const el = moveRef.current;
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLSelectElement>("select")?.focus();
  }

  function goldenButton(className = "") {
    if (!task) return null;
    return (
      <button
        type="button"
        title="Golden ticket (Shift+G)"
        aria-label="Golden ticket (Shift+G)"
        aria-pressed={task.is_favorite}
        disabled={deleting}
        onClick={() => void toggleGolden()}
        className={cn(
          "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
          task.is_favorite
            ? "border-transparent shadow-[0_2px_12px_rgba(250,179,135,0.45)]"
            : "border-line bg-surface-1 text-ink-2 hover-fine:border-line-strong hover-fine:text-ink-1",
          className
        )}
        style={task.is_favorite ? { background: GOLD_GRADIENT, color: GOLD_INK } : undefined}
      >
        <Ticket className="h-[18px] w-[18px]" />
        <span>Golden</span>
      </button>
    );
  }

  const dialogBody = taskError ? (
    <div role="alert" className="p-8 text-center">
      <p className="font-bold text-ink-1">Couldn't load this card</p>
      <p className="mt-1 text-sm text-ink-muted">
        {taskErrorObj instanceof Error ? taskErrorObj.message : "The card may have been deleted."}
      </p>
      <Button className="mt-4" onClick={() => openCard(null)}>
        Close
      </Button>
    </div>
  ) : taskPending ? (
    <p className="p-8 text-ink-muted">Loading…</p>
  ) : !task ? (
    <div className="p-8 text-center">
      <p className="font-bold text-ink-1">Card not found</p>
      <p className="mt-1 text-sm text-ink-muted">It may have been deleted or moved.</p>
      <Button className="mt-4" onClick={() => openCard(null)}>
        Close
      </Button>
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="h-1.5 w-full shrink-0"
        style={{
          background: task.is_favorite
            ? GOLD_GRADIENT
            : `linear-gradient(90deg, transparent, ${accent} 30%, ${accent} 70%, transparent)`,
        }}
      />
      {deleting && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-line-strong bg-surface-2 px-4 py-2 text-sm text-ink-1"
        >
          <span>Deleting “{task.title}”…</span>
          <button
            type="button"
            onClick={undoDelete}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-surface-1 px-3 text-sm font-bold text-ink-1 hover-fine:border-accent hover-fine:text-accent"
          >
            <Undo2 className="h-4 w-4" /> Undo
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <Badge style={{ background: accent, color: GOLD_INK }}>{project?.title}</Badge>
          {(task.labels || []).map((l) => (
            <span key={l.id} className="rounded-full bg-surface-2 px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide text-ink-2">
              #{l.title}
            </span>
          ))}
          {task.done && (
            <span className="rounded border-2 border-accent px-1.5 text-[0.7rem] font-black uppercase text-accent">Done</span>
          )}
        </div>
        <DialogHeader>
          <DialogTitle className="text-2xl font-extrabold leading-tight">{task.title}</DialogTitle>
        </DialogHeader>
        <CardMetaRow task={task} />
        {editing ? (
          <form
            className="mt-3"
            onSubmit={(e) => {
              e.preventDefault();
              editForm.handleSubmit();
            }}
          >
            <FieldGroup>
              <editForm.Field name="title">
                {(field) => {
                  const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
                  return (
                    <Field data-invalid={invalid}>
                      <FieldLabel htmlFor={field.name}>Title</FieldLabel>
                      <Input
                        id={field.name}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        aria-invalid={invalid}
                      />
                      {invalid && <FieldError errors={field.state.meta.errors} />}
                    </Field>
                  );
                }}
              </editForm.Field>
              <editForm.Field name="desc">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>Description (Markdown)</FieldLabel>
                    <Textarea
                      id={field.name}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      rows={6}
                    />
                  </Field>
                )}
              </editForm.Field>
              <editForm.Field name="due">
                {(field) => (
                  <Field>
                    <FieldLabel htmlFor={field.name}>Due date</FieldLabel>
                    <Input
                      id={field.name}
                      type="date"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </Field>
                )}
              </editForm.Field>
            </FieldGroup>
            <div className="mt-3 flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <editForm.Subscribe selector={(s) => s.isSubmitting}>
                {(submitting) => <Button disabled={submitting}>Save</Button>}
              </editForm.Subscribe>
            </div>
          </form>
        ) : body ? (
          <div className="mt-3 rounded-xl border border-line bg-surface-0 px-3 py-2 sm:px-4 sm:py-3">
            <RichOrMarkdown value={body} />
          </div>
        ) : steps.length === 0 ? (
          <p className="mt-3 text-[0.95rem] leading-relaxed italic text-ink-muted">
            No description yet — press E or use the pencil to add context, criteria, or notes.
          </p>
        ) : null}
        {steps.length > 0 && (
          <div className="mt-4">
            <div className="mb-1.5 flex items-baseline justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-muted">Checklist</span>
              <span className="text-xs font-bold text-ink-muted">
                {steps.filter((s) => s.done).length}/{steps.length}
              </span>
            </div>
            <div className="mb-2 h-1 overflow-hidden rounded-full bg-line">
              <div
                className="h-full w-full origin-left rounded-full bg-gradient-to-r from-ctp-teal to-ctp-green transition-transform duration-200 ease-out"
                style={{ transform: `scaleX(${steps.length ? steps.filter((s) => s.done).length / steps.length : 0})` }}
              />
            </div>
            <ol className="grid gap-1">
              {steps.map((s) => (
                <li key={s.index}>
                  <label
                    className={cn(
                      "grid cursor-pointer grid-cols-[auto_1fr] items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors duration-150 ease-out hover-fine:bg-surface-2",
                      s.done && "opacity-70"
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={s.done}
                      disabled={deleting}
                      onChange={() => void toggleStep(s)}
                      className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-accent"
                    />
                    <span className={s.done ? "text-ink-muted line-through" : "text-ink-1"}>{s.text}</span>
                  </label>
                </li>
              ))}
            </ol>
            <div className="mt-2 flex gap-2">
              <Input
                value={stepText}
                onChange={(e) => setStepText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void addStep();
                  }
                }}
                placeholder="Add a step…"
                aria-label="Add a step"
                className="bg-surface-0"
              />
              <Button type="button" variant="secondary" disabled={!stepText.trim() || deleting} onClick={() => void addStep()}>
                Add
              </Button>
            </div>
          </div>
        )}
        <div ref={moveRef} className="mt-4 grid gap-4">
          {(vid !== undefined || kanban.isSuccess) && (
            <div>
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">Move to column</div>
              <MoveList
                pid={task.project_id}
                vid={vid}
                loading={kanban.isPending}
                currentBid={currentBid}
                accent={accent}
                disabled={deleting}
                onMove={(bid, title) => void moveToColumn(bid, title)}
              />
            </div>
          )}
          <div>
            <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted">Move to another board</div>
            <select
              aria-label="Move to another board"
              className="min-h-11 w-full rounded-lg border border-line-strong bg-surface-0 px-2 text-base text-ink-1 focus-visible:border-accent"
              value={movePid ?? ""}
              onChange={(e) => setMovePid(e.target.value ? +e.target.value : null)}
            >
              <option value="">Select board…</option>
              {projects
                .filter((p) => p.id !== task.project_id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
            </select>
            {movePid !== null && (
              <MoveList
                pid={movePid}
                vid={moveKanban.data?.id}
                loading={moveKanban.isPending}
                currentBid={null}
                accent={accent}
                disabled={deleting}
                onMove={(bid, title) => {
                  if (movePid) void moveToBoard(movePid, bid, title);
                }}
              />
            )}
          </div>
        </div>
        <div className="mt-3 text-xs text-ink-muted">
          #{task.id} · updated {task.updated ? new Date(task.updated).toLocaleString() : ""} · {task.done ? "Done" : "Open"}
        </div>
        <div className="mt-4">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">
            Discussion{comments.length > 0 ? ` (${comments.length})` : ""}
          </div>
          <div className="grid gap-2.5">
            {comments.map((c) => (
              <div key={c.id} className="flex gap-2.5">
                <span
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[0.65rem] font-extrabold text-ink-1"
                  title={c.author?.username}
                >
                  {initials(c.author?.name || c.author?.username || "?")}
                </span>
                <div className="min-w-0 flex-1 rounded-xl rounded-tl-sm border border-line bg-surface-0 px-3 py-2">
                  <div className="mb-0.5 flex items-baseline gap-2 text-xs">
                    <span className="font-bold text-ink-1">{c.author?.name || c.author?.username || "?"}</span>
                    <span className="text-ink-muted">{c.created ? new Date(c.created).toLocaleString() : ""}</span>
                  </div>
                  <RichOrMarkdown value={c.comment} className="typeset-chat" />
                </div>
              </div>
            ))}
            {comments.length === 0 && <p className="text-sm text-ink-muted">No comments yet — start the conversation.</p>}
          </div>
        </div>
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            commentForm.handleSubmit();
          }}
        >
          <commentForm.Field name="comment">
            {(field) => (
              <Field>
                <div className="flex gap-2.5">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[0.65rem] font-extrabold text-accent-ink">
                    {initials(me?.name || me?.username || "?")}
                  </span>
                  <Textarea
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="Write a comment… (Markdown, Ctrl+Enter to post)"
                    aria-label="Write a comment"
                    rows={2}
                    className="bg-surface-0"
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        commentForm.handleSubmit();
                      }
                    }}
                  />
                </div>
                <commentForm.Subscribe selector={(s) => s.isSubmitting}>
                  {(submitting) => (
                    <div className="mt-2 flex justify-end">
                      <Button disabled={submitting || !field.state.value.trim() || deleting}>Comment</Button>
                    </div>
                  )}
                </commentForm.Subscribe>
              </Field>
            )}
          </commentForm.Field>
        </form>
        {labelsOpen && (
          <div className="mt-4 rounded-xl border border-line bg-surface-0 p-3">
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Tags</div>
            <div className="flex flex-wrap gap-1.5">
              {allLabels.map((l) => {
                const on = (task.labels || []).some((x) => x.id === l.id);
                return (
                  <Button
                    key={l.id}
                    type="button"
                    size="sm"
                    variant={on ? "default" : "secondary"}
                    className="min-h-9 rounded-full"
                    disabled={deleting}
                    onClick={() => toggleLabel(l.id)}
                  >
                    #{l.title}
                  </Button>
                );
              })}
              {allLabels.length === 0 && <span className="text-sm text-ink-muted">No tags exist yet.</span>}
            </div>
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                labelForm.handleSubmit();
              }}
            >
              <labelForm.Field name="name">
                {(field) => (
                  <Input
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder="New tag"
                    aria-label="New tag"
                    className="flex-1 bg-surface-1"
                  />
                )}
              </labelForm.Field>
              <Button variant="secondary" disabled={deleting}>
                Add
              </Button>
            </form>
          </div>
        )}
      </div>

      {/* Desktop labeled action rail. */}
      <div className="hidden shrink-0 flex-wrap items-center gap-2 border-t border-line bg-surface-2 px-4 py-3 sm:flex">
        <ActionButton
          label="Edit"
          shortcut="E"
          icon={<Pencil className="h-[18px] w-[18px]" />}
          active={editing}
          disabled={deleting}
          onClick={() => setEditing((v) => !v)}
        />
        <ActionButton
          label={task.done ? "Reopen" : "Done"}
          shortcut="D"
          icon={task.done ? <Undo2 className="h-[18px] w-[18px]" /> : <Check className="h-[18px] w-[18px]" />}
          active={task.done}
          activeClass="border-accent bg-accent text-accent-ink"
          disabled={deleting}
          onClick={() => void toggleDone()}
        />
        {goldenButton()}
        <ActionButton
          label={pinned ? "Unpin" : "Pin"}
          shortcut="Shift+P"
          icon={<Bookmark className={cn("h-[18px] w-[18px]", pinned && "fill-current")} />}
          active={pinned}
          disabled={deleting}
          onClick={togglePin}
        />
        <ActionButton
          label={watching === true ? "Unwatch" : "Watch"}
          icon={<Eye className="h-[18px] w-[18px]" />}
          active={watching === true}
          disabled={deleting}
          onClick={() => void toggleWatch()}
        />
        <ActionButton
          label="Assign"
          shortcut="M"
          icon={<UserPlus className="h-[18px] w-[18px]" />}
          active={assignedToMe}
          disabled={deleting}
          onClick={() => void toggleAssign()}
        />
        <ActionButton
          label="Tags"
          shortcut="T"
          icon={<Tag className="h-[18px] w-[18px]" />}
          active={labelsOpen}
          disabled={deleting}
          onClick={() => setLabelsOpen((v) => !v)}
        />
        <div className="ml-auto flex">
          <ActionButton
            label="Delete"
            icon={<Trash2 className="h-[18px] w-[18px]" />}
            danger
            disabled={deleting}
            onClick={startDelete}
          />
        </div>
      </div>

      {/* Mobile sticky action bar. */}
      <div className="relative shrink-0 border-t border-line bg-surface-1 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:hidden">
        {moreOpen && (
          <div className="absolute bottom-full left-2 right-2 mb-2 grid grid-cols-2 gap-1.5 rounded-xl border border-line-strong bg-surface-1 p-2 shadow-xl">
            <ActionButton
              className="w-full"
              label={pinned ? "Unpin" : "Pin"}
              icon={<Bookmark className={cn("h-[18px] w-[18px]", pinned && "fill-current")} />}
              active={pinned}
              disabled={deleting}
              onClick={() => {
                setMoreOpen(false);
                togglePin();
              }}
            />
            <ActionButton
              className="w-full"
              label={watching === true ? "Unwatch" : "Watch"}
              icon={<Eye className="h-[18px] w-[18px]" />}
              active={watching === true}
              disabled={deleting}
              onClick={() => {
                setMoreOpen(false);
                void toggleWatch();
              }}
            />
            <ActionButton
              className="w-full"
              label="Assign"
              icon={<UserPlus className="h-[18px] w-[18px]" />}
              active={assignedToMe}
              disabled={deleting}
              onClick={() => {
                setMoreOpen(false);
                void toggleAssign();
              }}
            />
            <ActionButton
              className="w-full"
              label="Tags"
              icon={<Tag className="h-[18px] w-[18px]" />}
              active={labelsOpen}
              disabled={deleting}
              onClick={() => {
                setMoreOpen(false);
                setLabelsOpen((v) => !v);
              }}
            />
            {goldenButton("w-full")}
            <ActionButton
              className="w-full"
              label="Delete"
              icon={<Trash2 className="h-[18px] w-[18px]" />}
              danger
              disabled={deleting}
              onClick={() => {
                setMoreOpen(false);
                startDelete();
              }}
            />
          </div>
        )}
        <div className="grid grid-cols-4 gap-1.5">
          <ActionButton
            className="w-full px-1 text-xs"
            label="Edit"
            icon={<Pencil className="h-[18px] w-[18px]" />}
            active={editing}
            disabled={deleting}
            onClick={() => setEditing((v) => !v)}
          />
          <ActionButton
            className="w-full px-1 text-xs"
            label={task.done ? "Undo" : "Done"}
            icon={task.done ? <Undo2 className="h-[18px] w-[18px]" /> : <Check className="h-[18px] w-[18px]" />}
            active={task.done}
            activeClass="border-accent bg-accent text-accent-ink"
            disabled={deleting}
            onClick={() => void toggleDone()}
          />
          <ActionButton
            className="w-full px-1 text-xs"
            label="Move"
            icon={<ArrowRight className="h-[18px] w-[18px]" />}
            disabled={deleting}
            onClick={focusMoveSection}
          />
          <ActionButton
            className="w-full px-1 text-xs"
            label="More"
            icon={<MoreHorizontal className="h-[18px] w-[18px]" />}
            active={moreOpen}
            disabled={deleting}
            onClick={() => setMoreOpen((v) => !v)}
          />
        </div>
      </div>
    </div>
  );

  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (v) return;
        if (deleting) undoDelete();
        else openCard(null);
      }}
    >
      <DialogContent className="flex max-w-3xl flex-col overflow-hidden border-line bg-surface-1 p-0 text-ink-1 max-sm:inset-0 max-sm:left-0 max-sm:top-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0">
        {dialogBody}
      </DialogContent>
    </Dialog>
  );

  async function setLabelsAction(ids: number[]) {
    await setLabels.mutateAsync(ids);
  }
}

function ActionButton({
  label,
  icon,
  onClick,
  active,
  activeClass = "border-accent text-accent",
  danger,
  disabled,
  shortcut,
  className,
}: {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  activeClass?: string;
  danger?: boolean;
  disabled?: boolean;
  shortcut?: string;
  className?: string;
}) {
  const title = shortcut ? `${label} (${shortcut})` : label;
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border bg-surface-1 px-3 text-sm font-semibold transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
        danger
          ? "border-line text-ink-2 hover-fine:border-danger hover-fine:text-danger"
          : active
            ? activeClass
            : "border-line text-ink-2 hover-fine:border-line-strong hover-fine:text-ink-1",
        className
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function CardMetaRow({ task }: { task: Task }) {
  const due = task.done ? null : dueChip(task.due_date);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-muted">
      {task.created_by && (
        <span className="inline-flex items-center gap-1.5" title={`Added by ${task.created_by.name || task.created_by.username}`}>
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-surface-2 text-[0.6rem] font-extrabold text-ink-1">
            {initials(task.created_by.name || task.created_by.username)}
          </span>
          {task.created_by.name || task.created_by.username}
        </span>
      )}
      {(task.assignees?.length ?? 0) > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex">
            {(task.assignees || []).map((a) => (
              <span
                key={a.id}
                title={`Assigned to ${a.name || a.username}`}
                className="-ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-surface-1 bg-accent text-[0.6rem] font-extrabold text-accent-ink first:ml-0"
              >
                {initials(a.name || a.username)}
              </span>
            ))}
          </span>
          assigned
        </span>
      )}
      {due && <span className={`rounded px-1.5 py-0.5 font-bold ${due.cls}`}>📅 {due.text}</span>}
      {(task.attachments?.length ?? 0) > 0 && <span title="Has attachments">📎 {task.attachments!.length}</span>}
    </div>
  );
}

function MoveList({
  pid,
  vid,
  loading,
  currentBid,
  accent,
  onMove,
  disabled,
}: {
  pid: number;
  vid: number | undefined;
  loading: boolean;
  currentBid: number | null;
  accent: string;
  onMove: (bid: number, title: string) => void;
  disabled?: boolean;
}) {
  const { data: buckets = [], isPending } = useBuckets(pid, vid);
  if (vid === undefined) {
    return <p className="mt-2 text-xs text-ink-muted">{loading || isPending ? "Loading columns…" : "This board has no columns yet."}</p>;
  }
  if (isPending) return <p className="mt-2 text-xs text-ink-muted">Loading columns…</p>;
  if (buckets.length === 0) return <p className="mt-2 text-xs text-ink-muted">This board has no columns yet.</p>;
  return (
    <ul className="grid gap-1">
      {buckets.map((b) => {
        const current = currentBid === b.id;
        return (
          <li key={b.id}>
            <button
              type="button"
              aria-current={current ? "true" : undefined}
              disabled={disabled}
              className={cn(
                "flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-[color,background-color,border-color,transform] duration-150 ease-out hover-fine:translate-x-0.5 disabled:pointer-events-none disabled:opacity-50",
                current ? "font-bold text-ink-1" : "border-line bg-surface-0 text-ink-1 hover-fine:border-accent"
              )}
              style={
                current
                  ? { borderColor: accent, background: `color-mix(in srgb, ${accent} 14%, transparent)` }
                  : undefined
              }
              onClick={() => !current && onMove(b.id, b.title)}
            >
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: accent }} />
              {b.title}
              {current && <span className="ml-auto text-xs font-normal text-ink-muted">current</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default CardDialog;
