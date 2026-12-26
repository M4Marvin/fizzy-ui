import { useState } from "react";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import { qk, useCreateProject, useProjects } from "@/lib/queries";
import { useApp } from "@/lib/store";

const boardSchema = z.object({
  title: z.string().min(1, "Board name is required.").max(100),
});

export function AddBoardDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; onDone: (pid: number) => void }) {
  const { toast } = useApp();
  const create = useCreateProject();
  const form = useForm({
    defaultValues: { title: "" },
    validators: { onSubmit: boardSchema },
    onSubmit: async ({ value }) => {
      try {
        const p = await create.mutateAsync(value.title);
        let setupWarning = "";
        try {
          const v = await api.kanbanView(p.id);
          if (!v) {
            setupWarning = "its kanban view was not found";
          } else {
            const failed: string[] = [];
            for (const b of ["Todo", "Doing", "Completed"]) {
              try {
                await api.createBucket(p.id, v.id, b);
              } catch {
                failed.push(b);
              }
            }
            if (failed.length) setupWarning = `lists could not be added: ${failed.join(", ")}`;
            const bk = await api.buckets(p.id, v.id);
            const get = (n: string) => bk.find((x) => x.title === n)?.id;
            const td = get("Todo"), cd = get("Completed");
            if (td && cd) await api.updateView(p.id, v.id, { default_bucket_id: td, done_bucket_id: cd });
          }
        } catch (err) {
          setupWarning = err instanceof Error ? err.message : "list setup failed";
        }
        form.reset();
        onOpenChange(false);
        if (setupWarning) toast(`Board created, but ${setupWarning}.`, "error");
        else toast("Board added");
        onDone(p.id);
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed", "error");
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Add board</DialogTitle></DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            form.handleSubmit();
          }}
        >
          <FieldGroup>
            <form.Field name="title">
              {(field) => {
                const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
                return (
                  <Field data-invalid={invalid}>
                    <FieldLabel htmlFor={field.name}>Board name</FieldLabel>
                    <Input id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={invalid} autoFocus placeholder="Board name" />
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                );
              }}
            </form.Field>
          </FieldGroup>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(submitting) => <Button disabled={submitting}>Add board</Button>}
            </form.Subscribe>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const cardSchema = z.object({
  title: z.string().min(1, "Card title is required.").max(255),
  desc: z.string().max(20000, "Details must be 20,000 characters or fewer."),
});

export function AddCardDialog({ open, onOpenChange, projectId, bucketId, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; projectId?: number; bucketId?: number; onDone: (pid: number) => void }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const { data: projects = [] } = useProjects();
  const [selectedBoard, setSelectedBoard] = useState<number | undefined>(undefined);
  // Default to the caller's board, or the first board, until the user picks one.
  const boardId = selectedBoard ?? projectId ?? projects[0]?.id;
  const handleOpenChange = (next: boolean) => {
    if (!next) setSelectedBoard(undefined);
    onOpenChange(next);
  };

  const create = useMutation({
    mutationFn: async (vars: { pid: number; title: string; desc: string; bucketId?: number }) => {
      const t = await api.createTask(vars.pid, { title: vars.title, description: vars.desc || "" });
      if (vars.bucketId !== undefined) {
        try {
          const v = await api.kanbanView(vars.pid);
          if (!v) throw new Error("no kanban view");
          await api.placeTask(vars.pid, v.id, vars.bucketId, t.id);
        } catch (err) {
          throw new Error(`Card created, but it could not be moved to the chosen list: ${err instanceof Error ? err.message : "unknown error"}`);
        }
      }
      return t;
    },
  });

  const invalidate = (pid: number) => {
    qc.invalidateQueries({ queryKey: qk.projectTasks(pid) });
    qc.invalidateQueries({ queryKey: ["bucketTasks", pid] });
    qc.invalidateQueries({ queryKey: ["buckets", pid] });
    qc.invalidateQueries({ queryKey: ["workspaceTasks"] });
  };

  const form = useForm({
    defaultValues: { title: "", desc: "" },
    validators: { onSubmit: cardSchema },
    onSubmit: async ({ value }) => {
      const targetPid = boardId ?? projectId ?? projects[0]?.id;
      if (!targetPid) return toast("Create a board first", "error");
      // A bucket belongs to the board it was passed for; another board falls
      // back to its own default list.
      const placeBucketId = bucketId !== undefined && targetPid === projectId ? bucketId : undefined;
      try {
        await create.mutateAsync({ pid: targetPid, title: value.title, desc: value.desc, bucketId: placeBucketId });
        invalidate(targetPid);
        form.reset();
        handleOpenChange(false);
        toast("Card added");
        onDone(targetPid);
      } catch (err) {
        // The card may exist even when placement failed; refresh to show it.
        invalidate(targetPid);
        toast(err instanceof Error ? err.message : "Failed", "error");
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Add card</DialogTitle></DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            form.handleSubmit();
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="add-card-board">Board</FieldLabel>
              <select
                id="add-card-board"
                className="flex min-h-10 w-full rounded-md border border-input bg-ctp-mantle px-3 py-1 text-base text-ctp-text shadow-xs outline-none transition-[border-color,box-shadow] duration-150 ease-out focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                value={boardId ?? ""}
                onChange={(e) => setSelectedBoard(e.target.value ? Number(e.target.value) : undefined)}
                disabled={projects.length === 0}
              >
                {projects.length === 0 && <option value="">No boards yet</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </Field>
            <form.Field name="title">
              {(field) => {
                const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
                return (
                  <Field data-invalid={invalid}>
                    <FieldLabel htmlFor={field.name}>Card title</FieldLabel>
                    <Input id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={invalid} autoFocus placeholder="Card title" />
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                );
              }}
            </form.Field>
            <form.Field name="desc">
              {(field) => {
                const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
                return (
                  <Field data-invalid={invalid}>
                    <FieldLabel htmlFor={field.name}>Details</FieldLabel>
                    <Textarea id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={invalid} placeholder="Details (Markdown — - [ ] steps become a checklist)" />
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                );
              }}
            </form.Field>
          </FieldGroup>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => handleOpenChange(false)}>Cancel</Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(submitting) => <Button disabled={submitting}>Add card</Button>}
            </form.Subscribe>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
