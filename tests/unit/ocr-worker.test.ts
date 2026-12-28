import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { terminateOcr, withWorker } from "@/server/pipeline/text/ocr";

const createWorker = vi.hoisted(() => vi.fn());
vi.mock("tesseract.js", () => ({ createWorker, OEM: { LSTM_ONLY: 1 } }));

const terminate = vi.fn(async () => undefined);

beforeEach(() => {
  terminate.mockClear();
  createWorker.mockReset().mockImplementation(async () => ({ terminate }));
});
afterEach(() => terminateOcr());

describe("OCR worker", () => {
  it("starts a new worker after one failed to start", async () => {
    createWorker.mockRejectedValueOnce(new Error("cache not writable"));
    await expect(withWorker(async () => "read")).rejects.toThrow("cache not writable");
    await expect(withWorker(async () => "read")).resolves.toBe("read");
  });

  it("replaces a worker that hangs, so the scans behind it are still read", async () => {
    const stuck = withWorker(() => new Promise<string>(() => undefined), 20);
    const next = withWorker(async () => "read");
    await expect(stuck).rejects.toThrow(/took longer/);
    await expect(next).resolves.toBe("read");
    expect(terminate).toHaveBeenCalledOnce();
    expect(createWorker).toHaveBeenCalledTimes(2);
  });
});
