import { useForm } from "@tanstack/react-form";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useCreateProject, useCreateTask, useProjects } from "@/lib/queries";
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
        const v = await api.kanbanView(p.id).catch(() => undefined);
        if (v) {
          for (const b of ["Todo", "Doing", "Completed"]) await api.createBucket(p.id, v.id, b).catch(() => {});
          const bk = await api.buckets(p.id, v.id);
          const get = (n: string) => bk.find((x) => x.title === n)?.id;
          const td = get("Todo"), cd = get("Completed");
          if (td && cd) await api.updateView(p.id, v.id, { default_bucket_id: td, done_bucket_id: cd }).catch(() => {});
        }
        form.reset();
        onOpenChange(false);
        toast("Board added");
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
            <form.Field
              name="title"
              children={(field) => {
                const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
                return (
                  <Field data-invalid={invalid}>
                    <FieldLabel htmlFor={field.name}>Board name</FieldLabel>
                    <Input id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={invalid} autoFocus placeholder="Board name" />
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                );
              }}
            />
          </FieldGroup>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <form.Subscribe selector={(s) => s.isSubmitting} children={(submitting) => <Button disabled={submitting}>Add board</Button>} />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const cardSchema = z.object({
  title: z.string().min(1, "Card title is required.").max(255),
  desc: z.string().max(20000),
});

export function AddCardDialog({ open, onOpenChange, projectId, bucketId, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; projectId?: number; bucketId?: number; onDone: (pid: number) => void }) {
  const { toast } = useApp();
  const { data: projects = [] } = useProjects();
  const pid = projectId ?? projects[0]?.id;
  const create = useCreateTask(pid ?? 0);
  const form = useForm({
    defaultValues: { title: "", desc: "" },
    validators: { onSubmit: cardSchema },
    onSubmit: async ({ value }) => {
      if (!pid) return toast("Create a board first");
      try {
        const t = await create.mutateAsync({ title: value.title, description: value.desc || "" });
        if (bucketId) {
          const v = await api.kanbanView(pid).catch(() => undefined);
          if (v) await api.placeTask(pid, v.id, bucketId, t.id).catch(() => {});
        }
        form.reset();
        onOpenChange(false);
        toast("Card added");
        onDone(pid);
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed", "error");
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Add card</DialogTitle></DialogHeader>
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
                    <FieldLabel htmlFor={field.name}>Card title</FieldLabel>
                    <Input id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={invalid} autoFocus placeholder="Card title" />
                    {invalid && <FieldError errors={field.state.meta.errors} />}
                  </Field>
                );
              }}
            />
            <form.Field
              name="desc"
              children={(field) => (
                <Field>
                  <FieldLabel htmlFor={field.name}>Details</FieldLabel>
                  <Textarea id={field.name} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} placeholder="Details (Markdown — - [ ] steps become a checklist)" />
                </Field>
              )}
            />
          </FieldGroup>
          <div className="mt-3 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <form.Subscribe selector={(s) => s.isSubmitting} children={(submitting) => <Button disabled={submitting}>Add card</Button>} />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
