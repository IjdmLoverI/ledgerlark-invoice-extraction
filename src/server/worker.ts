import { startDemo } from "@/server/demo/workspace";
import { registerDocumentJobs } from "@/server/documents/jobs";
import { env } from "@/server/env";
import { startQueue } from "@/server/queue/queue";
import { registerWebhookJobs } from "@/server/webhooks/deliver";

let registered = false;

export function registerJobs(): void {
  if (registered) return;
  registered = true;
  registerDocumentJobs();
  registerWebhookJobs();
}

/** Starts the in-process queue: called from instrumentation when the Node server boots. */
export async function startWorker(): Promise<void> {
  registerJobs();
  await startQueue();
  if (env().demoMode) await startDemo();
}
