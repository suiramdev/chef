import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import path from "node:path";

import type { Command, Reply } from "@chef/protocol";
import { expect } from "@playwright/test";
import { Schema } from "effect";
import WebSocket from "ws";

import { piFixtureModelId, writeFixtureModels } from "./pi-fixture";
import type { PiModelServer } from "./pi-model-server";

const daemonEntry = path.resolve(process.cwd(), "../daemon/dist/index.js");
const nodeExecutable = process.env.CHEF_NODE_EXECUTABLE || "node";

export async function freePort(): Promise<number> {
  const server = createServer();

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
    server.address(),
  );

  server.close();
  await once(server, "close");

  return port;
}

export type Server = {
  readonly port: number;
  readonly socket: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  request(command: Command): Promise<Reply>;
  pair(): Promise<{ code: string; link: string; url: string }>;
  running(): boolean;
};

function serverEnvironment(directory: string, socket: string): Record<string, string> {
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env))
    if (
      value !== undefined &&
      !/^(ANTHROPIC_|AWS_|GOOGLE_|GCLOUD_|CLOUDSDK_|AZURE_|OPENAI_)|(_API_KEY|_AUTH_TOKEN|_OAUTH_TOKEN|_ACCESS_TOKEN)$|^(GH_TOKEN|GITHUB_TOKEN|NODE_OPTIONS|ELECTRON_RUN_AS_NODE)$/i.test(
        key,
      )
    )
      env[key] = value;

  return {
    ...env,
    CHEF_CONNECTOR_CATALOG_URL: "http://127.0.0.1:9/catalog.json",
    CHEF_MARKETPLACE_URL: "http://127.0.0.1:9/marketplace.json",
    CHEF_SECRET_STORE: "file",
    CHEF_DAEMON_SOCKET: socket,
    HOME: path.join(directory, "home"),
    XDG_CONFIG_HOME: path.join(directory, "config"),
    XDG_DATA_HOME: path.join(directory, "share"),
    GH_CONFIG_DIR: path.join(directory, "gh"),
  };
}

export async function standaloneServer(
  directory: string,
  pi: PiModelServer,
  environment: Record<string, string> = {},
): Promise<Server> {
  const dataDirectory = path.join(directory, "data");
  const socketName = `chef-e2e-${randomBytes(6).toString("hex")}.sock`;
  const socket =
    process.platform === "win32" ? `\\\\.\\pipe\\${socketName}` : path.join("/tmp", socketName);

  const port = await freePort();
  const env = { ...serverEnvironment(directory, socket), ...environment };
  let child: ChildProcess | undefined;

  await mkdir(dataDirectory, { recursive: true });
  await writeFixtureModels(pi, dataDirectory);

  const request = async (command: Command): Promise<Reply> => {
    const client = new WebSocket("ws://localhost/", {
      createConnection: () => createConnection(socket),
    });

    const reply = new Promise<Reply>((resolve) =>
      client.on("message", (data) => {
        const message = JSON.parse(String(data));

        if (message.id === "e2e") resolve(message);
      }),
    );

    const exchange = async () => {
      await once(client, "open");
      client.send(JSON.stringify({ id: "e2e", command }));

      return reply;
    };

    return exchange().finally(() => client.terminate());
  };

  const ready = () =>
    expect
      .poll(
        () =>
          request({ type: "snapshot" }).then(
            (reply) => reply.type,
            () => "unreachable",
          ),
        { timeout: 30_000 },
      )
      .toBe("snapshot");

  return {
    port,
    socket,
    running: () => child !== undefined && child.exitCode === null && child.signalCode === null,
    start: async () => {
      child = spawn(
        nodeExecutable,
        [
          daemonEntry,
          "serve",
          "--data-dir",
          dataDirectory,
          "--projects-dir",
          path.join(directory, "projects"),
          "--listen",
          `127.0.0.1:${port}`,
        ],
        { env, stdio: "ignore" },
      );

      await ready();
    },
    stop: async () => {
      const running = child;

      if (!running || running.exitCode !== null || running.signalCode !== null) return;
      const exited = once(running, "exit");

      running.kill("SIGTERM");
      await exited;

      if (process.platform !== "win32") await rm(socket, { force: true });
    },
    request,
    pair: async () => {
      const pairing = spawn(
        nodeExecutable,
        [daemonEntry, "pair", "--data-dir", dataDirectory, "--json"],
        {
          env,
          stdio: ["ignore", "pipe", "inherit"],
        },
      );

      let output = "";

      pairing.stdout?.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });

      const [code] = await once(pairing, "exit");

      expect(code).toBe(0);

      return Schema.decodeUnknownSync(
        Schema.Struct({ code: Schema.String, link: Schema.String, url: Schema.String }),
      )(JSON.parse(output));
    },
  };
}

export async function createRepository(directory: string, name: string): Promise<string> {
  const repository = path.join(directory, name.toLowerCase());
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Chef test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "init.defaultBranch=main",
        ...args,
      ],
      { cwd: repository, env: { ...process.env, HOME: directory } },
    );

  await mkdir(repository, { recursive: true });
  git("init");
  await writeFile(path.join(repository, "README.md"), `# ${name}\n`);
  git("add", "README.md");
  git("commit", "-m", `Start ${name}`);

  return repository;
}

export async function remoteProject(
  server: Server,
  directory: string,
  name: string,
): Promise<string> {
  const created = await server.request({
    type: "create-project",
    name,
    sources: [{ type: "local", path: await createRepository(directory, name) }],
  });

  if (created.type !== "project-created")
    throw new Error(`Expected a project: ${JSON.stringify(created)}`);

  return created.projectId;
}

export async function startRemoteMission(
  server: Server,
  name: string,
  prompt: string,
  projectId: string | null = null,
) {
  const snapshot = await server.request({ type: "snapshot" });

  if (snapshot.type !== "snapshot") throw new Error(`Expected a snapshot: ${snapshot.type}`);
  const account = snapshot.snapshot.agentAccounts.find((item) => item.harnessId === "pi");

  if (!account) throw new Error("Expected the server's Pi account");

  const started = await server.request({
    type: "start-mission",
    projectId,
    agentAccountId: account.id,
    mode: "worktree",
    prompt,
    context: { mentions: [], attachmentIds: [] },
    model: piFixtureModelId,
    effort: null,
    approvalMode: "auto",
  });

  if (started.type !== "mission-started")
    throw new Error(`Expected a mission: ${JSON.stringify(started)}`);

  await expect
    .poll(async () => {
      const reply = await server.request({ type: "snapshot" });

      return reply.type === "snapshot"
        ? reply.snapshot.activity.some((entry) => entry.missionId === started.missionId)
        : true;
    })
    .toBe(false);

  await expect
    .poll(async () => {
      const reply = await server.request({ type: "snapshot" });

      return reply.type === "snapshot"
        ? reply.snapshot.missions.find((mission) => mission.id === started.missionId)?.name
        : undefined;
    })
    .toBe("Fixture conversation");

  const renamed = await server.request({
    type: "rename-mission",
    missionId: started.missionId,
    name,
  });

  expect(renamed.type).toBe("snapshot");

  return started.missionId;
}
