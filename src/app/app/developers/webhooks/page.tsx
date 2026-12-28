import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/app/auto-refresh";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { can } from "@/server/auth/permissions";
import { requireContext } from "@/server/auth/session";
import { getUsage } from "@/server/billing/quota";
import { env } from "@/server/env";
import { endpointLimit, listDeliveries, listEndpoints } from "@/server/webhooks/service";
import { redeliverAction } from "../actions";
import { CreateEndpointForm, EndpointActions } from "./endpoint-forms";

export const metadata: Metadata = { title: "Webhooks" };

const fmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function deliveryTone(status: string) {
  return status === "succeeded" ? "ok" : status === "failed" ? "bad" : "info";
}

export default async function WebhooksPage() {
  const ctx = await requireContext();
  const manage = can(ctx.role, "webhooks.manage");
  const [endpoints, deliveries, usage] = await Promise.all([
    listEndpoints(ctx.organization.id),
    listDeliveries(ctx.organization.id, { limit: 40 }),
    getUsage(ctx.organization.id),
  ]);
  const limit = endpointLimit(usage.plan);
  const pending = deliveries.some((d) => d.status === "pending");

  return (
    <div className="space-y-6">
      <AutoRefresh active={pending} intervalMs={3000} />
      <div>
        <h1 className="text-2xl font-semibold">Webhooks</h1>
        <p className="mt-1 text-sm text-muted">
          Ledgerlark POSTs a signed JSON event when a document is processed or approved. Each event gets up to 6
          delivery attempts (5 retries) over about 43 minutes.{" "}
          <Link href="/docs/api#webhooks" className="font-medium text-brand hover:underline">
            Verifying signatures
          </Link>
        </p>
      </div>

      <Card>
        <CardHeader title="Endpoints" description={`${endpoints.length} of ${limit} on your plan`} />
        {endpoints.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted">No endpoints yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {endpoints.map((endpoint) => (
              <li key={endpoint.id} className="space-y-3 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 break-all font-mono text-sm text-ink">{endpoint.url}</code>
                  <Badge tone={endpoint.enabled ? "ok" : "neutral"}>{endpoint.enabled ? "Enabled" : "Disabled"}</Badge>
                </div>
                <p className="text-xs text-muted">
                  {endpoint.description ? `${endpoint.description} · ` : ""}
                  {endpoint.events.join(", ")}
                </p>
                {manage ? <EndpointActions id={endpoint.id} enabled={endpoint.enabled} /> : null}
              </li>
            ))}
          </ul>
        )}
        {manage ? (
          <div className="border-t border-line p-5">
            <h3 className="mb-4 text-sm font-semibold">Add an endpoint</h3>
            <CreateEndpointForm
              hint={
                env().webhookAllowPrivateUrls
                  ? "Local demo receiver: http://localhost:3213/webhooks"
                  : "A public https address."
              }
              atLimit={endpoints.length >= limit}
            />
          </div>
        ) : null}
      </Card>

      <Card>
        <CardHeader
          title="Delivery log"
          description="The 40 most recent deliveries. Expand one to see the payload and every attempt."
        />
        {deliveries.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted">Nothing delivered yet.</p>
        ) : (
          <ul className="divide-y divide-line" data-testid="delivery-log">
            {deliveries.map((d) => (
              <li key={d.id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm hover:bg-paper">
                    <Badge tone={deliveryTone(d.status)}>{d.status}</Badge>
                    <code className="font-mono text-xs text-ink">{d.eventType}</code>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted">{d.url}</span>
                    <span className="text-xs text-muted tabular">
                      {d.lastStatusCode ? `HTTP ${d.lastStatusCode}` : d.attempts && d.lastError ? "No response" : "—"}{" "}
                      · {d.attempts} attempt{d.attempts === 1 ? "" : "s"}
                    </span>
                    <time className="text-xs text-muted tabular" dateTime={d.createdAt.toISOString()}>
                      {fmt.format(d.createdAt)}
                    </time>
                  </summary>
                  <div className="space-y-3 bg-paper px-5 pb-4">
                    <ol className="space-y-1 pt-2 text-xs">
                      {d.attemptLog.map((a) => (
                        <li key={a.id} className="flex flex-wrap gap-x-3">
                          <span className="font-medium text-ink">Attempt {a.attempt}</span>
                          <span>{a.statusCode ? `HTTP ${a.statusCode}` : (a.error ?? "No response")}</span>
                          <span className="text-muted tabular">{a.durationMs} ms</span>
                          <span className="text-muted">{fmt.format(a.createdAt)}</span>
                        </li>
                      ))}
                      {d.lastError?.startsWith("Not sent") ? <li>{d.lastError}</li> : null}
                      {d.status === "pending" && d.nextAttemptAt ? (
                        <li className="text-muted">Next attempt around {fmt.format(d.nextAttemptAt)}</li>
                      ) : null}
                    </ol>
                    {d.payload ? (
                      <pre
                        tabIndex={0}
                        className="max-h-64 overflow-auto rounded-md border border-line bg-surface p-3 font-mono text-[11px] leading-relaxed"
                      >
                        {JSON.stringify(JSON.parse(d.payload), null, 2)}
                      </pre>
                    ) : null}
                    {manage && d.payload ? (
                      <form action={redeliverAction.bind(null, d.id)}>
                        <SubmitButton variant="secondary" size="sm" pendingLabel="Queuing…">
                          Redeliver
                        </SubmitButton>
                      </form>
                    ) : null}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
