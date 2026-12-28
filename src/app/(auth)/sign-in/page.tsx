import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { OpenDemoButton } from "@/components/open-demo-button";
import { Card } from "@/components/ui/card";
import { getContext } from "@/server/auth/session";
import { DEMO_LOGIN } from "@/server/demo/workspace";
import { env } from "@/server/env";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  if (await getContext()) redirect("/app");
  const { next } = await searchParams;
  if (env().demoMode) return <DemoSignIn />;
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-2xl font-semibold">Welcome back</h1>
      <p className="mt-1 text-sm text-muted">Sign in to your Ledgerlark workspace.</p>
      <div className="mt-6">
        <SignInForm next={typeof next === "string" ? next : "/app"} />
      </div>
      <p className="mt-6 text-center text-sm text-muted">
        New here?{" "}
        <Link href="/sign-up" className="font-medium text-brand hover:underline">
          Create an account
        </Link>
      </p>
    </Card>
  );
}

/** A public demo has no accounts: one click, or the published login, opens a private copy of the samples. */
function DemoSignIn() {
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-2xl font-semibold">Open the demo workspace</h1>
      <p className="mt-1 text-sm text-body">
        You get your own copy with 12 sample invoices and receipts. Nobody else sees it, and it is deleted after{" "}
        {env().demoTtlHours} hours.
      </p>
      <OpenDemoButton size="lg" wide className="mt-6" />
      <p className="mt-6 border-t border-line pt-6 text-sm text-muted">
        Or try the sign-in form. The demo login is filled in; it opens a fresh copy every time.
      </p>
      <div className="mt-4">
        <SignInForm next="/app" demoLogin={DEMO_LOGIN} />
      </div>
    </Card>
  );
}
