import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { getContext } from "@/server/auth/session";
import { env } from "@/server/env";
import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage() {
  if (await getContext()) redirect("/app");
  if (env().demoMode) redirect("/sign-in");
  return (
    <Card className="p-6 sm:p-8">
      <h1 className="text-2xl font-semibold">Start with 50 free pages</h1>
      <p className="mt-1 text-sm text-muted">No card needed. You can invite your team afterwards.</p>
      <div className="mt-6">
        <SignUpForm />
      </div>
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-brand hover:underline">
          Sign in
        </Link>
      </p>
    </Card>
  );
}
