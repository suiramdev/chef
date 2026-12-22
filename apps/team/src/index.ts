import { initLogger } from "evlog";

import { parseInvocation, usage, UsageError } from "./options";
import { printSetupCode, serve } from "./serve";
import { SigningKeyError } from "./signing-key";

async function main(argv: ReadonlyArray<string>): Promise<number> {
  const invocation = parseInvocation(argv, process.env);

  if (invocation.command === "help") {
    console.log(usage);

    return 0;
  }

  if (invocation.command === "setup-code") return printSetupCode(invocation.config);

  initLogger({ env: { service: "chef-team" }, pretty: process.stdout.isTTY === true });
  await serve(invocation.config);

  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (cause: unknown) => {
    const expected = cause instanceof UsageError || cause instanceof SigningKeyError;

    console.error(expected ? `chef-team: ${cause.message}` : cause);

    if (cause instanceof UsageError) console.error(`\n${usage}`);
    process.exitCode = cause instanceof UsageError ? 2 : 1;
  },
);
