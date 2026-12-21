"use client";

import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";
import { Button, type ButtonStyle } from "@/components/ui/button";

/** A destructive action that asks first, in place: the button turns into "question, Yes, No". */
export function ConfirmButton({
  action,
  question,
  confirmLabel,
  pendingLabel,
  children,
  variant = "ghost",
  "aria-label": ariaLabel,
}: {
  action: () => Promise<void>;
  question: string;
  confirmLabel: string;
  pendingLabel: string;
  children: ReactNode;
  variant?: ButtonStyle["variant"];
  "aria-label"?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [pending, startTransition] = useTransition();
  const keepRef = useRef<HTMLButtonElement>(null);

  // The safe answer gets the focus, so a second Enter does not delete anything.
  useEffect(() => {
    if (asking) keepRef.current?.focus();
  }, [asking]);

  if (!asking) {
    return (
      <Button size="sm" variant={variant} aria-label={ariaLabel} onClick={() => setAsking(true)}>
        {children}
      </Button>
    );
  }
  return (
    <span role="group" aria-label={question} className="inline-flex flex-wrap items-center gap-2">
      <span className="text-sm text-ink">{question}</span>
      <Button size="sm" variant="danger" disabled={pending} onClick={() => startTransition(action)}>
        {pending ? pendingLabel : confirmLabel}
      </Button>
      <Button ref={keepRef} size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
        Cancel
      </Button>
    </span>
  );
}
