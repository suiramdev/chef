import { initLogger } from "evlog";

import { doctor } from "./cli/doctor";
import { parseCli, resolveConfig, usage, UsageError, withEnvFile } from "./cli/options";
import { startDaemon } from "./cli/serve";
import { installService, ServiceError, uninstallService } from "./cli/service";
import { printStatus } from "./cli/status";
import { RemoteListenerConfigError, remoteAuthConfig } from "./remote/auth-config";
import { reportError } from "./server/report-error";
import { runPromise } from "./shared/errors";

async function main(argv: ReadonlyArray<string>): Promise<number | undefined> {
  const options = parseCli(argv);

  if (options.command === "help") {
    console.log(usage);

    return 0;
  }

  const environment = withEnvFile(options.envFile, process.env);
  Object.assign(process.env, environment);
  const config = () => resolveConfig(options, environment);

  switch (options.command) {
    case "serve":
      remoteAuthConfig(environment);
      initLogger({ env: { service: "chef-daemon" }, pretty: process.stdout.isTTY === true });

      return runPromise(startDaemon(config())).then(
        () => undefined,
        (cause: unknown) => {
          reportError("daemon_startup_failed", cause);

          return 1;
        },
      );
    case "status":
      return printStatus(config().socketPath, options.json);
    case "doctor":
      return doctor(config(), environment);
    case "install-service":
      config();

      return installService(options, environment);
    case "uninstall-service":
      return uninstallService(environment);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== undefined) process.exitCode = code;
  },
  (cause: unknown) => {
    const expected =
      cause instanceof UsageError ||
      cause instanceof RemoteListenerConfigError ||
      cause instanceof ServiceError;

    console.error(expected ? `chef-daemon: ${cause.message}` : cause);

    if (cause instanceof UsageError) console.error(`\n${usage}`);
    process.exitCode = cause instanceof UsageError ? 2 : 1;
  },
);
