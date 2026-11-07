/**
 * API keys, webhook endpoints and invitations outlive any session. Someone who signs up with
 * another person's address must not be able to leave them behind for the real owner (who
 * later signs in by magic link) to inherit, so creating them needs a confirmed address.
 */
export const VERIFY_EMAIL_FIRST =
  "Confirm your email address first: open the link we emailed you, or send a new one from the banner above.";

export function verifiedEmailError(user: { emailVerified: boolean }): string | null {
  return user.emailVerified ? null : VERIFY_EMAIL_FIRST;
}
