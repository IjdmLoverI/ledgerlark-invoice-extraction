"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { type AuthFormState, magicLinkAction, signInAction } from "../actions";

export function SignInForm({
  next,
  demoLogin,
}: {
  next: string;
  /** Prefills the published demo login and hides the email link, which a demo cannot send. */
  demoLogin?: { email: string; password: string };
}) {
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [passwordState, passwordAction] = useActionState<AuthFormState, FormData>(signInAction, undefined);
  const [magicState, magicAction] = useActionState<AuthFormState, FormData>(magicLinkAction, undefined);
  const state = mode === "password" ? passwordState : magicState;

  return (
    <div>
      {demoLogin ? null : (
        <div role="tablist" aria-label="Sign-in method" className="grid grid-cols-2 gap-1 rounded-lg bg-sunken p-1">
          {(
            [
              ["password", "Password"],
              ["magic", "Email link"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => setMode(value)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium",
                mode === value ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <form action={mode === "password" ? passwordAction : magicAction} className="mt-6 space-y-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <Field label="Work email" htmlFor="email">
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state?.email ?? demoLogin?.email}
          />
        </Field>
        {mode === "password" ? (
          <Field label="Password" htmlFor="password">
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              defaultValue={demoLogin?.password}
            />
          </Field>
        ) : (
          <p className="text-sm text-muted">We will email you a one-time sign-in link that works for 10 minutes.</p>
        )}
        {state?.error ? (
          <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-sm text-bad">
            {state.error}
          </p>
        ) : null}
        <SubmitButton
          className="w-full"
          variant={demoLogin ? "secondary" : "primary"}
          pendingLabel={mode === "password" ? "Signing in…" : "Sending link…"}
        >
          {mode === "password" ? "Sign in" : "Email me a link"}
        </SubmitButton>
      </form>
    </div>
  );
}
