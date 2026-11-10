import { createHash } from "node:crypto";

import { CommandScope, allCommandScopes } from "@chef/protocol";
import { Option, Schema } from "effect";

export const minimumTokenLength = 32;

export type RemoteAuthConfig = {
  readonly staticToken: {
    readonly digest: Buffer;
    readonly scopes: ReadonlyArray<CommandScope>;
  } | null;
  readonly allowedOrigins: ReadonlySet<string>;
};

export class RemoteListenerConfigError extends Error {
  override readonly name = "RemoteListenerConfigError";
}

const decodeScope = Schema.decodeUnknownOption(CommandScope);

export function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function parseListenAddress(value: string): { host: string; port: number } {
  const separator = value.lastIndexOf(":");
  const host = separator > 0 ? value.slice(0, separator).replace(/^\[(.*)\]$/, "$1") : "127.0.0.1";
  const port = Number(separator >= 0 ? value.slice(separator + 1) : value);

  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new RemoteListenerConfigError("CHEF_DAEMON_TCP must look like host:port");

  return { host, port };
}

function parseScopes(value: string | undefined): ReadonlyArray<CommandScope> {
  if (value === undefined || value.trim() === "") return ["read", "operate"];

  return value.split(",").map((entry) => {
    const scope = decodeScope(entry.trim());

    if (Option.isNone(scope))
      throw new RemoteListenerConfigError(
        `CHEF_DAEMON_TOKEN_SCOPES accepts ${allCommandScopes.join(", ")}`,
      );

    return scope.value;
  });
}

export function bootListenAddress(
  environment: NodeJS.ProcessEnv,
): { host: string; port: number } | null {
  const address = environment.CHEF_DAEMON_TCP?.trim();

  return address ? parseListenAddress(address) : null;
}

export function remoteAuthConfig(environment: NodeJS.ProcessEnv): RemoteAuthConfig {
  const token = environment.CHEF_DAEMON_TOKEN ?? "";

  if (token !== "" && token.length < minimumTokenLength)
    throw new RemoteListenerConfigError(
      `CHEF_DAEMON_TOKEN needs at least ${minimumTokenLength} characters`,
    );

  const origins = (environment.CHEF_DAEMON_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "");

  return {
    staticToken:
      token === ""
        ? null
        : { digest: digest(token), scopes: parseScopes(environment.CHEF_DAEMON_TOKEN_SCOPES) },
    allowedOrigins: new Set(origins),
  };
}
