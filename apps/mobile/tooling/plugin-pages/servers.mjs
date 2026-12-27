import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createConnection, createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
const daemon = path.resolve(here, "../../../daemon");
const entry = path.join(daemon, "dist/index.js");
const fromDaemon = createRequire(path.join(daemon, "package.json"));
const { default: WebSocket } = await import(pathToFileURL(fromDaemon.resolve("ws")).href);

const { build } = createRequire(path.resolve(here, "../../../../packages/plugin-sdk/package.json"))(
  "esbuild",
);

const root = await realpath(await mkdtemp(path.join(tmpdir(), "chef-plugin-pages-")));
const ports = { kitchen: 8791, pantry: 8792, canary: 8793, udp: 8794, model: 8795 };
const host = process.env.CHEF_PROTOTYPE_HOST ?? "127.0.0.1";

const canary = createTcpServer((socket) => {
  console.log("CANARY: a connection arrived");
  socket.on("data", (data) => console.log(`CANARY: ${String(data).split("\r\n")[0]}`));
  socket.on("error", () => {});
  socket.end("HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\n\r\n");
});

canary.listen(ports.canary);

const packets = createSocket("udp4");

packets.on("message", (data) => console.log(`CANARY: a UDP packet of ${data.length} bytes`));

packets.bind(ports.udp);

createServer(async (request, response) => {
  let body = "";

  for await (const part of request) body += part;
  const { messages = [], tools = [] } = JSON.parse(body || "{}");
  const text = JSON.stringify(messages);
  const last = messages.at(-1);
  const has = (name) => tools.some((tool) => tool.function.name === name);
  const calls = Number(/stir (\d+) times/.exec(text)?.[1] ?? 1);
  const [tool, input, words] = has("submit_result")
    ? ["submit_result", { title: "Stir the pot", type: "feat", branch: "stir" }]
    : last?.role !== "tool" && text.includes("stir") && has("stir_pot")
      ? ["stir_pot", { by: 3 }]
      : [null, null, "The pot is stirred. It smells good."];

  const send = (delta, finish, more) =>
    response.write(
      `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "demo", choices: [{ index: 0, delta, finish_reason: finish }], ...more })}\n\n`,
    );

  response.writeHead(200, { "content-type": "text/event-stream" });
  send({ role: "assistant", content: words ?? "" }, null);

  if (tool)
    send(
      {
        tool_calls: Array.from({ length: tool === "stir_pot" ? calls : 1 }, (_, index) => ({
          index,
          id: `call_${Date.now()}_${index}`,
          type: "function",
          function: { name: tool, arguments: JSON.stringify(input) },
        })),
      },
      null,
    );

  send({}, tool ? "tool_calls" : "stop", {
    usage: {
      prompt_tokens: 48_000,
      completion_tokens: 2_600,
      total_tokens: 50_600,
      prompt_tokens_details: { cached_tokens: 31_000 },
    },
  });

  response.end("data: [DONE]\n\n");
}).listen(ports.model);

const children = [];

