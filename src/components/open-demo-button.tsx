"use client";

import { useActionState } from "react";
import { type AuthFormState, openDemoAction } from "@/app/(auth)/actions";
import { SubmitButton } from "./submit-button";
import type { ButtonStyle } from "./ui/button";

/** One click into a private copy of the sample workspace; only shown when DEMO_MODE is on. */
export function OpenDemoButton({
  children = "Open the live demo",
  wide = false,
  className,
  ...style
}: ButtonStyle & { children?: string; wide?: boolean; className?: string }) {
  const [state, action] = useActionState<AuthFormState>(openDemoAction, undefined);
  return (
    <form action={action} className={className}>
      <SubmitButton {...style} className={wide ? "w-full" : undefined} pendingLabel="Opening…">
        {children}
      </SubmitButton>
      {state?.error ? (
        <p role="alert" className="mt-2 max-w-xs text-sm text-bad">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
