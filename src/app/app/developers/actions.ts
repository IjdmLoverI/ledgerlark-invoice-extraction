"use server";

import { revalidatePath } from "next/cache";
import { ApiKeyError, createApiKey, revokeApiKey } from "@/server/api-keys/service";
import { requirePermission } from "@/server/auth/session";
import { verifiedEmailError } from "@/server/auth/verification";
import { getUsage } from "@/server/billing/quota";
import {
  createEndpoint,
  deleteEndpoint,
  redeliver,
  revealSecret,
  rotateSecret,
  sendTestEvent,
  setEndpointEnabled,
  WebhookError,
} from "@/server/webhooks/service";

export type CreateKeyState = { error?: string; secret?: string; name?: string } | undefined;

export async function createApiKeyAction(_prev: CreateKeyState, form: FormData): Promise<CreateKeyState> {
  const ctx = await requirePermission("apiKeys.manage");
  const unverified = verifiedEmailError(ctx.user);
  if (unverified) return { error: unverified };
  try {
    const name = String(form.get("name") ?? "");
    const key = await createApiKey(ctx.organization.id, {
      name,
      scopes: form.getAll("scopes").map(String),
      createdById: ctx.user.id,
    });
    revalidatePath("/app/developers/api-keys");
    return { secret: key.secret, name };
  } catch (error) {
    if (error instanceof ApiKeyError) return { error: error.message };
    throw error;
  }
}

export async function revokeApiKeyAction(id: string): Promise<void> {
  const ctx = await requirePermission("apiKeys.manage");
  await revokeApiKey(ctx.organization.id, id).catch((error) => {
    if (!(error instanceof ApiKeyError)) throw error;
  });
  revalidatePath("/app/developers/api-keys");
}

export type CreateEndpointState = { error?: string; secret?: string; url?: string } | undefined;

export async function createEndpointAction(_prev: CreateEndpointState, form: FormData): Promise<CreateEndpointState> {
  const ctx = await requirePermission("webhooks.manage");
  const url = String(form.get("url") ?? "").trim();
  const unverified = verifiedEmailError(ctx.user);
  if (unverified) return { error: unverified, url };
  try {
    const { plan } = await getUsage(ctx.organization.id);
    const endpoint = await createEndpoint(ctx.organization.id, {
      url,
      description: String(form.get("description") ?? ""),
      events: form.getAll("events").map(String),
      plan,
    });
    revalidatePath("/app/developers/webhooks");
    return { secret: endpoint.secret, url };
  } catch (error) {
    if (error instanceof WebhookError) return { error: error.message, url };
    throw error;
  }
}

export async function revealSecretAction(endpointId: string): Promise<string> {
  const ctx = await requirePermission("webhooks.manage");
  return revealSecret(ctx.organization.id, endpointId);
}

export async function rotateSecretAction(endpointId: string): Promise<string> {
  const ctx = await requirePermission("webhooks.manage");
  return rotateSecret(ctx.organization.id, endpointId);
}

export async function toggleEndpointAction(endpointId: string, enabled: boolean): Promise<void> {
  const ctx = await requirePermission("webhooks.manage");
  await setEndpointEnabled(ctx.organization.id, endpointId, enabled);
  revalidatePath("/app/developers/webhooks");
}

export async function deleteEndpointAction(endpointId: string): Promise<void> {
  const ctx = await requirePermission("webhooks.manage");
  await deleteEndpoint(ctx.organization.id, endpointId);
  revalidatePath("/app/developers/webhooks");
}

export async function sendTestEventAction(endpointId: string): Promise<void> {
  const ctx = await requirePermission("webhooks.manage");
  await sendTestEvent(ctx.organization.id, endpointId);
  revalidatePath("/app/developers/webhooks");
}

export async function redeliverAction(deliveryId: string): Promise<void> {
  const ctx = await requirePermission("webhooks.manage");
  await redeliver(ctx.organization.id, deliveryId);
  revalidatePath("/app/developers/webhooks");
}
