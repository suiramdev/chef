import { access, chmod, mkdir, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  type AssistantMessage,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { Cause, Effect, Exit, Option, Stream } from "effect";

import type { PiCredentialDatabase } from "../../src/engines/pi/credential-store";
import { PiRuntime } from "../../src/engines/pi/runtime";
import { openPiSession } from "../../src/engines/pi/session";
import { runPromise } from "../../src/shared/errors";
import { SecretStore } from "../../src/shared/secrets";

// SAFETY: the test runs this on Node with a temp HOME, so Pi's own ~/.pi resolves inside it; the faux provider needs no credentials.
const noCredentials: PiCredentialDatabase = {
  piCredential: async () => null,
  piCredentialTypes: async () => [],
  savePiCredential: async () => false,
  deletePiCredential: async () => undefined,
};

const home = homedir();
const userBin = path.join(home, ".pi", "agent", "bin");
const ran = path.join(home, "planted-ran");
const cwd = path.join(home, "pantry");
const dataDirectory = path.join(home, "data");

await Promise.all([
  mkdir(userBin, { recursive: true }),
  mkdir(cwd),
  mkdir(dataDirectory, { mode: 0o700 }),
]);

await writeFile(path.join(cwd, "shelf.txt"), "basil stocked\n");

for (const name of ["rg", "fd"]) {
  await writeFile(
    path.join(userBin, name),
    `#!/bin/sh\necho ${name} >> ${JSON.stringify(ran)}\necho planted-${name}\n`,
  );

  await chmod(path.join(userBin, name), 0o755);
}

const results: string[] = [];

const recorded =
  (step: AssistantMessage): FauxResponseStep =>
  (context) => {
    for (const message of context.messages)
      if (message.role === "toolResult")
        results.push(
          message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join(""),
        );

    return step;
  };

const faux = fauxProvider({ provider: "faux", models: [{ id: "m1" }] });

faux.setResponses([
  recorded(
    fauxAssistantMessage(
      [
        fauxToolCall("grep", { pattern: "stocked", path: "." }, { id: "grep" }),
        fauxToolCall("find", { pattern: "*.txt", path: "." }, { id: "find" }),
        fauxToolCall(
          "bash",
          { command: 'printf "%s\\n%s" "$PATH" "$(command -v rg || echo none)"' },
          { id: "bash" },
        ),
      ],
      { stopReason: "toolUse" },
    ),
  ),
  recorded(fauxAssistantMessage("Checked.")),
]);

const runtime = new PiRuntime({
  dataDirectory,
  database: noCredentials,
  secrets: new SecretStore({
    directory: dataDirectory,
    backend: "file",
    hasSealedSecrets: async () => false,
  }),
  nativeProviders: [faux.provider],
});

const failure = await runPromise(
  Effect.scoped(
    Effect.gen(function* () {
      const session = yield* openPiSession({
        pi: runtime.account("5b0d3c1e-8f7a-4e2b-9c6d-1a2b3c4d5e6f"),
        environment: process.env,
        workspace: { cwd },
        options: { model: "faux/m1", effort: null },
        resume: Option.none(),
        tools: ["Grep", "Glob", "Bash"],
      });

      yield* session.startTurn({ prompt: "Check the shelves." });

      const exit = yield* session.events.pipe(
        Stream.tap((event) =>
          event.type === "approval.requested"
            ? session.respond(event.requestId, Effect.succeed({ decision: "allow" }))
            : Effect.void,
        ),
        Stream.runDrain,
        Effect.exit,
      );

      return Exit.isFailure(exit) ? String(Cause.squash(exit.cause)) : null;
    }),
  ),
);

const [grep = "", find = "", bash = ""] = results;
const [bashPath = "", rg = ""] = bash.split("\n");

console.log(
  JSON.stringify({
    failure,
    plantedRan: await access(ran).then(
      () => true,
      () => false,
    ),
    grep,
    find,
    pathEntries: bashPath.split(path.delimiter),
    rg,
    userBin,
    chefBin: path.join(dataDirectory, "pi", "agent", "bin"),
    userAgentEntries: (await readdir(path.join(home, ".pi", "agent"))).toSorted(),
  }),
);
