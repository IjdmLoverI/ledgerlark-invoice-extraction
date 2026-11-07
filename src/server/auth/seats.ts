import { and, eq, gt } from "drizzle-orm";
import { getUsage } from "@/server/billing/quota";
import { db } from "@/server/db";
import { invitation, member } from "@/server/db/schema";

export const FREE_SEATS = 3;
/** Paid plans advertise unlimited members; this only keeps the number finite for Better Auth. */
const PAID_SEATS = 10_000;

export async function seatLimit(organizationId: string): Promise<number> {
  const { plan } = await getUsage(organizationId);
  return plan === "free" ? FREE_SEATS : PAID_SEATS;
}

/** Members plus invitations that can still be accepted. */
export async function seatsInUse(organizationId: string, now = new Date()): Promise<number> {
  const members = await db().select({ id: member.id }).from(member).where(eq(member.organizationId, organizationId));
  const pending = await db()
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        eq(invitation.organizationId, organizationId),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, now),
      ),
    );
  return members.length + pending.length;
}

/** A message explaining why nobody else can be invited, or null when a seat is free. */
export async function seatLimitMessage(organizationId: string): Promise<string | null> {
  const [limit, used] = await Promise.all([seatLimit(organizationId), seatsInUse(organizationId)]);
  if (used < limit) return null;
  return limit === FREE_SEATS
    ? `The Free plan includes ${FREE_SEATS} people. Upgrade to invite more.`
    : `This workspace has reached ${limit} people.`;
}
