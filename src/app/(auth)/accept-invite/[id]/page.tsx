import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SubmitButton } from "@/components/submit-button";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { auth } from "@/server/auth/auth";
import { getContext, switchOrganization } from "@/server/auth/session";
import { db } from "@/server/db";
import { invitation, organization } from "@/server/db/schema";

export const metadata: Metadata = { title: "Join a workspace" };

function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}${"•".repeat(Math.max(1, local.length - 2))}@${domain}`;
}

async function acceptAction(invitationId: string): Promise<void> {
  "use server";
  const ctx = await getContext();
  if (!ctx) redirect(`/sign-in?next=/accept-invite/${invitationId}`);
  let organizationId: string | null = null;
  try {
    const result = await auth().api.acceptInvitation({ body: { invitationId }, headers: await headers() });
    organizationId = result?.member.organizationId ?? null;
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    redirect(
      `/accept-invite/${invitationId}?error=${encodeURIComponent(error.body?.message ?? "Could not accept the invitation")}`,
    );
  }
  if (organizationId) await switchOrganization(ctx.user.id, ctx.sessionId, organizationId);
  redirect("/app");
}

export default async function AcceptInvitePage({ params, searchParams }: PageProps<"/accept-invite/[id]">) {
  const { id } = await params;
  const { error } = await searchParams;
  const [row] = await db()
    .select({
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      orgName: organization.name,
    })
    .from(invitation)
    .innerJoin(organization, eq(organization.id, invitation.organizationId))
    .where(eq(invitation.id, id));

  if (!row || row.status !== "pending" || row.expiresAt < new Date()) {
    return (
      <Card className="p-8 text-center">
        <h1 className="text-xl font-semibold">This invitation is no longer valid</h1>
        <p className="mt-2 text-sm text-muted">
          It may have been used, canceled or expired. Ask the person who invited you for a new one.
        </p>
        <ButtonLink href="/sign-in" variant="secondary" className="mt-6">
          Go to sign in
        </ButtonLink>
      </Card>
    );
  }

  const ctx = await getContext();
  const sameUser = ctx?.user.email.toLowerCase() === row.email.toLowerCase();

  return (
    <Card className="p-8">
      <h1 className="text-xl font-semibold">Join {row.orgName}</h1>
      <p className="mt-2 text-sm text-body">
        You were invited as <strong>{row.role ?? "member"}</strong>. The invitation is for {maskEmail(row.email)}.
      </p>
      {typeof error === "string" ? (
        <p role="alert" className="mt-4 rounded-md bg-bad-soft px-3 py-2 text-sm text-bad">
          {error}
        </p>
      ) : null}
      {ctx ? (
        sameUser && !ctx.user.emailVerified ? (
          <p className="mt-6 rounded-md bg-lark-soft px-3 py-2 text-sm text-warn">
            Confirm your email address first: open the link we emailed you, then come back to this invitation.{" "}
            <Link href="/app" className="underline">
              Send a new link
            </Link>
          </p>
        ) : sameUser ? (
          <form action={acceptAction.bind(null, id)} className="mt-6">
            <SubmitButton className="w-full" pendingLabel="Joining…">
              Accept and open the workspace
            </SubmitButton>
          </form>
        ) : (
          <p className="mt-6 rounded-md bg-lark-soft px-3 py-2 text-sm text-warn">
            You are signed in as {ctx.user.email}. Sign out and sign in with the invited address to accept.
          </p>
        )
      ) : (
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <ButtonLink href={`/sign-in?next=/accept-invite/${id}`}>Sign in to accept</ButtonLink>
          <ButtonLink href="/sign-up" variant="secondary">
            Create an account
          </ButtonLink>
        </div>
      )}
      <p className="mt-6 text-center text-xs text-muted">
        Not expecting this? You can ignore it.{" "}
        <Link href="/" className="underline">
          What is Ledgerlark?
        </Link>
      </p>
    </Card>
  );
}
