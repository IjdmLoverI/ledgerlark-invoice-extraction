import { registerDocumentJobs } from "@/server/documents/jobs";
import { startQueue } from "@/server/queue/queue";

let registered = false;

export function registerJobs(): void {
  if (registered) return;
  registered = true;
  registerDocumentJobs();
}

/** Starts the in-process queue: called from instrumentation when the Node server boots. */
export async function startWorker(): Promise<void> {
  registerJobs();
  await startQueue();
}
