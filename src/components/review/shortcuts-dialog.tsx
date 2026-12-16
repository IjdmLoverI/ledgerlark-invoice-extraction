"use client";

import { useEffect, useRef } from "react";
import { Kbd } from "@/components/ui/kbd";

export const SHORTCUTS: [string[], string][] = [
  [["Alt", "↓"], "Next field"],
  [["Alt", "↑"], "Previous field"],
  [["J"], "Next field (outside a text box)"],
  [["K"], "Previous field (outside a text box)"],
  [["Ctrl", "S"], "Save draft"],
  [["Ctrl", "Enter"], "Approve and open the next document"],
  [["]"], "Skip to the next document"],
  [["Esc"], "Leave the current field"],
  [["?"], "Show or hide this list"],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="shortcuts-title"
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-body shadow-pop backdrop:bg-ink/30"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 id="shortcuts-title" className="font-semibold">
          Keyboard shortcuts
        </h2>
        <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-muted hover:bg-sunken">
          Close
        </button>
      </div>
      <dl className="divide-y divide-line px-5 py-2 text-sm">
        {SHORTCUTS.map(([keys, label]) => (
          <div key={label} className="flex items-center justify-between gap-4 py-2">
            <dt>{label}</dt>
            <dd className="flex gap-1">
              {keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="px-5 pb-4 text-xs text-muted">On a Mac, use ⌘ in place of Ctrl.</p>
    </dialog>
  );
}
