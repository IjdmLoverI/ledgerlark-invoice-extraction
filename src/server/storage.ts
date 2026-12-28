import { access, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/server/env";

/** Local-disk object storage. Keys look like `<org>/<document>/original.pdf`. */
function resolveKey(key: string): string {
  if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(key) || key.split("/").includes("..")) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  const root = env().uploadsDir;
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Storage key escapes the root: ${key}`);
  return full;
}

export async function putObject(key: string, data: Uint8Array): Promise<void> {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
}

export async function getObject(key: string): Promise<Buffer> {
  return readFile(resolveKey(key));
}

export async function copyObject(from: string, to: string): Promise<void> {
  const target = resolveKey(to);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(resolveKey(from), target);
}

export async function hasObject(key: string): Promise<boolean> {
  try {
    await access(resolveKey(key));
    return true;
  } catch {
    return false;
  }
}

export async function removePrefix(prefix: string): Promise<void> {
  await rm(resolveKey(prefix), { recursive: true, force: true });
}

export function documentPrefix(organizationId: string, documentId: string): string {
  return `${organizationId}/${documentId}`;
}

export function pageImageKey(
  organizationId: string,
  documentId: string,
  page: number,
  extension: "png" | "jpg" = "png",
): string {
  return `${documentPrefix(organizationId, documentId)}/page-${page + 1}.${extension}`;
}
