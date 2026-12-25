import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import type { ProviderConfig } from "@earendil-works/pi-coding-agent";
import { Effect, Result, Schema } from "effect";

import { attempt, runPromise } from "../../../shared/errors";
import {
  AntigravityError,
  callAntigravity,
  clientId,
  clientSecret,
  signInAgain,
  userAgent,
} from "./client";

type OAuth = NonNullable<ProviderConfig["oauth"]>;

type Credentials = Awaited<ReturnType<OAuth["login"]>>;

type Callbacks = Parameters<OAuth["login"]>[0];

const callbackPort = 51_121;
const callbackPath = "/oauth-callback";
const redirectUri = `http://localhost:${callbackPort}${callbackPath}`;
const requestTimeoutMs = 30_000;
const setupAttempts = 10;
const setupDelayMs = 5000;

const scopes = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/cclog",
  "https://www.googleapis.com/auth/experimentsandconfigs",
];

const Tokens = Schema.Struct({
  access_token: Schema.NonEmptyString,
  refresh_token: Schema.optional(Schema.NonEmptyString),
  expires_in: Schema.Finite,
});

const Project = Schema.optional(
  Schema.Union([Schema.String, Schema.Struct({ id: Schema.optional(Schema.String) })]),
);

const Account = Schema.Struct({
  cloudaicompanionProject: Project,
  allowedTiers: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.optional(Schema.String),
        isDefault: Schema.optional(Schema.Boolean),
      }),
    ),
  ),
});

const Setup = Schema.Struct({
  done: Schema.optional(Schema.Boolean),
  response: Schema.optional(Schema.Struct({ cloudaicompanionProject: Project })),
});

const RequestKey = Schema.fromJsonString(
  Schema.Struct({ token: Schema.NonEmptyString, project: Schema.NonEmptyString }),
);

const decodeJson = Schema.decodeUnknownSync(Schema.Json);

const decodeTokens = Schema.decodeUnknownSync(Tokens);

const decodeAccount = Schema.decodeUnknownSync(Account);

const decodeSetup = Schema.decodeUnknownSync(Setup);

const decodeRequestKey = Schema.decodeUnknownResult(RequestKey);

const isNamed = Schema.is(Schema.NonEmptyString);

function projectId(project: (typeof Account.Type)["cloudaicompanionProject"]): string | undefined {
  const id = Schema.is(Schema.String)(project) ? project : project?.id;

  return isNamed(id) ? id : undefined;
}

const metadata = JSON.stringify({ metadata: { ideType: "ANTIGRAVITY" } });

async function exchange(
  grant: Record<string, string>,
  signal: AbortSignal,
): Promise<typeof Tokens.Type> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": userAgent },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...grant }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]),
  });

  if (response.ok) return decodeTokens(await response.json());

  const refused = (await response.text()).includes("invalid_grant");

  throw new AntigravityError(
    refused ? signInAgain : `Google's sign-in service answered ${response.status}. Try again.`,
  );
}

async function ask(
  method: string,
  token: string,
  body: string,
  signal: AbortSignal,
): Promise<Schema.Json> {
  const response = await callAntigravity(
    method,
    token,
    body,
    AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]),
  );

  if (!response.ok)
    throw new AntigravityError(
      `Antigravity refused this account (${response.status}). Open Antigravity with it once, then try again.`,
    );

  return decodeJson(await response.json());
}

async function accountProject(token: string, signal: AbortSignal): Promise<string> {
  const account = decodeAccount(await ask("loadCodeAssist", token, metadata, signal));

  const existing = projectId(account.cloudaicompanionProject);

  if (existing) return existing;

  const tiers = account.allowedTiers ?? [];
  const tier = tiers.find(({ isDefault }) => isDefault) ?? tiers[0];
  const tierId = tier?.id ?? "free-tier";

  for (let attempt = 0; attempt < setupAttempts; attempt += 1) {
    if (attempt > 0) await sleep(setupDelayMs, undefined, { signal });

    const { done, response } = decodeSetup(
      await ask("onboardUser", token, JSON.stringify({ tierId }), signal),
    );

    const created = projectId(response?.cloudaicompanionProject);

    if (done && created) return created;
    if (done) break;
  }

  throw new AntigravityError(
    "Google hasn't set this account up for Antigravity. Open Antigravity with it once, then try again.",
  );
}

function codeFrom(address: string, state: string): string {
  const url = URL.canParse(address.trim()) ? new URL(address.trim()) : undefined;
  const code = url?.searchParams.get("code");

  if (!code || url?.searchParams.get("state") !== state)
    throw new AntigravityError("That address isn't from this sign-in. Start again.");

  return code;
}

interface Callback {
  readonly address: Promise<string>;
  readonly close: () => void;
}

function listenForCallback(): Callback {
  const { promise, resolve } = Promise.withResolvers<string>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", redirectUri);

    if (url.pathname !== callbackPath) {
      response.writeHead(404).end();

      return;
    }

    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    response.end("You can close this page and go back to Chef.");
    resolve(url.href);
  });

  server.on("error", () => undefined);
  server.listen(callbackPort, "localhost");

  return {
    address: promise,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

function abandoned(signal: AbortSignal): Promise<never> {
  const { promise, reject } = Promise.withResolvers<never>();
  const stop = () => reject(new AntigravityError("Sign-in was cancelled."));

  if (signal.aborted) stop();
  else signal.addEventListener("abort", stop, { once: true });

  return promise;
}

export async function login(callbacks: Callbacks): Promise<Credentials> {
  const signal = callbacks.signal ?? new AbortController().signal;
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(32).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");

  url.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: scopes.join(" "),
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state,
    access_type: "offline",
    prompt: "consent",
  }).toString();

  const tokens = await runPromise(
    Effect.acquireUseRelease(
      Effect.sync(listenForCallback),
      (callback) =>
        attempt(async () => {
          callbacks.onAuth({
            url: url.href,
            instructions:
              "Google doesn't allow this sign-in outside its own apps and may suspend your Antigravity access. If the last page doesn't load, copy its full address and paste it here.",
          });

          const address = await Promise.race([
            callback.address,
            callbacks.onPrompt({ message: "Paste the address of the last page" }),
            abandoned(signal),
          ]);

          return exchange(
            {
              grant_type: "authorization_code",
              code: codeFrom(address, state),
              redirect_uri: redirectUri,
              code_verifier: verifier,
            },
            signal,
          );
        }),
      (callback) => Effect.sync(callback.close),
    ),
  );

  if (!tokens.refresh_token)
    throw new AntigravityError("Google didn't return a lasting sign-in. Try again.");

  return {
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires: Date.now() + tokens.expires_in * 1000,
    project: await accountProject(tokens.access_token, signal),
  };
}

export async function refresh(credentials: Credentials, signal: AbortSignal): Promise<Credentials> {
  const tokens = await exchange(
    { grant_type: "refresh_token", refresh_token: credentials.refresh },
    signal,
  );

  return {
    ...credentials,
    access: tokens.access_token,
    refresh: tokens.refresh_token ?? credentials.refresh,
    expires: Date.now() + tokens.expires_in * 1000,
  };
}

export const requestKey = ({ access, project }: Credentials): string =>
  JSON.stringify({ token: access, project });

export function readRequestKey(key: string | undefined) {
  const decoded = decodeRequestKey(key);

  if (Result.isFailure(decoded)) throw new AntigravityError(signInAgain);

  return decoded.success;
}
