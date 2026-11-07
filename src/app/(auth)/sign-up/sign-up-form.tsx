"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input } from "@/components/ui/field";
import { type AuthFormState, signUpAction } from "../actions";

export function SignUpForm() {
  const [state, action] = useActionState<AuthFormState, FormData>(signUpAction, undefined);
  return (
    <form action={action} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" htmlFor="name">
          <Input id="name" name="name" autoComplete="name" required />
        </Field>
        <Field label="Company" htmlFor="company" hint="Names your workspace.">
          <Input id="company" name="company" autoComplete="organization" />
        </Field>
      </div>
      <Field label="Work email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state?.email} />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 10 characters.">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      {state?.error ? (
        <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-sm text-bad">
          {state.error}
        </p>
      ) : null}
      <SubmitButton className="w-full" pendingLabel="Creating your workspace…">
        Create account
      </SubmitButton>
    </form>
  );
}
