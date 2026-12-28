import { Logo } from "@/components/logo";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center bg-[radial-gradient(circle_at_50%_0%,#e3f0ed,transparent_55%)] px-4 py-10">
      <Logo />
      <main id="main" className="mt-8 w-full max-w-md">
        {children}
      </main>
      <p className="mt-8 max-w-sm text-center text-xs text-muted">
        {env().devMailboxEnabled ? (
          <>
            Demo product. Emails are delivered to the local{" "}
            <a href="/dev/mailbox" className="underline">
              dev mailbox
            </a>
            .
          </>
        ) : (
          "Ledgerlark is a fictional product built as a portfolio demo."
        )}
      </p>
    </div>
  );
}
