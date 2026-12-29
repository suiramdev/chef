import type {
  DaemonSafeMode,
  MarketplaceCatalog,
  McpServer,
  PiExtensionCatalog,
  SkillCatalog,
} from "@chef/domain";
import type { Command, Reply } from "@chef/protocol";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { AppState, Linking } from "react-native";

import { environments, type EnvironmentView } from "../model/environments";
import { forget, useRemote, useSend } from "../model/remote";
import { toast } from "../ui/toast";

export type Section = "agents" | "skills" | "connectors" | "plugins";

export type Market = {
  readonly catalog: MarketplaceCatalog | undefined;
  readonly skills: SkillCatalog | undefined;
  readonly plugins: PiExtensionCatalog | undefined;
  readonly chefPlugins: boolean;
  readonly safeMode: DaemonSafeMode | null;
  readonly servers: ReadonlyArray<McpServer>;
  readonly error: string | null;
  readonly loading: boolean;
  readonly pending: string | null;
  readonly refresh: () => Promise<void>;
  readonly run: <Type extends Reply["type"]>(
    tag: string,
    command: Command,
    expected: Type,
    done?: string,
  ) => Promise<Extract<Reply, { type: Type }> | null>;
};

const slow = { timeoutMs: 60_000 };

export function useMarketplace(environment: EnvironmentView): Market {
  const { key, snapshot } = environment;
  const catalog = useRemote(key, { type: "marketplace" }, "marketplace", slow);
  const skills = useRemote(key, { type: "skill-catalog" }, "skill-catalog", slow);
  const plugins = useRemote(key, { type: "pi-extension-catalog" }, "pi-extension-catalog", slow);
  const chefPlugins = plugins.value?.catalog.plugins !== undefined;
  const state = useRemote(key, chefPlugins ? { type: "plugins" } : null, "plugins", slow);
  const { pending, send } = useSend(key);
  const reads = useRef([plugins, state]);
  reads.current = [plugins, state];

  useFocusEffect(
    useCallback(() => {
      const reread = (how: "refresh" | "reload") => {
        if (environments.connection(key)?.state === "connected")
          for (const read of reads.current) void read[how]();
      };

      reread("refresh");
      const stopPushes = environments.onPush(key, (push) => {
        if (push.type === "plugins-changed") reread("reload");
      });

      const foreground = AppState.addEventListener("change", (next) => {
        if (next === "active") reread("refresh");
      });

      return () => {
        stopPushes();
        foreground.remove();
      };
    }, [key]),
  );

  const refresh = async () => {
    forget(`${key} {"type":"list-skills"`);
    await Promise.all([catalog, skills, plugins, state].map((read) => read.reload()));
  };

  return {
    catalog: catalog.value?.catalog,
    skills: skills.value?.catalog,
    plugins: plugins.value?.catalog,
    chefPlugins,
    safeMode: state.value?.daemonSafeMode ?? null,
    servers: snapshot?.mcpServers ?? [],
    error: catalog.error ?? skills.error ?? plugins.error,
    loading: catalog.loading,
    pending,
    refresh,
    run: async (tag, command, expected, done) => {
      const reply = await send(command, expected, { tag, timeoutMs: 180_000 });

      if (!reply) {
        void plugins.reload();

        return null;
      }

      await refresh();

      if (done) toast(done);

      return reply;
    },
  };
}

export async function signInToConnector(key: string, name: string): Promise<void> {
  const reply = await environments.call(
    key,
    { type: "sign-in-mcp-server", name },
    "mcp-servers",
    60_000,
  );

  const status = reply.mcpServers.find((server) => server.name === name)?.status;

  if (status?.type === "signing-in" && status.url) await Linking.openURL(status.url);
}

export function serverState(server: McpServer | undefined): {
  readonly label: string;
  readonly tone: "good" | "warn" | "bad" | "neutral";
} | null {
  if (!server) return null;
  if (!server.enabled) return { label: "Off", tone: "neutral" };

  switch (server.status.type) {
    case "connected":
      return { label: "Connected", tone: "good" };
    case "sign-in-required":
      return { label: "Sign in", tone: "warn" };
    case "signing-in":
      return { label: "Signing in", tone: "warn" };
    case "failed":
      return { label: "Can’t connect", tone: "bad" };
    case "checking":
    case "unchecked":
      return { label: "Checking", tone: "neutral" };
  }
}
