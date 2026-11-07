"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => undefined);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-surface px-2 py-1 text-xs font-medium text-ink hover:bg-sunken"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-ok" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {copied ? "Copied" : label}
    </button>
  );
}

export function SecretReveal({ title, secret, note }: { title: string; secret: string; note: string }) {
  return (
    <div role="status" className="rounded-lg border border-lark/50 bg-lark-soft p-4">
      <p className="text-sm font-semibold text-ink">{title}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code
          data-testid="revealed-secret"
          className="min-w-0 flex-1 break-all rounded-md bg-surface px-3 py-2 font-mono text-sm text-ink"
        >
          {secret}
        </code>
        <CopyButton value={secret} />
      </div>
      <p className="mt-2 text-xs text-warn">{note}</p>
    </div>
  );
}
