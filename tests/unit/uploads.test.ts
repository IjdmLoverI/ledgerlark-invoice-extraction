import { describe, expect, it } from "vitest";
import { UPLOAD_BATCH_FILES, uploadBatchBytes, uploadBatches } from "@/lib/uploads";
import { BodyTooLargeError, readBodyWithin } from "@/server/api/body";

const MB = 1024 * 1024;

describe("dashboard upload batches", () => {
  it("keeps every request under the size the server reads", () => {
    const files = [9, 9, 9, 9, 1, 1].map((mb, i) => ({ name: `f${i}`, size: mb * MB }));
    const batches = uploadBatches(files, 10 * MB);
    expect(batches.map((b) => b.map((f) => f.name))).toEqual([
      ["f0", "f1", "f2"],
      ["f3", "f4", "f5"],
    ]);
    for (const batch of batches) {
      expect(batch.reduce((sum, f) => sum + f.size, 0)).toBeLessThan(uploadBatchBytes(10 * MB));
    }
  });

  it("splits by file count too", () => {
    const files = Array.from({ length: UPLOAD_BATCH_FILES + 1 }, () => ({ size: 1 }));
    expect(uploadBatches(files, 10 * MB).map((b) => b.length)).toEqual([UPLOAD_BATCH_FILES, 1]);
  });
});

describe("readBodyWithin", () => {
  it("returns a body under the limit", async () => {
    const body = await readBodyWithin(new Request("http://x.test", { method: "POST", body: "hello" }), 10);
    expect(new TextDecoder().decode(body)).toBe("hello");
  });

  it("stops at the limit when no Content-Length is sent", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const request = new Request("http://x.test", { method: "POST", body: endless, duplex: "half" } as RequestInit);
    await expect(readBodyWithin(request, 10 * 1024)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(pulled).toBeLessThan(20);
  });
});
