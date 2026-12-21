import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmButton } from "@/components/app/confirm-button";
import { CopyButton } from "@/components/app/copy-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { listApiKeys } from "@/server/api-keys/service";
import { can } from "@/server/auth/permissions";
import { requireContext } from "@/server/auth/session";
import { env } from "@/server/env";
import { revokeApiKeyAction } from "../actions";
import { CreateKeyForm } from "./create-key-form";

export const metadata: Metadata = { title: "API keys" };

const fmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export default async function ApiKeysPage() {
  const ctx = await requireContext();
  const manage = can(ctx.role, "apiKeys.manage");
  const keys = await listApiKeys(ctx.organization.id);
  const base = `${env().appUrl}/api/v1`;
  const snippet = `curl -X POST ${base}/documents \\\n  -H "Authorization: Bearer $LEDGERLARK_KEY" \\\n  -F file=@invoice.pdf\n\ncurl ${base}/documents/<id> \\\n  -H "Authorization: Bearer $LEDGERLARK_KEY"`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">API keys</h1>
        <p className="mt-1 text-sm text-muted">
          Keys let your systems upload documents and read results. See the{" "}
          <Link href="/docs/api" className="font-medium text-brand hover:underline">
            API reference
          </Link>
          .
        </p>
      </div>

      {manage ? (
        <Card>
          <CardHeader
            title="Create a key"
            description="Keys are scoped to this workspace. Give each integration its own key so you can revoke it alone."
          />
          <div className="p-5">
            <CreateKeyForm />
          </div>
        </Card>
      ) : (
        <p className="rounded-lg bg-sunken px-4 py-3 text-sm text-body">
          Only workspace admins and owners can create or revoke keys.
        </p>
      )}

      <Card>
        <CardHeader title="Keys" description={`${keys.filter((k) => !k.revokedAt).length} active`} />
        {keys.length === 0 ? (
          <p className="p-5 text-sm text-muted">No keys yet.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs tracking-wide text-muted uppercase">
                  <th scope="col" className="px-5 py-3 font-medium">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Key
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Scopes
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    Last used
                  </th>
                  <th scope="col" className="px-5 py-3 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {keys.map((key) => (
                  <tr key={key.id} className={key.revokedAt ? "text-muted" : undefined}>
                    <td className="px-5 py-3">
                      <span className="font-medium text-ink">{key.name}</span>
                      <span className="block text-xs text-muted">Created {fmt.format(key.createdAt)}</span>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">{key.prefix}…</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {key.scopes.map((s) => (
                          <Badge key={s} tone="neutral">
                            {s}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs">{key.lastUsedAt ? fmt.format(key.lastUsedAt) : "Never"}</td>
                    <td className="px-5 py-3 text-right">
                      {key.revokedAt ? (
                        <Badge tone="bad">Revoked</Badge>
                      ) : manage ? (
                        <ConfirmButton
                          action={revokeApiKeyAction.bind(null, key.id)}
                          question="Integrations using this key stop working."
                          confirmLabel="Revoke key"
                          pendingLabel="Revoking…"
                          variant="danger"
                          aria-label={`Revoke ${key.name}`}
                        >
                          Revoke
                        </ConfirmButton>
                      ) : (
                        <Badge tone="ok">Active</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Quick start" action={<CopyButton value={snippet} />} />
        <pre tabIndex={0} className="overflow-x-auto p-5 font-mono text-xs leading-relaxed text-ink">
          <code>{snippet}</code>
        </pre>
      </Card>
    </div>
  );
}
