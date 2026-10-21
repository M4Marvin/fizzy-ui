import { useEffect, useMemo, useState } from "react";
import { useForm } from "@tanstack/react-form";
import * as z from "zod";
import {
  Bookmark,
  Check,
  Eye,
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
import { api } from "@/lib/api";
import { dueChip, flipStep, initials, parseSteps, stripSteps } from "@/lib/format";
import { GOLD_GRADIENT, GOLD_INK, PALETTE } from "@/lib/palette";
import { getBucketColors, getPins, setPins, useApp } from "@/lib/store";
import {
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

export function CardDialog() {
  const { cardId, openCard, toast } = useApp();
  const { data: task } = useTask(cardId);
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
  const moveKanban = useKanbanView(movePid ?? 0);
  const { data: placement } = useBucketTasks(task?.project_id ?? 0, vid);
  const currentBid = useMemo(() => {
    if (!task || !placement) return null;
    for (const b of placement) {
      if ((b.tasks || []).some((t) => t.id === task.id)) return b.id;
    }
    return null;
  }, [placement, task]);
  const accent = useMemo(() => {
    if (task?.is_favorite) return "var(--color-ctp-yellow)";
    if (currentBid == null) return "var(--color-ctp-blue)";
    const overrides = getBucketColors();
    if (overrides[currentBid]) return overrides[currentBid];
    const idx = (placement ?? []).findIndex((b) => b.id === currentBid);
    return PALETTE_FALLBACK[idx] ?? "var(--color-ctp-blue)";
  }, [currentBid, placement, task?.is_favorite]);

  useEffect(() => {
    setEditing(false);
    setLabelsOpen(false);
    setWatching(null);
    setStepText("");
    setMovePid(null);
  }, [cardId]);

  // Card-level shortcuts advertised by the action-rail titles.
  useEffect(() => {
    if (!cardId) return;
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest("a, [data-md-scroll]"))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey) {
        if (k === "g") {
          e.preventDefault();
          toggleGolden();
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
        toggleDone();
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
  }, [cardId, task, me]);

  const editForm = useForm({
    defaultValues: { title: task?.title ?? "", desc: task?.description ?? "", due: (task?.due_date || "").slice(0, 10) },
    validators: { onSubmit: editSchema },
    onSubmit: async ({ value }) => {
      if (!task) return;
      await update.mutateAsync({
        tid: task.id,
        patch: {
          title: value.title,
          description: value.desc,
          due_date: value.due ? new Date(value.due + "T12:00:00Z").toISOString() : null,
        },
      });
      setEditing(false);
      toast("Saved");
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
      await addComment.mutateAsync(value.comment.trim());
      commentForm.reset();
    },
  });

  const labelForm = useForm({
    defaultValues: { name: "" },
    validators: { onSubmit: labelSchema },
    onSubmit: async ({ value }) => {
      if (!task) return;
      const l = await api.createLabel(value.name.trim());
      await setLabels.mutateAsync([...(task.labels || []).map((x) => x.id), l.id]);
      queryClient.invalidateQueries({ queryKey: ["labels"] });
      labelForm.reset();
    },
  });

  if (!cardId) return null;

  const body = stripSteps(task?.description || "");
  const steps = parseSteps(task?.description || "");
  const pinned = task ? getPins().some((p) => p.id === task.id) : false;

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

  function toggleGolden() {
    if (!task) return;
    update.mutate({ tid: task.id, patch: { is_favorite: !task.is_favorite } });
  }

  function toggleDone() {
    if (!task) return;
    update.mutate({ tid: task.id, patch: { done: !task.done } });
    openCard(null);
    toast(task.done ? "Reopened" : "Done");
  }

  async function toggleAssign() {
    if (!task || !me) return;
    const assigned = (task.assignees || []).some((a) => a.id === me.id);
    await api.toggleAssignee(task.id, me.id, assigned);
    queryClient.invalidateQueries({ queryKey: ["task", task.id] });
    toast(assigned ? "Unassigned" : "Assigned to you");
  }

  function goldenButton(extra = "") {
    if (!task) return null;
    return (
      <Button
        size="icon"
        variant="secondary"
        title="Golden ticket (Shift+G)"
        aria-label="Golden ticket (Shift+G)"
        onClick={toggleGolden}
        className={`h-11 w-11 shrink-0 rounded-2xl max-sm:h-10 max-sm:w-10 ${
          task.is_favorite
            ? "border-ctp-peach bg-gradient-to-br from-ctp-yellow via-ctp-peach to-ctp-pink text-ctp-crust shadow-[0_2px_12px_rgba(250,179,135,0.5)]"
            : ""
        } ${extra}`}
      >
        <Ticket className="h-5 w-5" />
      </Button>
    );
  }

  async function moveToBoard(pid: number, bid: number) {
    if (!task) return;
    try {
      await api.updateTask(task.id, { project_id: pid });
      const v = await api.kanbanView(pid).catch(() => undefined);
      if (v) {
        try {
          await api.placeTask(pid, v.id, bid, task.id);
        } catch {
          toast("Moved board, but couldn't place it in the column", "error");
        }
      }
      queryClient.invalidateQueries({ queryKey: qk.projectTasks(pid) });
      queryClient.invalidateQueries({ queryKey: qk.projectTasks(task.project_id) });
      if (v) {
        queryClient.invalidateQueries({ queryKey: qk.bucketTasks(pid, v.id) });
        queryClient.invalidateQueries({ queryKey: qk.buckets(pid, v.id) });
      }
      queryClient.invalidateQueries({ queryKey: qk.task(task.id) });
      openCard(null);
      toast("Moved");
      location.hash = `#/board/${pid}`;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Move failed", "error");
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && openCard(null)}>
      <DialogContent className="max-w-3xl overflow-hidden border-ctp-surface1 bg-ctp-mantle p-0 max-sm:inset-0 max-sm:left-0 max-sm:top-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0">
        {!task ? (
          <p className="p-8 text-ctp-subtext0">Loading…</p>
        ) : (
          <div className="max-sm:flex max-sm:h-full max-sm:flex-col">
            <div
              className="h-1.5 w-full shrink-0"
              style={{
                background: task.is_favorite
                  ? GOLD_GRADIENT
                  : `linear-gradient(90deg, transparent, ${accent} 30%, ${accent} 70%, transparent)`,
              }}
            />
            <div className="grid max-h-[86dvh] grid-cols-[auto_1fr_auto] gap-0 overflow-y-auto max-sm:flex max-sm:max-h-none max-sm:flex-1 max-sm:flex-col max-sm:overflow-hidden">
            <div className="flex flex-col items-center gap-2 px-3 py-5 max-sm:hidden">
              {goldenButton()}
              {task.done && (
                <span className="rotate-90 text-[0.65rem] font-black uppercase tracking-widest text-ctp-green">
                  Done
                </span>
              )}
            </div>
            <div className="min-w-0 py-5 pr-1 max-sm:order-1 max-sm:min-h-0 max-sm:flex-1 max-sm:overflow-y-auto max-sm:px-3 max-sm:pb-4 max-sm:pt-12">
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <Badge style={{ background: accent, color: GOLD_INK }}>{project?.title}</Badge>
                {(task.labels || []).map((l) => (
                  <span key={l.id} className="rounded-full bg-ctp-surface1 px-2 py-0.5 text-[0.7rem] font-bold uppercase tracking-wide text-ctp-subtext1">#{l.title}</span>
                ))}
                {task.done && (
                  <span className="rounded border-2 border-ctp-green px-1.5 text-[0.7rem] font-black uppercase text-ctp-green">
                    Done
                  </span>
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
                    <editForm.Field
                      name="title"
                      children={(field) => {
                        const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
                        return (
                          <Field data-invalid={invalid}>
                            <FieldLabel htmlFor={field.name}>Title</FieldLabel>
                            <Input id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={invalid} />
                            {invalid && <FieldError errors={field.state.meta.errors} />}
                          </Field>
                        );
                      }}
                    />
                    <editForm.Field
                      name="desc"
                      children={(field) => (
                        <Field>
                          <FieldLabel htmlFor={field.name}>Description (Markdown)</FieldLabel>
                          <Textarea id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} rows={6} />
                        </Field>
                      )}
                    />
                    <editForm.Field
                      name="due"
                      children={(field) => (
                        <Field>
                          <FieldLabel htmlFor={field.name}>Due date</FieldLabel>
                          <Input id={field.name} type="date" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                        </Field>
                      )}
                    />
                  </FieldGroup>
                  <div className="mt-3 flex justify-end gap-2">
                    <Button type="button" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
                    <editForm.Subscribe selector={(s) => s.isSubmitting} children={(submitting) => <Button disabled={submitting}>Save</Button>} />
                  </div>
                </form>
              ) : body ? (
                <div className="mt-3 rounded-xl border border-ctp-surface1 bg-ctp-base px-3 py-2 sm:px-4 sm:py-3">
                  <RichOrMarkdown value={body} />
                </div>
              ) : steps.length === 0 ? (
                <p className="mt-3 text-[0.95rem] leading-relaxed italic text-ctp-subtext0">
                  No description yet — press E or use the pencil to add context, criteria, or notes.
                </p>
              ) : null}
              {steps.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-ctp-subtext0">Checklist</span>
                    <span className="text-xs font-bold text-ctp-subtext0">
                      {steps.filter((s) => s.done).length}/{steps.length}
                    </span>
                  </div>
                  <div className="mb-2 h-1 overflow-hidden rounded-full bg-ctp-surface1">
                    <div
                      className="h-full w-full origin-left rounded-full bg-gradient-to-r from-ctp-teal to-ctp-green transition-transform duration-200 ease-out"
                      style={{ transform: `scaleX(${steps.length ? steps.filter((s) => s.done).length / steps.length : 0})` }}
                    />
                  </div>
                  <ol className="grid gap-1">
                    {steps.map((s) => (
                      <li key={s.index}>
                        <label className={`grid cursor-pointer grid-cols-[auto_1fr] items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors duration-150 ease-out hover:bg-ctp-surface0 ${s.done ? "opacity-70" : ""}`}>
                          <input
                            type="checkbox"
                            checked={s.done}
                            onChange={() =>
                              update.mutate(
                                { tid: task.id, patch: { description: flipStep(task.description, s.index) } },
                                { onError: (err) => toast(err instanceof Error ? err.message : "Update failed", "error") }
                              )
                            }
                            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-ctp-teal"
                          />
                          <span className={s.done ? "text-ctp-subtext0 line-through" : ""}>{s.text}</span>
                        </label>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-2 flex gap-2">
                    <Input value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder="Add a step…" aria-label="Add a step" className="bg-ctp-base" />
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (!stepText.trim()) return;
                        const cur = task.description || "";
                        const eol = cur.includes("\r\n") ? "\r\n" : "\n";
                        update.mutate({
                          tid: task.id,
                          patch: { description: cur ? `${cur}${eol}- [ ] ${stepText.trim()}` : `- [ ] ${stepText.trim()}` },
                        });
                        setStepText("");
                      }}
                    >
                      Add
                    </Button>
                  </div>
                </div>
              )}
              {vid !== undefined && (
                <div className="mt-4">
                  <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ctp-subtext0">Move to column</div>
                  <MoveList
                    pid={task.project_id}
                    vid={vid}
                    currentBid={currentBid}
                    accent={accent}
                    onMove={async (bid) => {
                      if (bid === currentBid) return;
                      try {
                        await place.mutateAsync({ tid: task.id, bid });
                        openCard(null);
                        toast("Moved");
                      } catch (err) {
                        toast(err instanceof Error ? err.message : "Move failed", "error");
                      }
                    }}
                  />
                </div>
              )}
              <div className="mt-4">
                <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ctp-subtext0">Move to another board</div>
                <select
                  aria-label="Move to another board"
                  className="h-9 w-full rounded-lg border border-ctp-surface1 bg-ctp-base px-2 text-sm outline-none focus:border-ctp-sapphire"
                  value={movePid ?? ""}
                  onChange={(e) => setMovePid(e.target.value ? +e.target.value : null)}
                >
                  <option value="">Select board…</option>
                  {projects.filter((p) => p.id !== task.project_id).map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
                {movePid !== null && <MoveList pid={movePid} vid={moveKanban.data?.id} currentBid={null} accent={accent} onMove={(bid) => movePid && moveToBoard(movePid, bid)} />}
              </div>
              <div className="mt-3 text-xs text-ctp-subtext0">
                #{task.id} · updated {task.updated ? new Date(task.updated).toLocaleString() : ""} · {task.done ? "Done" : "Open"}
              </div>
              <div className="mt-4">
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-ctp-subtext0">
                  Discussion{comments.length > 0 ? ` (${comments.length})` : ""}
                </div>
                <div className="grid gap-2.5">
                  {comments.map((c) => (
                    <div key={c.id} className="flex gap-2.5">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ctp-surface2 text-[0.65rem] font-extrabold text-ctp-text" title={c.author?.username}>
                        {initials(c.author?.name || c.author?.username || "?")}
                      </span>
                      <div className="min-w-0 flex-1 rounded-xl rounded-tl-sm border border-ctp-surface1 bg-ctp-base px-3 py-2">
                        <div className="mb-0.5 flex items-baseline gap-2 text-xs">
                          <span className="font-bold text-ctp-text">{c.author?.name || c.author?.username || "?"}</span>
                          <span className="text-ctp-overlay0">{c.created ? new Date(c.created).toLocaleString() : ""}</span>
                        </div>
                        <RichOrMarkdown value={c.comment} className="typeset-chat" />
                      </div>
                    </div>
                  ))}
                  {comments.length === 0 && (
                    <p className="text-sm text-ctp-overlay0">No comments yet — start the conversation.</p>
                  )}
                </div>
              </div>
              <form
                className="mt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  commentForm.handleSubmit();
                }}
              >
                <commentForm.Field
                  name="comment"
                  children={(field) => (
                    <Field>
                      <div className="flex gap-2.5">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ctp-sapphire text-[0.65rem] font-extrabold text-ctp-crust">
                          {initials(me?.name || me?.username || "?")}
                        </span>
                        <Textarea
                          value={field.state.value}
                          onBlur={field.handleBlur}
                          onChange={(e) => field.handleChange(e.target.value)}
                          placeholder="Write a comment… (Markdown, Ctrl+Enter to post)"
                          aria-label="Write a comment"
                          rows={2}
                          className="bg-ctp-base"
                          onKeyDown={(e) => {
                            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                              e.preventDefault();
                              commentForm.handleSubmit();
                            }
                          }}
                        />
                      </div>
                      <commentForm.Subscribe selector={(s) => s.isSubmitting} children={(submitting) => <div className="mt-2 flex justify-end"><Button disabled={submitting || !field.state.value.trim()}>Comment</Button></div>} />
                    </Field>
                  )}
                />
              </form>
              {labelsOpen && (
                <div className="mt-4 rounded-xl border border-ctp-surface1 bg-ctp-base p-3">
                  <div className="mb-2 text-xs font-bold uppercase tracking-wider text-ctp-subtext0">Tags</div>
                  <div className="flex flex-wrap gap-1.5">
                    {allLabels.map((l) => {
                      const on = (task.labels || []).some((x) => x.id === l.id);
                      return (
                        <Button
                          key={l.id}
                          size="sm"
                          variant={on ? "default" : "secondary"}
                          className="rounded-full"
                          onClick={async () => {
                            const ids = new Set((task.labels || []).map((x) => x.id));
                            if (on) ids.delete(l.id);
                            else ids.add(l.id);
                            await setLabelsAction([...ids]);
                          }}
                        >
                          #{l.title}
                        </Button>
                      );
                    })}
                    {allLabels.length === 0 && <span className="text-sm text-ctp-subtext0">No tags exist yet.</span>}
                  </div>
                  <form
                    className="mt-2 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      labelForm.handleSubmit();
                    }}
                  >
                    <labelForm.Field
                      name="name"
                      children={(field) => (
                        <Input value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} placeholder="New tag" aria-label="New tag" className="flex-1 bg-ctp-mantle" />
                      )}
                    />
                    <Button variant="secondary">Add</Button>
                  </form>
                </div>
              )}
            </div>
            <div className="flex flex-col gap-1.5 py-5 pl-1 pr-3 max-sm:order-2 max-sm:shrink-0 max-sm:flex-row max-sm:gap-1 max-sm:overflow-x-auto max-sm:border-t max-sm:border-ctp-surface1 max-sm:bg-ctp-mantle max-sm:px-3 max-sm:py-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              {goldenButton("hidden max-sm:inline-flex")}
              <RailButton title="Edit (E)" onClick={() => setEditing((v) => !v)} active={editing}>
                <Pencil className="h-[18px] w-[18px]" />
              </RailButton>
              <RailButton
                title={task.done ? "Reopen (D)" : "Done (D)"}
                active={task.done}
                activeClass="border-ctp-green text-ctp-green"
                onClick={toggleDone}
              >
                {task.done ? <Undo2 className="h-[18px] w-[18px]" /> : <Check className="h-[18px] w-[18px]" />}
              </RailButton>
              <RailButton title="Pin (Shift+P)" active={pinned} activeClass="border-ctp-peach text-ctp-peach" onClick={togglePin}>
                <Bookmark className={`h-[18px] w-[18px] ${pinned ? "fill-current" : ""}`} />
              </RailButton>
              <RailButton
                title={watching ? "Unwatch" : "Watch"}
                active={watching === true}
                onClick={async () => {
                  const next = !(watching === true);
                  try {
                    await api.subscribe(task.id, next);
                    setWatching(next);
                    toast(next ? "Watching" : "Unwatched");
                  } catch (err) {
                    toast(err instanceof Error ? err.message : "Could not change watch", "error");
                  }
                }}
              >
                <Eye className="h-[18px] w-[18px]" />
              </RailButton>
              <RailButton
                title="Assign to me (M)"
                active={(task.assignees || []).some((a) => a.id === me?.id)}
                activeClass="border-ctp-sapphire text-ctp-sapphire"
                onClick={() => void toggleAssign()}
              >
                <UserPlus className="h-[18px] w-[18px]" />
              </RailButton>
              <RailButton title="Tags (T)" active={labelsOpen} onClick={() => setLabelsOpen((v) => !v)}>
                <Tag className="h-[18px] w-[18px]" />
              </RailButton>
              <div className="mx-auto my-1 h-px w-6 bg-ctp-surface1 max-sm:hidden" />
              <RailButton
                title="Delete"
                danger
                onClick={async () => {
                  if (!confirm(`Delete "${task.title}"? This cannot be undone.`)) return;
                  try {
                    await api.deleteTask(task.id);
                    queryClient.invalidateQueries({ queryKey: qk.projectTasks(task.project_id) });
                    queryClient.invalidateQueries({ queryKey: ["bucketTasks", task.project_id] });
                    openCard(null);
                    toast("Deleted");
                  } catch (err) {
                    toast(err instanceof Error ? err.message : "Delete failed", "error");
                  }
                }}
              >
                <Trash2 className="h-[18px] w-[18px]" />
              </RailButton>
            </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );

  async function setLabelsAction(ids: number[]) {
    if (!task) return;
    const setLabelsMut = setLabels;
    await setLabelsMut.mutateAsync(ids);
  }
}

