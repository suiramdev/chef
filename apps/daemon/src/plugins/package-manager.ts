import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { Option, Schema } from "effect";
import { satisfies, valid } from "semver";

const execute = promisify(execFile);
const timeout = 10 * 60_000;
const maxBuffer = 20 * 1024 * 1024;

export const remoteSource = /^(npm:|git:|https?:\/\/|ssh:\/\/|git@)/;

type PackageSource =
  | { readonly type: "local"; readonly path: string }
  | { readonly type: "npm"; readonly name: string; readonly version: string | undefined }
  | {
      readonly type: "git";
      readonly url: string;
      readonly folder: string;
      readonly ref: string | undefined;
    };

const npmName = /^((?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*)(?:@(.+))?$/i;
const scpUrl = /^([^@/\s]+@)([^:/\s]+):(.+)$/;
const safePath = /^(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)+$/;

function splitRef(path: string): { readonly path: string; readonly ref: string | undefined } {
  const at = path.indexOf("@");

  return at < 0 ? { path, ref: undefined } : { path: path.slice(0, at), ref: path.slice(at + 1) };
}

export function parseSource(source: string): PackageSource {
  if (!remoteSource.test(source)) return { type: "local", path: source };

  if (source.startsWith("npm:")) {
    const [, name, version] = npmName.exec(source.slice(4)) ?? [];

    if (name === undefined) throw new Error("This isn't a valid npm package name.");

    return { type: "npm", name, version };
  }

  const address = source.replace(/^git:(?!\/\/)/, "");
  const scp = scpUrl.exec(address);
  const parsed =
    scp === null ? new URL(address.includes("://") ? address : `https://${address}`) : null;

  const host = scp?.[2] ?? parsed?.hostname ?? "";
  const { path, ref } = splitRef(scp?.[3] ?? parsed?.pathname.replace(/^\/+/, "") ?? "");
  const clean = path.replace(/\/+$/, "").replace(/\.git$/, "");

  if (!host || !safePath.test(clean) || ref?.startsWith("-"))
    throw new Error(
      "Enter the address of a Git repository, such as https://github.com/owner/name.",
    );

  if (parsed) parsed.pathname = `/${path}`;

  return {
    type: "git",
    url: parsed?.href ?? `${scp?.[1]}${host}:${path}`,
    folder: join(host, ...clean.split("/")),
    ref,
  };
}

export const isPinned = (source: string): boolean => {
  const parsed = parseSource(source);

  return (
    (parsed.type === "npm" && parsed.version !== undefined) ||
    (parsed.type === "git" && parsed.ref !== undefined)
  );
};

export const samePackage = (left: string, right: string): boolean => {
  const [one, other] = [parseSource(left), parseSource(right)];

  if (one.type === "npm") return other.type === "npm" && one.name === other.name;
  if (one.type === "git") return other.type === "git" && one.folder === other.folder;

  return other.type === "local" && one.path === other.path;
};

const decodeVersion = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ version: Schema.String })),
);

const decodeView = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
);

export class PackageManager {
  constructor(
    private readonly directory: string,
    private readonly options: { readonly scripts: boolean } = { scripts: true },
  ) {}

  root(source: string): string | undefined {
    const parsed = parseSource(source);
    const path = this.path(parsed);

    return existsSync(path) ? path : undefined;
  }

  async install(source: string): Promise<void> {
    const parsed = parseSource(source);

    if (parsed.type === "npm") return this.installNpm(parsed.name, parsed.version ?? "latest");
    if (parsed.type === "git") return this.installGit(parsed);
  }

  async update(source: string): Promise<void> {
    const parsed = parseSource(source);

    if (parsed.type === "npm" && valid(parsed.version)) return;

    return this.install(source);
  }

  async remove(source: string): Promise<void> {
    const parsed = parseSource(source);

    if (parsed.type === "npm" && existsSync(this.path(parsed)))
      await this.npm(["uninstall", parsed.name, "--prefix", this.npmRoot], this.npmRoot);

    if (parsed.type === "git") await rm(this.path(parsed), { recursive: true, force: true });
  }

  async updateAvailable(source: string): Promise<boolean> {
    const parsed = parseSource(source);
    const path = this.path(parsed);

    if (parsed.type === "local" || !existsSync(path)) return false;

    if (parsed.type === "npm") {
      if (valid(parsed.version)) return false;

      const installed = Option.getOrUndefined(
        decodeVersion(await readFile(join(path, "package.json"), "utf8")),
      )?.version;

      const view = decodeView(
        await this.npm(
          ["view", `${parsed.name}@${parsed.version ?? "latest"}`, "version", "--json"],
          this.directory,
        ),
      );

      const latest = typeof view === "string" ? view : view.at(-1);

      return (
        installed !== undefined && latest !== undefined && !satisfies(installed, `>=${latest}`)
      );
    }

    if (parsed.ref !== undefined) return false;

    const [head, remote] = await Promise.all([
      this.git(["rev-parse", "HEAD"], path),
      this.git(["ls-remote", "origin", "HEAD"], path),
    ]);

    return !remote.startsWith(head.trim());
  }

  private get npmRoot(): string {
    return join(this.directory, "npm");
  }

  private path(source: PackageSource): string {
    if (source.type === "local") return source.path;
    if (source.type === "npm") return join(this.npmRoot, "node_modules", source.name);

    return join(this.directory, "git", source.folder);
  }

  private async installNpm(name: string, version: string): Promise<void> {
    await mkdir(this.npmRoot, { recursive: true, mode: 0o700 });

    const manifest = join(this.npmRoot, "package.json");

    if (!existsSync(manifest))
      await writeFile(manifest, JSON.stringify({ name: "chef-plugins", private: true }));

    await this.npm(
      ["install", `${name}@${version}`, "--prefix", this.npmRoot, ...this.installOptions],
      this.npmRoot,
    );
  }

  private async installGit({
    url,
    folder,
    ref,
  }: Extract<PackageSource, { type: "git" }>): Promise<void> {
    const path = join(this.directory, "git", folder);

    if (existsSync(path)) {
      await this.git(["fetch", "--depth=1", "origin", ref ?? "HEAD"], path);
      await this.git(["reset", "--hard", "FETCH_HEAD"], path);
      await this.git(["clean", "-fdx"], path);

      return this.installDependencies(path);
    }

    await mkdir(dirname(path), { recursive: true, mode: 0o700 });

    const clone = async () => {
      await this.git(["clone", "--", url, path], this.directory);

      if (ref !== undefined) await this.git(["checkout", ref], path);
      await this.installDependencies(path);
    };

    await clone().catch(async (cause: unknown) => {
      await rm(path, { recursive: true, force: true });

      throw cause;
    });
  }

  private async installDependencies(path: string): Promise<void> {
    if (existsSync(join(path, "package.json")))
      await this.npm(["install", "--omit=dev", ...this.installOptions], path);
  }

  private get installOptions(): string[] {
    return [
      "--legacy-peer-deps",
      "--no-audit",
      "--no-fund",
      ...(this.options.scripts ? [] : ["--ignore-scripts"]),
    ];
  }

  private async git(args: readonly string[], cwd: string): Promise<string> {
    const { stdout } = await execute("git", [...args], {
      cwd,
      timeout,
      maxBuffer,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });

    return stdout;
  }

  private async npm(args: readonly string[], cwd: string): Promise<string> {
    await mkdir(cwd, { recursive: true, mode: 0o700 });

    const { stdout } = await execute(process.platform === "win32" ? "npm.cmd" : "npm", [...args], {
      cwd,
      timeout,
      maxBuffer,
      shell: process.platform === "win32",
    });

    return stdout;
  }
}
