/** Dashboard uploads: files per request, and request size as a multiple of the per-file limit. */
export const UPLOAD_BATCH_FILES = 20;
const BATCH_FILE_SIZES = 3;
const FORM_OVERHEAD_BYTES = 256 * 1024;

/** The largest dashboard upload request the server reads; the dropzone splits bigger selections. */
export function uploadBatchBytes(maxUploadBytes: number): number {
  return maxUploadBytes * BATCH_FILE_SIZES + FORM_OVERHEAD_BYTES;
}

/** Groups files into requests that stay under the server's limits, in the order they were chosen. */
export function uploadBatches<T extends { size: number }>(files: readonly T[], maxUploadBytes: number): T[][] {
  const budget = uploadBatchBytes(maxUploadBytes) - FORM_OVERHEAD_BYTES;
  const batches: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const file of files) {
    if (current.length > 0 && (size + file.size > budget || current.length >= UPLOAD_BATCH_FILES)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(file);
    size += file.size;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
