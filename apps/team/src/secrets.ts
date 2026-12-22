import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

import { shortCodeAlphabet } from "@chef/protocol";

const cost = { N: 32_768, r: 8, p: 1 } as const;
const keyLength = 32;
const maxmem = 64 * 1024 * 1024;

export const newSecret = (prefix = ""): string => prefix + randomBytes(32).toString("base64url");

export const hashSecret = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

export function sameSecret(left: string, right: string): boolean {
  return timingSafeEqual(Buffer.from(hashSecret(left)), Buffer.from(hashSecret(right)));
}

function derive(
  password: string,
  salt: Buffer,
  parameters: { readonly N: number; readonly r: number; readonly p: number },
  length: number,
): Promise<Buffer> {
  const { promise, resolve, reject } = Promise.withResolvers<Buffer>();

  scrypt(password, salt, length, { ...parameters, maxmem }, (error, key) =>
    error ? reject(error) : resolve(key),
  );

  return promise;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost, keyLength);

  return ["scrypt", cost.N, cost.r, cost.p, salt.toString("base64"), key.toString("base64")].join(
    "$",
  );
}

let decoy: Promise<string> | undefined;

export async function passwordMatches(password: string, stored: string | null): Promise<boolean> {
  decoy ??= hashPassword(newSecret());

  const [scheme, N, r, p, salt = "", key = ""] = (stored ?? (await decoy)).split("$");
  const expected = Buffer.from(key, "base64");

  if (scheme !== "scrypt" || expected.length !== keyLength)
    throw new Error("Unreadable password hash");

  const actual = await derive(
    password,
    Buffer.from(salt, "base64"),
    { N: Number(N), r: Number(r), p: Number(p) },
    expected.length,
  );

  return timingSafeEqual(actual, expected) && stored !== null;
}

export function newSetupCode(): string {
  const chars = Array.from(
    { length: 12 },
    () => shortCodeAlphabet[randomInt(shortCodeAlphabet.length)],
  ).join("");

  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

const lookalikes: Readonly<Record<string, string>> = { I: "1", L: "1", O: "0" };

export function hashSetupCode(value: string): string {
  return hashSecret(
    value
      .toUpperCase()
      .replace(/[\s-]/g, "")
      .replace(/[ILO]/g, (letter) => lookalikes[letter] ?? letter),
  );
}
