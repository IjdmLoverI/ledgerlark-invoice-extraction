"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { ConfirmButton } from "@/components/app/confirm-button";
import { SecretReveal } from "@/components/app/copy-button";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import {
  type CreateEndpointState,
  createEndpointAction,
  deleteEndpointAction,
  revealSecretAction,
  rotateSecretAction,
  sendTestEventAction,
  toggleEndpointAction,
} from "../actions";

const EVENTS = [
  ["document.processed", "Extraction finished and the document is ready to review"],
  ["document.approved", "A reviewer approved the data"],
  ["document.failed", "Processing failed after all retries"],
] as const;

/** Stays mounted at the plan's endpoint limit so a freshly shown secret is not lost on re-render. */
export function CreateEndpointForm({ hint, atLimit }: { hint: string; atLimit: boolean }) {
  const [state, action] = useActionState<CreateEndpointState, FormData>(createEndpointAction, undefined);
  return (
    <div className="space-y-4">
      {state?.secret ? (
        <SecretReveal
          title="Endpoint added. Its signing secret:"
          secret={state.secret}
          note="Verify the Ledgerlark-Signature header with this secret. You can reveal it again from the list below."
        />
      ) : null}
      {atLimit ? (
        <p className="text-sm text-muted">
          Your plan&apos;s endpoint limit is reached.{" "}
          <Link href="/app/billing" className="font-medium text-brand hover:underline">
            Upgrade
          </Link>{" "}
          for more.
        </p>
      ) : (
        <form action={action} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Endpoint URL" htmlFor="webhook-url" hint={hint}>
              <Input
                id="webhook-url"
                name="url"
                type="url"
                required
                defaultValue={state?.url}
                placeholder="https://example.com/webhooks/ledgerlark"
              />
            </Field>
            <Field label="Description" htmlFor="webhook-description" hint="Optional.">
              <Input id="webhook-description" name="description" maxLength={120} placeholder="ERP sync" />
            </Field>
          </div>
          <fieldset>
            <legend className="text-sm font-medium text-ink">Events</legend>
            <div className="mt-2 space-y-2">
              {EVENTS.map(([event, help]) => (
                <label key={event} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="events"
                    value={event}
                    defaultChecked={event !== "document.failed"}
                    className="mt-0.5 h-4 w-4 accent-brand"
                  />
                  <span>
                    <code className="font-mono text-xs text-ink">{event}</code>
                    <span className="block text-xs text-muted">{help}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {state?.error ? (
            <p role="alert" className="text-sm text-bad">
              {state.error}
            </p>
          ) : null}
          <SubmitButton pendingLabel="Adding…">Add endpoint</SubmitButton>
        </form>
      )}
    </div>
  );
}

export function EndpointActions({ id, enabled }: { id: string; enabled: boolean }) {
  const [secret, setSecret] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              if (secret) setSecret(null);
              else setSecret(await revealSecretAction(id));
            })
          }
        >
          {secret ? "Hide secret" : "Reveal secret"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || !enabled}
          onClick={() =>
            startTransition(async () => {
              await sendTestEventAction(id);
              setNote("Test event queued. It appears in the delivery log below.");
            })
          }
        >
          Send test event
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => startTransition(() => toggleEndpointAction(id, !enabled))}
        >
          {enabled ? "Disable" : "Enable"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setSecret(await rotateSecretAction(id));
              setNote("Secret rotated. Update your receiver before the next delivery.");
            })
          }
        >
          Rotate secret
        </Button>
        <ConfirmButton
          action={() => deleteEndpointAction(id)}
          question="Delete this endpoint and its delivery log?"
          confirmLabel="Yes, delete"
          pendingLabel="Deleting…"
          variant="danger"
        >
          Delete
        </ConfirmButton>
      </div>
      {secret ? <SecretReveal title="Signing secret" secret={secret} note="Keep it server-side." /> : null}
      {note ? (
        <p role="status" className="text-xs text-muted">
          {note}
        </p>
      ) : null}
    </div>
  );
}
