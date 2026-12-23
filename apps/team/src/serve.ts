import { once } from "node:events";
import { chmod, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

import { log } from "evlog";

import { requestListener } from "./http";
import type { TeamConfig } from "./options";
import { newSetupCode } from "./secrets";
import { SigningKey } from "./signing-key";
import { openStore, type Store } from "./store";
import { TeamHost } from "./team-host";

async function openTeam(dataDir: string): Promise<{ store: Store; key: SigningKey }> {
  process.umask(0o077);
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await chmod(dataDir, 0o700);

  const store = await openStore(join(dataDir, "team.sqlite"));

  try {
    const known = await store.team();
    const key = await SigningKey.open(dataDir, known?.publicKey ?? null);

    if (!known) await store.createTeam(key.publicKey);

    return { store, key };
  } catch (cause) {
    await store.close();

    throw cause;
  }
}

async function freshSetupCode(store: Store): Promise<string | null> {
  const code = newSetupCode();

  return (await store.replaceSetupCode(code)) ? code : null;
}

export async function printSetupCode(config: TeamConfig): Promise<number> {
  const { store } = await openTeam(config.dataDir);
  const code = await freshSetupCode(store).finally(() => store.close());

  if (code === null) {
    console.error("This team is already set up. Its admins invite people from Settings > Team.");

    return 1;
  }

  console.log(code);

  return 0;
}

export async function serve(config: TeamConfig): Promise<void> {
  const { store, key } = await openTeam(config.dataDir);
  const host = new TeamHost(store, key, config.github);
  const server = createServer(requestListener(host, config.trustProxy));

  const { promise: stopped, resolve: stop } = Promise.withResolvers<void>();

  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);

  server.requestTimeout = 30_000;
  server.listen(config.listen.port, config.listen.host);

  try {
    await once(server, "listening");
  } catch (cause) {
    await store.close();

    throw cause;
  }

  const address = config.url ?? `http://${config.listen.host}:${config.listen.port}`;
  const code = await freshSetupCode(store);

  console.log(
    [
      "Chef team host ready",
      `  data directory: ${config.dataDir}`,
      `  listen:         ${config.listen.host}:${config.listen.port}`,
      `  address:        ${address}`,
      `  GitHub sign-in: ${config.github ? "on" : "off"}`,
      ...(code === null
        ? []
        : [
            "",
            `Setup code: ${code}`,
            "In Chef, open Settings > Team > Join a team, then enter the address and this code to become the team's admin.",
          ]),
    ].join("\n"),
  );

  log.info({ action: "team_host_ready", github: config.github !== null, setup: code !== null });

  await stopped;

  const closed = once(server, "close");

  server.close();
  server.closeIdleConnections();
  const force = setTimeout(() => server.closeAllConnections(), 5_000);

  await closed;
  clearTimeout(force);
  await store.close();
}
