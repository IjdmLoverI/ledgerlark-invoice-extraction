import { MailCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { demoFlags } from "@/server/env";

export const metadata: Metadata = { title: "Check your email" };
// Reads the email provider at request time, not at build time.
export const dynamic = "force-dynamic";

export default function MagicLinkSentPage() {
  const { email: devMail } = demoFlags();
  return (
    <Card className="p-6 text-center sm:p-8">
      <MailCheck className="mx-auto h-10 w-10 text-brand" aria-hidden="true" />
      <h1 className="mt-4 text-2xl font-semibold">Check your email</h1>
      <p className="mt-2 text-sm text-body">
        If an account can use that address, a sign-in link is on its way. It works once and expires in 10 minutes.
      </p>
      {devMail ? (
        <p className="mt-4 rounded-md bg-lark-soft px-3 py-2 text-sm text-warn">
          Demo mode: open the{" "}
          <Link href="/dev/mailbox" className="font-medium underline">
            dev mailbox
          </Link>{" "}
          to find the link.
        </p>
      ) : null}
      <Link href="/sign-in" className="mt-6 inline-block text-sm font-medium text-brand hover:underline">
        Back to sign in
      </Link>
    </Card>
  );
}
