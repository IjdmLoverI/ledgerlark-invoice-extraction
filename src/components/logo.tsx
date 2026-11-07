import Link from "next/link";
import { cn } from "@/lib/cn";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("h-8 w-8", className)}>
      <rect width="32" height="32" rx="8" fill="#0e5c55" />
      <path d="M9.5 6.5h9.2l4.8 4.8v13.2a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1z" fill="#fbfaf6" />
      <path d="M18.7 6.5v4.8h4.8z" fill="#cfe4df" />
      <path d="M11 11.5h5M11 14h7" stroke="#9fb9b4" strokeWidth="1.2" strokeLinecap="round" />
      <path
        d="M10.6 22.6c1.8-3.9 5-6.2 9.4-6.3-2 .9-3.4 2.2-4.1 3.9 1.4-.7 3-.9 4.5-.5-2.6.6-4.8 2-6.3 4.1-.9-.6-2.1-1-3.5-1.2z"
        fill="#d98a1c"
      />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center gap-2 rounded-md", className)}
      aria-label="Ledgerlark home"
    >
      <LogoMark />
      <span className="font-display text-xl font-semibold tracking-tight text-ink">Ledgerlark</span>
    </Link>
  );
}
