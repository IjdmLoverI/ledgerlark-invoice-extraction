"use client";

import { Menu, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AppNav } from "./nav";

export function MobileMenu({ footer }: { footer: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface text-ink"
      >
        {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
      </button>
      {open ? (
        <div id="mobile-nav" className="absolute inset-x-0 top-16 z-40 border-b border-line bg-surface p-4 shadow-pop">
          <AppNav onNavigate={() => setOpen(false)} />
          <div className="mt-4 border-t border-line pt-4">{footer}</div>
        </div>
      ) : null}
    </div>
  );
}
