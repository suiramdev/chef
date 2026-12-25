import { createHash } from "node:crypto";

const requestTimeoutMs = 20_000;

const isLoopback = ({ protocol, hostname }: URL) =>
  protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(hostname);

export const isTrusted = (value: string) => {
  if (!URL.canParse(value)) return false;

  const url = new URL(value);

  return (
    url.username === "" && url.password === "" && (url.protocol === "https:" || isLoopback(url))
  );
};

export const digest = (content: Buffer) => createHash("sha256").update(content).digest("hex");

export async function download(
  url: string,
  limit: number,
  signal: AbortSignal,
  timeoutMs = requestTimeoutMs,
): Promise<Buffer> {
  const response = await fetch(url, {
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });

  if (!response.ok || !response.body) throw new Error(`The catalog answered ${response.status}.`);

  const chunks: Uint8Array[] = [];
  let size = 0;

  for await (const chunk of response.body) {
    size += chunk.length;

    if (size > limit) throw new Error("The catalog sent more than Chef accepts.");
    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
}
