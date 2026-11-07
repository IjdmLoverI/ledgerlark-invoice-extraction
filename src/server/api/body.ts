export class BodyTooLargeError extends Error {
  constructor() {
    super("The request body is larger than the upload limit.");
  }
}

/**
 * Reads the body but stops after `maxBytes`. Content-Length is only a hint: a chunked
 * request has none, so the count is kept on the stream itself.
 */
export async function readBodyWithin(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) throw new BodyTooLargeError();
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** `request.formData()` with the same cap. */
export async function readFormDataWithin(request: Request, maxBytes: number): Promise<FormData> {
  const body = await readBodyWithin(request, maxBytes);
  return new Response(body, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
}
