"use client";

import { useActionState } from "react";
import { SecretReveal } from "@/components/app/copy-button";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input } from "@/components/ui/field";
import { type CreateKeyState, createApiKeyAction } from "../actions";

export function CreateKeyForm() {
  const [state, action] = useActionState<CreateKeyState, FormData>(createApiKeyAction, undefined);
  return (
    <div className="space-y-4">
      {state?.secret ? (
        <SecretReveal
          title={`Key "${state.name}" created`}
          secret={state.secret}
          note="Copy it now. Only a hash is stored, so it cannot be shown again."
        />
      ) : null}
      <form action={action} className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Key name" htmlFor="key-name" hint="Where it will be used, e.g. “ERP sync”.">
          <Input id="key-name" name="name" required maxLength={60} placeholder="ERP sync" />
        </Field>
        <fieldset className="space-y-1.5 sm:pb-6">
          <legend className="text-sm font-medium text-ink">Scopes</legend>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="scopes"
                value="documents:read"
                defaultChecked
                className="h-4 w-4 accent-brand"
              />
              <code className="font-mono text-xs">documents:read</code>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="scopes"
                value="documents:write"
                defaultChecked
                className="h-4 w-4 accent-brand"
              />
              <code className="font-mono text-xs">documents:write</code>
            </label>
          </div>
        </fieldset>
        {state?.error ? (
          <p role="alert" className="text-sm text-bad sm:col-span-2">
            {state.error}
          </p>
        ) : null}
        <div className="sm:col-span-2">
          <SubmitButton pendingLabel="Creating…">Create API key</SubmitButton>
        </div>
      </form>
    </div>
  );
}
