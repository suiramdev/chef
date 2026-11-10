import { Match } from "effect";
import { log } from "evlog";

import { isSystemError } from "../shared/errors";

export function reportError(action: string, cause: unknown): void {
  const code = Match.value(cause).pipe(
    Match.when(isSystemError, (error) => String(error.code)),
    Match.when(Match.instanceOf(Error), (error) => error.name),
    Match.orElse(() => "unknown"),
  );

  log.error({ action, error: code });
}
