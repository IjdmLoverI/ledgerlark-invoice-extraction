"use client";

import { UploadCloud } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { uploadBatches } from "@/lib/uploads";

type Result = { created: { id: string; filename: string }[]; rejected: { filename: string; message: string }[] };

const ACCEPT = ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";

export function UploadDropzone({ maxMb, disabled }: { maxMb: number; disabled?: boolean }) {
  const router = useRouter();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    setBusy(true);
    setError(null);
    setResult(null);
    const maxBytes = maxMb * 1024 * 1024;
    const merged: Result = {
      created: [],
      rejected: list
        .filter((file) => file.size > maxBytes)
        .map((file) => ({ filename: file.name, message: `Files can be up to ${maxMb} MB.` })),
    };
    try {
      // The server reads a bounded body per request, so large selections go up in several.
      for (const batch of uploadBatches(
        list.filter((file) => file.size <= maxBytes),
        maxBytes,
      )) {
        const form = new FormData();
        for (const file of batch) form.append("files", file);
        const response = await fetch("/api/documents", { method: "POST", body: form });
        const body = (await response.json()) as Result | { error: { message: string } };
        if ("error" in body) {
          setError(body.error.message);
          break;
        }
        merged.created.push(...body.created);
        merged.rejected.push(...body.rejected);
      }
      setResult(merged);
      if (merged.created.length) router.refresh();
    } catch {
      setError("Upload failed. Check your connection and try again.");
      if (merged.created.length) setResult(merged);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div>
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) void upload(e.dataTransfer.files);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors",
          dragging ? "border-brand bg-brand-soft" : "border-line-strong bg-paper hover:border-brand/60",
          (disabled || busy) && "pointer-events-none opacity-60",
        )}
      >
        <UploadCloud className="h-8 w-8 text-brand" aria-hidden="true" />
        <span className="mt-3 font-medium text-ink">
          {busy ? "Uploading…" : "Drop invoices and receipts here, or click to choose"}
        </span>
        <span className="mt-1 text-sm text-muted">PDF, PNG or JPG · up to {maxMb} MB each · several at once</span>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          disabled={disabled || busy}
          onChange={(e) => e.target.files && void upload(e.target.files)}
          aria-describedby={`${inputId}-status`}
        />
      </label>
      <div id={`${inputId}-status`} role="status" aria-live="polite" className="mt-3 space-y-1 text-sm">
        {error ? <p className="text-bad">{error}</p> : null}
        {result?.created.length ? (
          <p className="text-ok">
            Queued {result.created.length} document{result.created.length === 1 ? "" : "s"}:{" "}
            {result.created.map((c) => c.filename).join(", ")}.
          </p>
        ) : null}
        {result?.rejected.map((r) => (
          <p key={r.filename} className="text-bad">
            {r.filename}: {r.message}
          </p>
        ))}
      </div>
    </div>
  );
}
