import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { can } from "@/server/auth/permissions";
import { requireContext } from "@/server/auth/session";
import { db } from "@/server/db";
import { invitation, member, user } from "@/server/db/schema";
import { cancelInvitationAction } from "./actions";
import { CreateWorkspaceForm, InviteForm, MemberControls, RenameWorkspaceForm } from "./forms";

export const metadata: Metadata = { title: "Members" };

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

const ROLE_HELP = [
  ["Owner", "Everything, including billing and deleting the workspace."],
  ["Admin", "Manage members, API keys and webhooks; delete documents."],
  ["Member", "Upload, review, approve and export documents."],
] as const;

export default async function MembersPage() {
  const ctx = await requireContext();
  const manage = can(ctx.role, "members.manage");
  const [members, invites] = await Promise.all([
    db()
      .select({
        id: member.id,
        role: member.role,
        createdAt: member.createdAt,
        userId: user.id,
        name: user.name,
        email: user.email,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, ctx.organization.id))
      .orderBy(asc(member.createdAt)),
    db()
      .select()
      .from(invitation)
      .where(and(eq(invitation.organizationId, ctx.organization.id), eq(invitation.status, "pending")))
      .orderBy(asc(invitation.createdAt)),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Members</h1>
        <p className="mt-1 text-sm text-muted">
          People in {ctx.organization.name}. Your role: {ctx.role}.
        </p>
      </div>

      <Card>
        <CardHeader title="People" description={`${members.length} member${members.length === 1 ? "" : "s"}`} />
        <ul className="divide-y divide-line">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">
                  {m.name}{" "}
                  {m.userId === ctx.user.id ? <span className="text-xs font-normal text-muted">(you)</span> : null}
                </p>
                <p className="truncate text-xs text-muted">
                  {m.email} · joined {day.format(m.createdAt)}
                </p>
              </div>
              <MemberControls
                memberId={m.id}
                role={m.role}
                name={m.name}
                canEdit={manage && m.userId !== ctx.user.id}
              />
            </li>
          ))}
        </ul>
        {invites.length ? (
          <div className="border-t border-line">
            <h3 className="px-5 pt-4 text-xs font-semibold tracking-wide text-muted uppercase">Pending invitations</h3>
            <ul className="divide-y divide-line">
              {invites.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1 truncate text-ink">{inv.email}</span>
                  <Badge tone="info">{inv.role ?? "member"}</Badge>
                  <span className="text-xs text-muted">expires {day.format(inv.expiresAt)}</span>
                  {manage ? (
                    <form action={cancelInvitationAction.bind(null, inv.id)}>
                      <SubmitButton size="sm" variant="ghost" pendingLabel="Canceling…">
                        Cancel
                      </SubmitButton>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>

      {manage ? (
        <Card>
          <CardHeader title="Invite someone" description="They get an email with a link to join this workspace." />
          <div className="p-5">
            <InviteForm />
          </div>
        </Card>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader title="Roles" />
          <dl className="space-y-3 p-5 text-sm">
            {ROLE_HELP.map(([role, help]) => (
              <div key={role}>
                <dt className="font-medium text-ink">{role}</dt>
                <dd className="text-body">{help}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card>
          <CardHeader title="Workspace" />
          <div className="space-y-6 p-5">
            {manage ? <RenameWorkspaceForm name={ctx.organization.name} /> : null}
            <CreateWorkspaceForm />
          </div>
        </Card>
      </div>
    </div>
  );
}
