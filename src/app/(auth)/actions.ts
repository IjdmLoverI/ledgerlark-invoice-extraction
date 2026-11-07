"use server";

import { APIError } from "better-auth/api";
import { asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/server/auth/auth";
import { slugify } from "@/server/auth/workspace";
import { db } from "@/server/db";
import { member, organization } from "@/server/db/schema";

export type AuthFormState = { error?: string; email?: string } | undefined;

const email = z.email("Enter a valid email address.").transform((v) => v.trim().toLowerCase());

function safeNext(value: FormDataEntryValue | null): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") ? next : "/app";
}

function messageOf(error: unknown): string {
  if (error instanceof APIError) return error.body?.message ?? error.message;
  return "Something went wrong. Please try again.";
}

const SignUp = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80),
  company: z.string().trim().max(80).optional(),
  email,
  password: z.string().min(10, "Use at least 10 characters.").max(128),
});

export async function signUpAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = SignUp.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, email: String(form.get("email") ?? "") };
  const { name, company, email: address, password } = parsed.data;

  let userId: string;
  try {
    const result = await auth().api.signUpEmail({ body: { name, email: address, password }, headers: await headers() });
    userId = result.user.id;
  } catch (error) {
    return { error: messageOf(error), email: address };
  }

  if (company) {
    const [first] = await db()
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(eq(member.userId, userId))
      .orderBy(asc(member.createdAt))
      .limit(1);
    if (first) {
      await db()
        .update(organization)
        .set({ name: company, slug: slugify(company) })
        .where(eq(organization.id, first.organizationId));
    }
  }
  redirect("/app?welcome=1");
}

const SignIn = z.object({ email, password: z.string().min(1, "Enter your password.") });

export async function signInAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = SignIn.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, email: String(form.get("email") ?? "") };
  try {
    await auth().api.signInEmail({ body: parsed.data, headers: await headers() });
  } catch (error) {
    return { error: messageOf(error), email: parsed.data.email };
  }
  redirect(safeNext(form.get("next")));
}

export async function magicLinkAction(_prev: AuthFormState, form: FormData): Promise<AuthFormState> {
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, email: String(form.get("email") ?? "") };
  try {
    await auth().api.signInMagicLink({
      body: { email: parsed.data, callbackURL: safeNext(form.get("next")) },
      headers: await headers(),
    });
  } catch (error) {
    return { error: messageOf(error), email: parsed.data };
  }
  redirect("/magic-link-sent");
}

export async function signOutAction(): Promise<void> {
  await auth().api.signOut({ headers: await headers() });
  redirect("/");
}
