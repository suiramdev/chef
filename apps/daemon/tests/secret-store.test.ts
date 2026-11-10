/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { SealedSecret } from "@chef/domain";
import { Schema } from "effect";

import {
  type KeychainEntry,
  openSecret,
  sealSecret,
  SecretKeyUnavailableError,
  SecretStore,
  type SecretStoreOptions,
  SecretUnreadableError,
} from "../src/shared/secrets";

const isSealed = Schema.is(SealedSecret);

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "chef-secret-store-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

const store = (options: Partial<SecretStoreOptions> = {}) =>
  new SecretStore({
    directory,
    backend: "file",
    hasSealedSecrets: async () => false,
    ...options,
  });

// SAFETY: tests never reach the OS keychain; this stands in for it, and `reachable` toggles a locked or missing Secret Service.
function fakeKeychain() {
  const saved = new Map<string, string>();
  const keychain = {
    reachable: true,
    saved,
    open: async (account: string): Promise<KeychainEntry> => {
      if (!keychain.reachable) throw new Error("Platform failure: no Secret Service");

      return {
        getPassword: async () => saved.get(account) ?? null,
        setPassword: async (password) => void saved.set(account, password),
      };
    },
  };

  return keychain;
}

const flip = (envelope: string, part: 1 | 2 | 3) => {
  const parts = envelope.split(":");
  const bytes = Buffer.from(parts[part]!, "base64");
  bytes[0]! ^= 1;
  parts[part] = bytes.toString("base64");

  return parts.join(":");
};

test("a sealed value opens only with its key and context, and any tampering is detected", () => {
  const key = randomBytes(32);
  const envelope = sealSecret(key, "sk-live-0123456789", "custom-acp:agent:API_KEY");

  expect(isSealed(envelope)).toBe(true);
  expect(envelope).not.toContain("sk-live");
  expect(openSecret(key, envelope, "custom-acp:agent:API_KEY")).toBe("sk-live-0123456789");
  expect(sealSecret(key, "sk-live-0123456789", "custom-acp:agent:API_KEY")).not.toBe(envelope);
  expect(openSecret(key, sealSecret(key, "", "empty"), "empty")).toBe("");

  for (const tampered of [flip(envelope, 1), flip(envelope, 2), flip(envelope, 3)])
    expect(() => openSecret(key, tampered, "custom-acp:agent:API_KEY")).toThrow(
      SecretUnreadableError,
    );

  expect(() => openSecret(key, envelope, "custom-acp:other:API_KEY")).toThrow(
    SecretUnreadableError,
  );

  expect(() => openSecret(randomBytes(32), envelope, "custom-acp:agent:API_KEY")).toThrow(
    SecretUnreadableError,
  );

  expect(() => openSecret(key, `v2${envelope.slice(2)}`, "custom-acp:agent:API_KEY")).toThrow(
    SecretUnreadableError,
  );
});

test("the largest accepted env value still fits a sealed value", () => {
  const largest = "€".repeat(32768);
  const envelope = sealSecret(randomBytes(32), largest, "custom-acp:agent:LARGE");

  expect(isSealed(envelope)).toBe(true);
  expect(isSealed("sk-live-0123456789")).toBe(false);
});

test("the file backend creates a private key file once and reuses it after a restart", async () => {
  const envelope = await store().seal("s3cret", "context");
  const keyFile = path.join(directory, "secret.key");

  expect((await stat(keyFile)).mode & 0o777).toBe(0o600);
  expect(await readdir(directory)).toEqual(["secret.key"]);
  expect(await store().open(envelope, "context")).toBe("s3cret");

  await chmod(keyFile, 0o644);

  expect(await store().open(envelope, "context")).toBe("s3cret");
  expect((await stat(keyFile)).mode & 0o777).toBe(0o600);
});

test("concurrent first uses agree on one key", async () => {
  const shared = store();
  const envelopes = await Promise.all(
    Array.from({ length: 8 }, (_, index) => shared.seal(`value-${index}`, "context")),
  );

  const restarted = store();

  for (const [index, envelope] of envelopes.entries())
    expect(await restarted.open(envelope, "context")).toBe(`value-${index}`);
});

test("a malformed key file is reported and never replaced", async () => {
  const keyFile = path.join(directory, "secret.key");
  await writeFile(keyFile, "not a key\n", { mode: 0o600 });

  await expect(store().seal("s3cret", "context")).rejects.toThrow(SecretKeyUnavailableError);
  expect(await readFile(keyFile, "utf8")).toBe("not a key\n");
});

test("a missing key file is not regenerated while sealed values exist", async () => {
  await expect(
    store({ hasSealedSecrets: async () => true }).seal("s3cret", "context"),
  ).rejects.toThrow(SecretKeyUnavailableError);

  expect(await readdir(directory)).toEqual([]);
});

test("auto keeps the key in the keychain when it is reachable and writes no key file", async () => {
  const keychain = fakeKeychain();
  const auto = () => store({ backend: "auto", keychain: keychain.open });
  const envelope = await auto().seal("s3cret", "context");

  expect(keychain.saved.size).toBe(1);
  expect([...keychain.saved.keys()][0]).toContain(directory);
  expect(await readdir(directory)).toEqual([]);
  expect(await auto().open(envelope, "context")).toBe("s3cret");
});

test("auto falls back to a key file when no keychain is reachable", async () => {
  const keychain = fakeKeychain();
  keychain.reachable = false;
  const auto = () => store({ backend: "auto", keychain: keychain.open });
  const envelope = await auto().seal("s3cret", "context");

  expect((await stat(path.join(directory, "secret.key"))).mode & 0o777).toBe(0o600);

  // SAFETY: once a key file exists it stays the key, even when the keychain comes back.
  keychain.reachable = true;

  expect(await auto().open(envelope, "context")).toBe("s3cret");
  expect(keychain.saved.size).toBe(0);
});

test("a key kept in an unreachable keychain fails clearly, writes no other key and recovers when the keychain is back", async () => {
  const keychain = fakeKeychain();
  const sealed = { hasSealedSecrets: async () => true };
  const envelope = await store({ backend: "auto", keychain: keychain.open }).seal(
    "s3cret",
    "context",
  );

  keychain.reachable = false;
  const restarted = store({ backend: "auto", keychain: keychain.open, ...sealed });

  await expect(restarted.open(envelope, "context")).rejects.toThrow(SecretKeyUnavailableError);
  expect(await readdir(directory)).toEqual([]);

  keychain.reachable = true;

  expect(await restarted.open(envelope, "context")).toBe("s3cret");
});

test("the keychain backend never falls back to a key file", async () => {
  const keychain = fakeKeychain();
  keychain.reachable = false;

  await expect(
    store({ backend: "keychain", keychain: keychain.open }).seal("s3cret", "context"),
  ).rejects.toThrow(SecretKeyUnavailableError);

  expect(await readdir(directory)).toEqual([]);
});

test("an unexpected key failure is reported as an unavailable key", async () => {
  const keychain = fakeKeychain();
  const failing = store({
    backend: "keychain",
    keychain: async (account) => ({
      ...(await keychain.open(account)),
      setPassword: async () => {
        throw new Error("The user denied access");
      },
    }),
  });

  await expect(failing.seal("s3cret", "context")).rejects.toThrow(SecretKeyUnavailableError);
});