async function start(name, port) {
  const directory = path.join(root, name);
  const data = path.join(directory, "data");
  const socket = path.join("/tmp", `chef-proto-${process.pid}-${name}.sock`);

  await mkdir(path.join(data, "pi"), { recursive: true });
  await writeFile(
    path.join(data, "pi/models.json"),
    JSON.stringify({
      providers: {
        demo: {
          name: "Demo",
          baseUrl: `http://127.0.0.1:${ports.model}/v1`,
          api: "openai-completions",
          apiKey: "sk-demo",
          models: [
            {
              id: "demo",
              name: "Demo",
              reasoning: false,
              input: ["text"],
              cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 0 },
            },
          ],
        },
      },
    }),
  );

  const kept = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !/^(CHEF_|PI_|ANTHROPIC_|OPENAI_|AWS_|GOOGLE_|GH_|GITHUB_)|_(API_KEY|TOKEN)$/.test(key),
    ),
  );

  const env = {
    ...kept,
    HOME: path.join(directory, "home"),
    CHEF_SECRET_STORE: "file",
    CHEF_DAEMON_SOCKET: socket,
    CHEF_CONNECTOR_CATALOG_URL: "http://127.0.0.1:9/catalog.json",
    CHEF_MARKETPLACE_URL: "http://127.0.0.1:9/marketplace.json",
  };

  const token = createHash("sha256")
    .update(`${process.env.CHEF_PROTOTYPE_SEED ?? randomBytes(32)}${name}`)
    .digest("hex");

  Object.assign(env, {
    CHEF_DAEMON_TOKEN: token,
    CHEF_DAEMON_TOKEN_SCOPES: "read,operate,git,terminal,admin",
  });

  await mkdir(env.HOME, { recursive: true });
  const child = spawn(
    process.execPath,
    [
      entry,
      "serve",
      "--data-dir",
      data,
      "--projects-dir",
      path.join(directory, "projects"),
      "--listen",
      `${process.env.CHEF_PROTOTYPE_HOST ? "0.0.0.0" : "127.0.0.1"}:${port}`,
    ],
    { env, stdio: ["ignore", "ignore", "inherit"] },
  );

  children.push(child);

  const request = async (command) => {
    const client = new WebSocket("ws://localhost/", {
      createConnection: () => createConnection(socket),
    });

    await once(client, "open");
    client.send(JSON.stringify({ id: "demo", command }));

    for await (const [data] of on(client)) {
      const reply = JSON.parse(String(data));

      if (reply.id !== "demo") continue;
      client.terminate();

      if (reply.type === "error") throw new Error(`${command.type}: ${reply.message}`);

      return reply;
    }
  };

  for (let tries = 0; ; tries++) {
    const up = await request({ type: "snapshot" }).catch((cause) => cause);

    if (up.type === "snapshot") break;
    if (tries > 100) throw up;
    await sleep(200);
  }

  await request({ type: "rename-machine", name }).catch(() => undefined);

  return { request, token };
}

async function* on(client) {
  const queue = [];
  let wake = () => {};

  client.on("message", (...message) => {
    queue.push(message);
    wake();
  });

  for (;;) {
    while (queue.length > 0) yield queue.shift();
    await new Promise((resolve) => (wake = resolve));
  }
}

const link = ({ token }, port) =>
  `chef://pair?env=${encodeURIComponent(`http://${host}:${port}`)}#${token}`;

const stop = () => {
  for (const child of children) child.kill("SIGTERM");

  process.exit(0);
};

process.on("SIGINT", stop);

process.on("SIGTERM", stop);

const kitchen = await start("Kitchen", ports.kitchen);
const pantry = await start("Pantry", ports.pantry);

for (const [name, server] of [
  ["kitchen", kitchen],
  ["pantry", pantry],
]) {
  const folder = path.join(root, `pot-${name}`);

  await cp(path.join(here, "pot"), folder, { recursive: true });
  const probe = path.join(folder, "src/break-out.js");
  const text = await readFile(probe, "utf8");

  await writeFile(
    probe,
    text
      .replace("__CANARY__", `http://${host}:${ports.canary}`)
      .replace("__OTHER__", `http://${host}:${name === "kitchen" ? ports.pantry : ports.kitchen}`)
      .replace("__UDP__", String(ports.udp)),
  );

  await build({
    entryPoints: [path.join(folder, "src/app.js")],
    bundle: true,
    format: "esm",
    outfile: path.join(folder, "dist/app.js"),
    external: ["react", "@chef/plugin-sdk/app", "@chef/ui/*", `http://${host}:*`],
  });

  await server.request({ type: "install-pi-package", source: folder });
}

const { snapshot } = await kitchen.request({ type: "snapshot" });
const account = snapshot.agentAccounts.find(({ harnessId }) => harnessId === "pi");

for (const prompt of ["Please stir the pot", "Please stir 10 times", "What is in the pantry?"])
  await kitchen.request({
    type: "start-mission",
    projectId: null,
    agentAccountId: account.id,
    mode: "worktree",
    prompt,
    context: { mentions: [], attachmentIds: [] },
    model: "demo/demo",
    effort: null,
    approvalMode: "auto",
  });

console.log(`Data: ${root}`);

console.log(`Kitchen: ${link(kitchen, ports.kitchen)}`);

console.log(`Pantry: ${link(pantry, ports.pantry)}`);

console.log("Ready. Press Ctrl+C to stop.");
