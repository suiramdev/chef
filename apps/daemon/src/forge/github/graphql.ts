import { Effect, Option, Schema } from "effect";

import { attempt, hasErrorCode, isSystemError } from "../../shared/errors";
import { limitedProcess } from "../../shared/processes";
import { execute } from "../cli-tools";

const GraphQLErrors = Schema.fromJsonString(
  Schema.Struct({
    errors: Schema.Array(
      Schema.Struct({
        type: Schema.optional(Schema.String),
        message: Schema.optional(Schema.String),
      }),
    ),
  }),
);

const CommandOutput = Schema.Struct({
  stdout: Schema.optional(Schema.String),
  stderr: Schema.optional(Schema.String),
});

// SAFETY: background lookups share the forge pool; user-triggered pull request actions pass pooled: false so they never wait behind slow lookups for a slot.
export const graphql = (
  hostname: string,
  fields: ReadonlyArray<string>,
  { pooled = true }: { pooled?: boolean } = {},
) => {
  const run = () =>
    execute("gh", ["api", "graphql", "--hostname", hostname, ...fields.flatMap((f) => ["-f", f])], {
      encoding: "utf8",
      timeout: 20000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" },
    });

  return attempt(() => (pooled ? limitedProcess("forge", run) : run())).pipe(
    Effect.map(({ stdout }) => stdout),
  );
};

export function commandFailure(cause: unknown) {
  const output = Schema.decodeUnknownOption(CommandOutput)(cause).pipe(
    Option.getOrElse(() => ({ stdout: undefined, stderr: undefined })),
  );

  const errors = Schema.decodeUnknownOption(GraphQLErrors)(output.stdout ?? "").pipe(
    Option.match({ onNone: () => [], onSome: ({ errors }) => errors }),
  );

  return { output, errors };
}

export function failureKind(
  cause: unknown,
): "missing-cli" | "sign-in" | "not-found" | "exists" | "failed" {
  const { output, errors } = commandFailure(cause);

  if (hasErrorCode(cause, "ENOENT")) return "missing-cli";
  if ((isSystemError(cause) && cause.code === 4) || /HTTP 401/.test(output.stderr ?? ""))
    return "sign-in";

  if (errors.some((error) => error.type === "NOT_FOUND")) return "not-found";

  return errors.some((error) => /pull request already exists/i.test(error.message ?? ""))
    ? "exists"
    : "failed";
}
