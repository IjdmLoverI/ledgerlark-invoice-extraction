import { createHash } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/server/db";
import { apiKeys } from "@/server/db/schema";
import { env } from "@/server/env";
import { newId } from "@/server/security/ids";
import { API_KEY_SCOPES, type ApiKeyScope, generateApiKey, hashApiKey, looksLikeApiKey } from "./key-format";

export class ApiKeyError extends Error {}

function pepper(): string {
  return createHash("sha256").update(`api-key-pepper:${env().authSecret}`).digest("hex");
}

export async function createApiKey(
  organizationId: string,
  input: { name: string; scopes: string[]; createdById: string },
) {
  const name = input.name.trim();
  if (!name || name.length > 60) throw new ApiKeyError("Give the key a name of up to 60 characters.");
  const scopes = API_KEY_SCOPES.filter((s) => input.scopes.includes(s));
  if (scopes.length === 0) throw new ApiKeyError("Choose at least one scope.");

  const key = generateApiKey(pepper());
  const id = newId("key");
  await db().insert(apiKeys).values({
    id,
    organizationId,
    name,
    prefix: key.displayPrefix,
    hash: key.hash,
    scopes,
    createdById: input.createdById,
  });
  return { id, secret: key.secret, prefix: key.displayPrefix };
}

export async function listApiKeys(organizationId: string) {
  return db()
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      scopes: apiKeys.scopes,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.organizationId, organizationId))
    .orderBy(desc(apiKeys.createdAt));
}

export async function revokeApiKey(organizationId: string, id: string): Promise<void> {
  const rows = await db()
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.organizationId, organizationId), isNull(apiKeys.revokedAt)))
    .returning({ id: apiKeys.id });
  if (rows.length === 0) throw new ApiKeyError("Key not found or already revoked.");
}

/** Revokes every key a person created in this workspace. */
export async function revokeKeysOf(organizationId: string, userId: string): Promise<void> {
  await db()
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.organizationId, organizationId), eq(apiKeys.createdById, userId), isNull(apiKeys.revokedAt)));
}

export type ApiPrincipal = { keyId: string; organizationId: string; scopes: ApiKeyScope[] };

/** Resolves a presented secret to its key. Revoked and malformed keys resolve to null. */
export async function authenticateApiKey(secret: string): Promise<ApiPrincipal | null> {
  if (!looksLikeApiKey(secret)) return null;
  const [row] = await db()
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.hash, hashApiKey(secret, pepper())));
  if (!row || row.revokedAt) return null;

  const now = new Date();
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 60_000) {
    await db().update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, row.id));
  }
  return { keyId: row.id, organizationId: row.organizationId, scopes: row.scopes as ApiKeyScope[] };
}