function RailButton({ title, onClick, active, activeClass, danger, children }: {
  title: string;
  onClick: () => void;
  active?: boolean;
  activeClass?: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border outline-none transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.96] hover-fine:scale-105 focus-visible:ring-2 focus-visible:ring-ring ${
        danger
          ? "border-ctp-surface1 text-ctp-subtext0 hover:border-ctp-red hover:text-ctp-red"
          : active
            ? (activeClass ?? "border-ctp-sapphire text-ctp-sapphire")
            : "border-ctp-surface1 text-ctp-subtext1 hover:border-ctp-overlay0 hover:text-ctp-text"
      } bg-ctp-base`}
    >
      {children}
    </button>
  );
}

function CardMetaRow({ task }: { task: import("@/lib/api").Task }) {
  const due = task.done ? null : dueChip(task.due_date);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ctp-subtext0">
      {task.created_by && (
        <span className="inline-flex items-center gap-1.5" title={`Added by ${task.created_by.name || task.created_by.username}`}>
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-ctp-surface2 text-[0.6rem] font-extrabold text-ctp-text">
            {initials(task.created_by.name || task.created_by.username)}
          </span>
          {task.created_by.name || task.created_by.username}
        </span>
      )}
      {(task.assignees?.length ?? 0) > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex">
            {(task.assignees || []).map((a) => (
              <span key={a.id} title={`Assigned to ${a.name || a.username}`} className="-ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-ctp-mantle bg-ctp-sapphire text-[0.6rem] font-extrabold text-ctp-crust first:ml-0">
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

function MoveList({ pid, vid, currentBid, accent, onMove }: { pid: number; vid: number | undefined; currentBid: number | null; accent: string; onMove: (bid: number) => void }) {
  const { data: buckets = [] } = useBuckets(pid, vid);
  if (vid === undefined) return <p className="mt-2 text-xs text-ctp-subtext0">Loading columns…</p>;
  return (
    <ul className="grid gap-1">
      {buckets.map((b) => {
        const current = currentBid === b.id;
        return (
          <li key={b.id}>
            <button
              className={`flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-[color,background-color,border-color,transform] duration-150 ease-out hover-fine:translate-x-0.5 ${
                current ? "font-bold" : "border-ctp-surface1 bg-ctp-base hover:border-ctp-sapphire"
              }`}
              style={current ? { borderColor: accent, background: `color-mix(in srgb, ${accent} 14%, transparent)` } : undefined}
              onClick={() => !current && onMove(b.id)}
            >
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: accent }} />
              {b.title}
              {current && <span className="ml-auto text-xs font-normal text-ctp-subtext0">current</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
