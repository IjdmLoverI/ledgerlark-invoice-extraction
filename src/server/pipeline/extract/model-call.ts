import { PermanentExtractionError } from "./types";

/**
 * The longest one extraction may take, SDK retry included. The SDK allows 7.5 minutes for the 16,000 output
 * tokens requested; the queue treats a job as lost after ten.
 */
const DEADLINE_MS = 8 * 60_000;

/** The queue retries too, so the SDK gets one quick retry only. The timeout is for the response to start. */
export const CLIENT_OPTIONS = { maxRetries: 1, timeout: 120_000 } as const;

/** 4xx errors fail the same way again, except a timeout, a conflict and a rate limit. */
function isPermanentStatus(status: unknown): boolean {
  return typeof status === "number" && status >= 400 && status < 500 && ![408, 409, 429].includes(status);
}

/** Runs a streaming model call under a deadline and sorts its failures into permanent and worth a retry. */
export async function callModel<T>(
  provider: string,
  call: (signal: AbortSignal) => Promise<T>,
  { signal, deadlineMs = DEADLINE_MS }: { signal?: AbortSignal; deadlineMs?: number } = {},
): Promise<T> {
  const deadline = AbortSignal.timeout(deadlineMs);
  try {
    return await call(signal ? AbortSignal.any([signal, deadline]) : deadline);
  } catch (error) {
    if (deadline.aborted && !signal?.aborted) {
      const minutes = Math.round(deadlineMs / 6_000) / 10;
      throw new PermanentExtractionError(`${provider} did not finish this document within ${minutes} minutes.`);
    }
    const { status, message } = error as { status?: unknown; message?: string };
    if (isPermanentStatus(status)) {
      throw new PermanentExtractionError(`${provider} rejected the request (${status}): ${message}`);
    }
    throw error;
  }
}
