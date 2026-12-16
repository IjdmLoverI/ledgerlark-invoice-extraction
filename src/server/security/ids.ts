import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Unbiased base62 string from the CSPRNG. */
export function randomBase62(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      // 248 = 62 * 4: discard the tail so every character is equally likely.
      if (byte < 248) out += ALPHABET[byte % 62];
      if (out.length === length) break;
    }
  }
  return out;
}

export type IdPrefix =
  "doc" | "job" | "key" | "whe" | "whd" | "evt" | "use" | "cs_fake" | "sub_fake" | "cus_fake" | "mail";

export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomBase62(20)}`;
}
