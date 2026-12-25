export const clientId = "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";

export const clientSecret = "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";

export const endpoints = [
  "https://daily-cloudcode-pa.googleapis.com",
  "https://cloudcode-pa.googleapis.com",
] as const;

const cliVersion = "1.5.23";
const cliChangeList = "1035033525";

const system = process.platform === "win32" ? "windows" : process.platform;
const architecture = process.arch === "x64" ? "amd64" : process.arch;

export const userAgent = `antigravity/cli/${cliVersion} (aidev_client; os_type=${system}; arch=${architecture}; cl=${cliChangeList}; auth_method=consumer)`;

export class AntigravityError extends Error {}

export const signInAgain = "Sign in to Antigravity again in Settings › Models, then try again.";

const isUnavailable = (status: number): boolean => status === 404 || status >= 500;

export async function callAntigravity(
  method: string,
  token: string,
  body: string,
  signal: AbortSignal | null | undefined,
): Promise<Response> {
  const [daily, production] = endpoints;
  const send = (endpoint: string) =>
    fetch(`${endpoint}/v1internal:${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": userAgent,
      },
      body,
      signal,
    });

  const first = await send(daily);

  if (!isUnavailable(first.status)) return first;

  await first.body?.cancel();

  return send(production);
}
