import { db } from "@/server/db";
import { devEmails } from "@/server/db/schema";
import { env } from "@/server/env";
import { newId } from "@/server/security/ids";

export type EmailMessage = { to: string; subject: string; html: string; text: string };

async function sendWithResend(message: EmailMessage): Promise<void> {
  const { resendApiKey, from } = env().email;
  if (!resendApiKey) throw new Error("RESEND_API_KEY is required when EMAIL_PROVIDER=resend");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, html: message.html, text: message.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Resend rejected the email (${response.status}): ${(await response.text()).slice(0, 300)}`);
  }
}

/** Demo mode keeps mail in the database so it can be read on /dev/mailbox. */
async function sendToDevMailbox(message: EmailMessage): Promise<void> {
  // The mailbox page is closed in a public demo, so do not keep addresses visitors typed in.
  if (env().demoMode) return;
  await db()
    .insert(devEmails)
    .values({ id: newId("mail"), ...message });
  console.info(`[email:dev] to=${message.to} subject="${message.subject}"`);
}

export async function sendEmail(message: EmailMessage): Promise<void> {
  if (env().email.provider === "resend") await sendWithResend(message);
  else await sendToDevMailbox(message);
}
