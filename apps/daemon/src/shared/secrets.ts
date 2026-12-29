import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { chmod, link, mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { log } from "evlog";

import { hasErrorCode } from "./errors";

export type SecretStoreBackend = "auto" | "keychain" | "file";

export interface KeychainEntry {
  getPassword(): Promise<string | null>;
  setPassword(password: string): Promise<void>;
}

export interface SecretStoreOptions {
  readonly directory: string;
  readonly backend: SecretStoreBackend;
  // SAFETY: a key is generated only while nothing is sealed, so a key that went missing never silently orphans saved secrets.
  readonly hasSealedSecrets: () => Promise<boolean>;
  readonly keychain?: (account: string) => Promise<KeychainEntry>;
}

// SAFETY: the key that sealed saved secrets can't be read; nothing is generated in its place, so the sealed values stay recoverable once it is back.
export class SecretKeyUnavailableError extends Error {}

// SAFETY: the envelope doesn't open with this key and context: a different key, another agent's value, or tampered data.
export class SecretUnreadableError extends Error {}

const keyLength = 32;
const ivLength = 12;
const tagLength = 16;
const envelopeVersion = "v1";
const keychainService = "Chef";
const keychainTimeout = 20_000;
const keyFileName = "secret.key";

// SAFETY: an unknown CHEF_SECRET_STORE falls back to auto rather than stopping the daemon.
export function secretStoreBackend(value: string | undefined): SecretStoreBackend {
  if (value === "keychain" || value === "file") return value;

  if (value !== undefined && value !== "" && value !== "auto")
    log.warn({ action: "secret_store_backend_unknown", backend: value, using: "auto" });

  return "auto";
}

export function sealSecret(key: Buffer, value: string, context: string): string {
  const iv = randomBytes(ivLength);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: tagLength });
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);

  return [
    envelopeVersion,
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

export function openSecret(key: Buffer, envelope: string, context: string): string {
  const [version, iv, tag, ciphertext, ...rest] = envelope.split(":");

  if (version !== envelopeVersion || ciphertext === undefined || rest.length > 0)
    throw new SecretUnreadableError("Unknown secret envelope.");

  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv!, "base64"), {
      authTagLength: tagLength,
    });

    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(tag!, "base64"));

    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretUnreadableError("The secret doesn't open with this key.");
  }
}

const decodeKey = (encoded: string, source: string): Buffer => {
  const key = Buffer.from(encoded.trim(), "base64");

  if (key.length !== keyLength)
    throw new SecretKeyUnavailableError(`The secret key in ${source} is malformed.`);

  return key;
};

// SAFETY: Linux falls back to the kernel keyutils store by default, which forgets keys at reboot; the key must live in the Secret Service or nowhere.
async function osKeychain(account: string): Promise<KeychainEntry> {
  const { AsyncEntry } = await import("@napi-rs/keyring");
  const entry = new AsyncEntry(keychainService, account, { linux: { store: "secret-service" } });

  return {
    getPassword: () => entry.getPassword(AbortSignal.timeout(keychainTimeout)),
    setPassword: (password) => entry.setPassword(password, AbortSignal.timeout(keychainTimeout)),
  };
}

// SAFETY: one master key seals every saved Pi provider credential and MCP server secret. It lives in the OS keychain when one is reachable, otherwise in a 0600 key file in the data directory; it is loaded on first use and a failed load is retried on the next one.
export class SecretStore {
  private loading: Promise<Buffer> | null = null;

  constructor(private readonly options: SecretStoreOptions) {}

  async seal(value: string, context: string): Promise<string> {
    return sealSecret(await this.key(), value, context);
  }

  async open(envelope: string, context: string): Promise<string> {
    return openSecret(await this.key(), envelope, context);
  }

