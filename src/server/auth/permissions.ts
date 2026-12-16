import type { OrgRole } from "@/server/db/schema";

const RANK: Record<OrgRole, number> = { member: 0, admin: 1, owner: 2 };

export const ACTIONS = {
  "documents.upload": "member",
  "documents.review": "member",
  "documents.delete": "admin",
  "apiKeys.manage": "admin",
  "webhooks.manage": "admin",
  "members.manage": "admin",
  "billing.manage": "owner",
} as const satisfies Record<string, OrgRole>;

export type Action = keyof typeof ACTIONS;

export function toRole(value: string | null | undefined): OrgRole {
  return value === "owner" || value === "admin" ? value : "member";
}

export function can(role: OrgRole, action: Action): boolean {
  return RANK[role] >= RANK[ACTIONS[action]];
}

export class ForbiddenError extends Error {
  constructor(action: Action) {
    super(`Your role cannot do this (${action} needs ${ACTIONS[action]}).`);
  }
}
