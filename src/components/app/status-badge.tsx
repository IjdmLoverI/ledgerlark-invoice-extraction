import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { DocumentStatus } from "@/server/db/schema/app";

const LABELS: Record<DocumentStatus, [string, BadgeTone]> = {
  queued: ["Queued", "neutral"],
  processing: ["Processing", "info"],
  needs_review: ["Needs review", "lark"],
  approved: ["Approved", "ok"],
  failed: ["Failed", "bad"],
};

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const [label, tone] = LABELS[status];
  return (
    <Badge tone={tone}>
      {status === "processing" ? (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-info" aria-hidden="true" />
      ) : null}
      {label}
    </Badge>
  );
}
