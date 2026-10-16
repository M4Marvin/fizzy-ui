import { useEffect, useState } from "react";
import { useForm } from "@tanstack/react-form";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { queryClient } from "@/lib/queries";

const loginSchema = z.object({
  username: z.string().min(1, "Username is required."),
  password: z.string().min(1, "Password is required."),
  totp: z.string(),
});

export function Login({ onDone }: { onDone: () => void }) {
  const [submitError, setSubmitError] = useState("");

  // Reaching the gate means the session is over (signed out, or the refresh
  // cookie is gone). Drop everything cached for it so the next login never
  // shows a previous session's boards, tags or notifications. The `me` entry
  // is kept: it is the signed-out marker the app gate reads.
  useEffect(() => {
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
  }, []);

  const form = useForm({
    defaultValues: { username: "", password: "", totp: "" },
    validators: { onSubmit: loginSchema },
    onSubmit: async ({ value }) => {
      setSubmitError("");
      try {
        await api.login(value.username, value.password, value.totp || undefined);
        onDone();
      } catch (err) {
        setSubmitError(
          err instanceof ApiError && err.code === 401
            ? "Wrong username or password."
            : err instanceof Error ? err.message : "Login failed"
        );
      }
    },
  });

  return (
    <div className="mx-auto mt-[12dvh] max-w-md text-center">
      <div className="text-5xl text-ctp-yellow">※</div>
      <h1 className="mb-4 mt-2 text-3xl font-extrabold">Get into Fizzy</h1>
      <form
        className="grid gap-3 rounded-2xl border border-ctp-surface1 bg-ctp-mantle p-6 text-left"
        onSubmit={(e) => {
          e.preventDefault();
          form.handleSubmit();
        }}
      >
        <FieldGroup>
          <form.Field
            name="username"
            children={(field) => {
              const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
              return (
                <Field data-invalid={invalid}>
                  <FieldLabel htmlFor={field.name}>Username</FieldLabel>
                  <Input
                    id={field.name}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    aria-invalid={invalid}
                    autoComplete="username"
                  />
                  {invalid && <FieldError errors={field.state.meta.errors} />}
                </Field>
              );
            }}
          />
          <form.Field
            name="password"
            children={(field) => {
              const invalid = field.state.meta.isTouched && !field.state.meta.isValid;
              return (
                <Field data-invalid={invalid}>
                  <FieldLabel htmlFor={field.name}>Password</FieldLabel>
                  <Input
                    id={field.name}
                    type="password"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    aria-invalid={invalid}
                    autoComplete="current-password"
                  />
                  {invalid && <FieldError errors={field.state.meta.errors} />}
                </Field>
              );
            }}
          />
          <form.Field
            name="totp"
            children={(field) => (
              <Field>
                <FieldLabel htmlFor={field.name}>Authenticator code</FieldLabel>
                <Input
                  id={field.name}
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  inputMode="numeric"
                  placeholder="123456"
                />
                <FieldDescription>Only if you use 2FA.</FieldDescription>
              </Field>
            )}
          />
        </FieldGroup>
        <form.Subscribe
          selector={(s) => s.isSubmitting}
          children={(submitting) => (
            <>
              {submitError && <div className="min-h-5 text-sm text-ctp-red">{submitError}</div>}
              <Button disabled={submitting}>{submitting ? "…" : "Let's go"}</Button>
            </>
          )}
        />
      </form>
      <p className="mt-3 text-xs text-ctp-subtext0">Stay signed in on this device.</p>
    </div>
  );
}
