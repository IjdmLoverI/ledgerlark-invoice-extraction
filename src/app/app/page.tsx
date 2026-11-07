import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { Meter } from "@/components/ui/progress";
import { PLANS } from "@/lib/plans";
import { requireContext } from "@/server/auth/session";
import { getUsage } from "@/server/billing/quota";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: PageProps<"/app">) {
  const ctx = await requireContext();
  const { welcome } = await searchParams;
  const usage = await getUsage(ctx.organization.id);

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm text-muted">{ctx.organization.name}</p>
        <h1 className="text-2xl font-semibold">
          {welcome ? `Welcome, ${ctx.user.name.split(" ")[0]}` : "Dashboard"}
        </h1>
      </div>
      <Card>
        <CardHeader
          title="Usage"
          description={`${PLANS[usage.plan].name} plan · resets ${usage.periodEnd.toISOString().slice(0, 10)}`}
        />
        <div className="space-y-3 p-5">
          <p className="flex items-baseline gap-1">
            <span className="text-3xl font-semibold text-ink tabular">{usage.used}</span>
            <span className="text-sm text-muted">of {usage.limit.toLocaleString("en-US")} pages</span>
          </p>
          <Meter value={usage.used} max={usage.limit} label="Pages used this period" />
          <Link href="/app/settings/members" className="inline-block text-sm font-medium text-brand hover:underline">
            Invite your team
          </Link>
        </div>
      </Card>
    </div>
  );
}
