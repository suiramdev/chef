import { tmpdir } from "node:os";

import { Effect, Option, Schema } from "effect";

import { attempt, hasErrorCode } from "../../shared/errors";
import { limitedProcess } from "../../shared/processes";
import { execute } from "../cli-tools";

export const CommandOutput = Schema.Struct({
  stdout: Schema.optional(Schema.String),
  stderr: Schema.optional(Schema.String),
});

type GlabRequest = {
  method?: "GET" | "POST" | "PUT";
  fields?: Readonly<Record<string, string>>;
  paginate?: boolean;
  pooled?: boolean;
};

// SAFETY: background lookups share the forge pool; user-triggered merge request actions pass pooled: false so they never wait behind slow lookups for a slot.
export const glabApi = (
  hostname: string,
  endpoint: string,
  { method = "GET", fields = {}, paginate = false, pooled = true }: GlabRequest = {},
) => {
  const run = () =>
    execute(
      "glab",
      [
        "api",
        "--hostname",
        hostname,
        "--method",
        method,
        ...(paginate ? ["--paginate", "--output", "ndjson"] : []),
        ...Object.entries(fields).flatMap(([key, value]) => ["--raw-field", `${key}=${value}`]),
        endpoint,
      ],
      {
        encoding: "utf8",
        timeout: method === "GET" ? 20000 : 60000,
        maxBuffer: 32 * 1024 * 1024,
        cwd: tmpdir(),
        env: { ...process.env, GLAB_CHECK_UPDATE: "false", GLAB_NO_PROMPT: "1", NO_COLOR: "1" },
      },
    );

  return attempt(() => (pooled ? limitedProcess("forge", run) : run())).pipe(
    Effect.map(({ stdout }) => stdout),
  );
};

export function parseGlabNdjson(stdout: string): ReadonlyArray<unknown> {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export const glabJson = <A, I>(
  schema: Schema.Codec<A, I>,
  hostname: string,
  endpoint: string,
  request?: GlabRequest,
) =>
  glabApi(hostname, endpoint, request).pipe(
    Effect.flatMap((stdout) =>
      request?.paginate
        ? Schema.decodeUnknownEffect(schema)(parseGlabNdjson(stdout))
        : Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(stdout),
    ),
  );

export function glabFailureKind(
  cause: unknown,
): "missing-cli" | "sign-in" | "not-found" | "failed" {
  if (hasErrorCode(cause, "ENOENT")) return "missing-cli";
  const output = Schema.decodeUnknownOption(CommandOutput)(cause).pipe(
    Option.getOrElse(() => ({ stdout: undefined, stderr: undefined })),
  );

  const text = `${output.stdout ?? ""}\n${output.stderr ?? ""}`;

  if (/\b401\b|unauthorized|no token found|not authenticated|glab auth login/i.test(text))
    return "sign-in";

  return /\b404\b|not found/i.test(text) ? "not-found" : "failed";
}
