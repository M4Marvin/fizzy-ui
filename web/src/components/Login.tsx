import { useEffect, useState } from "react";
import { useForm } from "@tanstack/react-form";
import * as z from "zod";
import { SlatBadge } from "@/components/BrandLogo";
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

function loginErrorMessage(err: unknown, totpProvided: boolean): string {
  if (err instanceof ApiError) {
    const msg = err.message.toLowerCase();
    if (/totp|two[- ]factor|2fa|passcode|authenticator/.test(msg)) {
      return totpProvided
        ? "Wrong authenticator code. Check the code and try again."
        : "Two-factor authentication is required. Enter your authenticator code.";
    }
    if (err.code === 401 || err.code === 403) return "Wrong username or password.";
    if (err.code >= 500) return "The server had a problem. Try again in a moment.";
    return err.message || "Login failed.";
  }
  if (err instanceof TypeError) {
    return "Cannot reach the server. Check your connection and try again.";
  }
  return "Login failed. Try again.";
}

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
        setSubmitError(loginErrorMessage(err, Boolean(value.totp)));
      }
    },
  });

  return (
    <div className="mx-auto mt-[12dvh] max-w-md text-center">
      <div className="flex flex-col items-center gap-2">
        <SlatBadge />
        <h1 className="text-3xl font-semibold tracking-tight">Slat</h1>
        <p className="mb-4 text-sm text-ink-2">Sign in to your boards.</p>
      </div>
      <form
        className="grid gap-3 rounded-2xl border border-ctp-surface1 bg-ctp-mantle p-6 text-left"
        onSubmit={(e) => {
          e.preventDefault();
          form.handleSubmit();
        }}
      >
        <FieldGroup>
          <form.Field name="username">
            {(field) => {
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
          </form.Field>
          <form.Field name="password">
            {(field) => {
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
          </form.Field>
          <form.Field name="totp">
            {(field) => (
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
          </form.Field>
        </FieldGroup>
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(submitting) => (
            <>
              {submitError && (
                <div role="alert" className="min-h-5 text-sm text-ctp-red">
                  {submitError}
                </div>
              )}
              <Button disabled={submitting}>{submitting ? "…" : "Let's go"}</Button>
            </>
          )}
        </form.Subscribe>
      </form>
      <p className="mt-3 text-xs text-ctp-subtext0">Stay signed in on this device.</p>
    </div>
  );
}
