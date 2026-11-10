/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { AgentAccount } from "@chef/domain";

import type { PiCredentialDatabase } from "../src/engines/pi/credential-store";
import { PiRuntime } from "../src/engines/pi/runtime";
import { EngineRegistry } from "../src/engines/registry";
import { SecretStore } from "../src/shared/secrets";

// SAFETY: opt-in with CHEF_MODELS_SMOKE=1 and a provider API key in the environment (e.g. OPENAI_API_KEY). Pi runs on a temp Chef data directory, so it never reads or writes ~/.pi; only model listing is exercised and no prompt is sent.
const enabled = process.env.CHEF_MODELS_SMOKE === "1";

const noCredentials: PiCredentialDatabase = {
  piCredential: async () => null,
  piCredentialTypes: async () => [],
  savePiCredential: async () => false,
  deletePiCredential: async () => undefined,
};

describe.skipIf(!enabled)("real engine model lists (CHEF_MODELS_SMOKE=1)", () => {
  test("Pi lists the models of the providers keyed in the environment", async () => {
    const dataDirectory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-models-")));

    try {
      const runtime = new PiRuntime({
        dataDirectory,
        database: noCredentials,
        secrets: new SecretStore({
          directory: dataDirectory,
          backend: "file",
          hasSealedSecrets: async () => false,
        }),
      });

      const driver = EngineRegistry.driver("pi");
      const account: AgentAccount = {
        id: crypto.randomUUID(),
        harnessId: "pi",
        name: driver.displayName,
      };

      const pi = runtime.account(account.id);
      const detected = await driver.accounts.detect();

      expect(detected.available, detected.message ?? undefined).toBe(true);

      const status = await driver.accounts.authStatus(account, detected, pi);
      const models = await driver.accounts.models({ pi, signal: new AbortController().signal });

      console.log(
        `pi: ${status.authentication}/${status.authKind} "${status.message}" models=${models?.models.length ?? "none"} first=${models?.models
          .slice(0, 3)
          .map((model) => model.id)
          .join(",")}`,
      );

      expect(status.authentication, status.message ?? undefined).toBe("ready");
      expect(models?.models.length).toBeGreaterThan(0);
    } finally {
      await rm(dataDirectory, { recursive: true, force: true });
    }
  }, 120_000);
});
