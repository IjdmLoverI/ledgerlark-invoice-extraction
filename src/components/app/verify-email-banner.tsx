"use client";

import { useActionState } from "react";
import { type ResendState, resendVerificationAction } from "@/app/app/actions";
import { SubmitButton } from "@/components/submit-button";

export function VerifyEmailBanner({ email }: { email: string }) {
  const [state, action] = useActionState<ResendState>(resendVerificationAction, undefined);
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-brand/20 bg-brand-soft px-4 py-2 text-center text-xs text-brand-strong sm:px-8">
      <p>
        <strong className="font-semibold">Confirm your email.</strong> We sent a link to {email}. Until you open it you
        can upload and review, but not create API keys, webhooks or invitations.
      </p>
      <form action={action}>
        <SubmitButton variant="ghost" size="sm" pendingLabel="Sending…" className="text-xs text-brand-strong underline">
          Send a new link
        </SubmitButton>
      </form>
      {state ? (
        <p role="status" className={state.error ? "text-bad" : undefined}>
          {state.error ?? state.ok}
        </p>
      ) : null}
    </div>
  );
}
