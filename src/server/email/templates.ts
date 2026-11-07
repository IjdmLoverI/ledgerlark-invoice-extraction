import type { EmailMessage } from "./index";

const BRAND = "Ledgerlark";

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!,
  );
}

function layout(title: string, body: string, action: { label: string; url: string }): string {
  return `<!doctype html><html><body style="margin:0;background:#f5f4ef;font-family:Helvetica,Arial,sans-serif;color:#16181d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;padding:32px">
<tr><td style="font-weight:700;font-size:18px;color:#0f5e57">${BRAND}</td></tr>
<tr><td style="padding-top:20px;font-size:20px;font-weight:700">${escapeHtml(title)}</td></tr>
<tr><td style="padding-top:12px;font-size:15px;line-height:1.5">${body}</td></tr>
<tr><td style="padding-top:24px"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#0f5e57;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${escapeHtml(action.label)}</a></td></tr>
<tr><td style="padding-top:24px;font-size:12px;color:#6b6f78">If the button does not work, paste this link into your browser:<br>${escapeHtml(action.url)}</td></tr>
</table></td></tr></table></body></html>`;
}

export function magicLinkEmail(to: string, url: string): EmailMessage {
  return {
    to,
    subject: `Your ${BRAND} sign-in link`,
    html: layout("Sign in to Ledgerlark", "Use this link to sign in. It expires in 10 minutes and works once.", {
      label: "Sign in",
      url,
    }),
    text: `Sign in to ${BRAND}: ${url}\n\nThe link expires in 10 minutes and works once.`,
  };
}

export function invitationEmail(to: string, organizationName: string, inviterName: string, url: string): EmailMessage {
  const safeOrg = escapeHtml(organizationName);
  return {
    to,
    subject: `${inviterName} invited you to ${organizationName} on ${BRAND}`,
    html: layout(
      `Join ${organizationName}`,
      `${escapeHtml(inviterName)} invited you to review documents with <strong>${safeOrg}</strong> on ${BRAND}.`,
      { label: "Accept invitation", url },
    ),
    text: `${inviterName} invited you to ${organizationName} on ${BRAND}.\nAccept: ${url}`,
  };
}

export function welcomeEmail(to: string, name: string, url: string): EmailMessage {
  return {
    to,
    subject: `Welcome to ${BRAND}`,
    html: layout(
      `Welcome, ${name}`,
      "Your workspace is ready. Upload an invoice or try the bundled samples to see extraction, review and export end to end.",
      { label: "Open your dashboard", url },
    ),
    text: `Welcome to ${BRAND}, ${name}. Open your dashboard: ${url}`,
  };
}

export function verificationEmail(to: string, name: string, url: string): EmailMessage {
  return {
    to,
    subject: `Confirm your email for ${BRAND}`,
    html: layout(
      `Confirm your email, ${name}`,
      "Confirm this address to create API keys, webhook endpoints and invitations. The link expires in 24 hours.",
      { label: "Confirm email", url },
    ),
    text: `Confirm your email for ${BRAND}: ${url}\n\nThe link expires in 24 hours.`,
  };
}