  private key(): Promise<Buffer> {
    this.loading ??= this.load().catch((cause: unknown) => {
      this.loading = null;
      log.warn({
        action: "secret_store_key_unavailable",
        reason: cause instanceof Error ? cause.message : "unknown",
      });

      throw cause instanceof SecretKeyUnavailableError
        ? cause
        : new SecretKeyUnavailableError("Chef couldn't load its secret key.", { cause });
    });

    return this.loading;
  }

  private get keyFile(): string {
    return join(this.options.directory, keyFileName);
  }

  private get keychainAccount(): string {
    return `custom-agent-secrets:${this.options.directory}`;
  }

  private async load(): Promise<Buffer> {
    const { backend } = this.options;

    // SAFETY: once a key file exists it stays the key, so an auto store never switches keys because the keychain came and went.
    if (backend !== "keychain") {
      const saved = await this.readKeyFile();

      if (saved) return this.ready(saved, "file");
      if (backend === "file") return this.ready(await this.createKeyFile(), "file");
    }

    const keychain = await (this.options.keychain ?? osKeychain)(this.keychainAccount)
      .then(async (entry) => ({ entry, saved: await entry.getPassword() }))
      .catch((cause: unknown) => {
        log.warn({
          action: "secret_store_keychain_unavailable",
          reason: cause instanceof Error ? cause.message : "unknown",
        });

        return null;
      });

    if (keychain?.saved) return this.ready(decodeKey(keychain.saved, "the keychain"), "keychain");

    if (keychain) {
      await this.assertNothingSealed();
      const key = randomBytes(keyLength);
      await keychain.entry.setPassword(key.toString("base64"));
      const stored = await keychain.entry.getPassword();

      if (stored !== key.toString("base64"))
        throw new SecretKeyUnavailableError("The keychain didn't keep Chef's secret key.");

      return this.ready(key, "keychain");
    }

    if (backend === "keychain")
      throw new SecretKeyUnavailableError(
        "CHEF_SECRET_STORE=keychain, but the OS keychain isn't reachable.",
      );

    return this.ready(await this.createKeyFile(), "file");
  }

  private ready(key: Buffer, backend: "keychain" | "file"): Buffer {
    log.info({
      action: "secret_store_ready",
      backend,
      location: backend === "file" ? this.keyFile : `${keychainService}/${this.keychainAccount}`,
    });

    return key;
  }

  private async assertNothingSealed(): Promise<void> {
    if (await this.options.hasSealedSecrets())
      throw new SecretKeyUnavailableError(
        "Saved provider credentials, MCP server secrets or agent credentials were sealed with a key Chef can't reach now.",
      );
  }

  private async readKeyFile(): Promise<Buffer | null> {
    const encoded = await readFile(this.keyFile, "utf8").catch((cause: unknown) =>
      hasErrorCode(cause, "ENOENT") ? null : Promise.reject(cause),
    );

    if (encoded === null) return null;

    if (((await stat(this.keyFile)).mode & 0o077) !== 0) {
      await chmod(this.keyFile, 0o600);
      log.warn({ action: "secret_store_key_file_permissions_fixed", location: this.keyFile });
    }

    return decodeKey(encoded, this.keyFile);
  }

  // SAFETY: the key is written to a private temporary file and linked into place, so no reader ever sees a partial key and a concurrent creator keeps the first one.
  private async createKeyFile(): Promise<Buffer> {
    await this.assertNothingSealed();
    await mkdir(this.options.directory, { recursive: true, mode: 0o700 });
    const temporary = join(this.options.directory, `.${keyFileName}.${randomUUID()}`);
    await writeFile(temporary, `${randomBytes(keyLength).toString("base64")}\n`, {
      flag: "wx",
      mode: 0o600,
    });

    try {
      await link(temporary, this.keyFile).catch((cause: unknown) =>
        hasErrorCode(cause, "EEXIST") ? undefined : Promise.reject(cause),
      );
    } finally {
      await unlink(temporary);
    }

    const key = await this.readKeyFile();

    if (!key) throw new SecretKeyUnavailableError(`Chef couldn't create ${this.keyFile}.`);

    return key;
  }
}
