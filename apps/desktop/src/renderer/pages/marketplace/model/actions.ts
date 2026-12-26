import type {
  ConnectorUpdate,
  MarketplaceConnector,
  MarketplaceKind,
  MarketplacePlugin,
} from "@chef/domain";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { useMarketplaceStore } from "./store";

export const entryKey = (kind: MarketplaceKind | "plugin" | "connector", slug: string) =>
  `${kind}:${slug}`;

const report = (title: string) => (cause: unknown) => {
  toast.error(title, { description: userMessage(cause) });
};

export const installSkills = (kind: "skill" | "pack", slug: string) =>
  useMarketplaceStore
    .getState()
    .track(entryKey(kind, slug), () =>
      useMarketplaceStore.getState().change({ type: "install-marketplace-entry", kind, slug }),
    )
    .then(
      () => {
        toast.success(`Installed ${slug}`);
      },
      report(`Couldn’t install ${slug}`),
    );

export const updateEntry = (
  kind: MarketplaceKind,
  slug: string,
  name: string,
  edits: "keep" | "replace",
) =>
  useMarketplaceStore
    .getState()
    .track(entryKey(kind, slug), () =>
      useMarketplaceStore
        .getState()
        .change({ type: "update-marketplace-entry", kind, slug, edits }),
    )
    .then(
      () => {
        toast.success(`Updated ${name}`);
      },
      report(`Couldn’t update ${name}`),
    );

export const installPlugin = ({
  slug,
  source,
  name = slug,
}: Pick<MarketplacePlugin, "slug" | "source" | "name">) =>
  useMarketplaceStore
    .getState()
    .track(entryKey("plugin", slug), () =>
      useMarketplaceStore
        .getState()
        .changePlugins(() => desktop.changePiPackages({ type: "install-pi-package", source })),
    )
    .then(
      () => {
        toast.success(`Installed ${name}`);
      },
      report(`Couldn’t install ${name}`),
    );

const signIn = (name: string) => desktop.mcpServer({ type: "sign-in-mcp-server", name });

export const connect = (connector: MarketplaceConnector) =>
  useMarketplaceStore
    .getState()
    .track(entryKey("connector", connector.slug), async () => {
      await desktop.mcpServer({ type: "connect-connector", slug: connector.slug });

      if (connector.signIn) await signIn(connector.slug);
    })
    .catch(report(`Couldn’t connect ${connector.name}`));

export const acceptConnectorUpdate = (
  connector: MarketplaceConnector,
  server: string,
  update: ConnectorUpdate,
) =>
  useMarketplaceStore
    .getState()
    .track(entryKey("connector", connector.slug), async () => {
      await desktop.mcpServer({ type: "accept-connector-update", name: server, update });
    })
    .then(
      () => {
        toast.success(`Updated ${connector.name}`);
      },
      report(`Couldn’t update ${connector.name}`),
    );

export const setConnectorUpdates = (automatic: boolean) =>
  useMarketplaceStore
    .getState()
    .track("connectors:updates", async () => {
      await desktop.mcpServer({ type: "set-connector-updates", automatic });
    })
    .catch(report(`Couldn’t turn ${automatic ? "on" : "off"} automatic updates`));

export const reconnect = (
  connector: MarketplaceConnector,
  server: string,
  type: "sign-in-mcp-server" | "check-mcp-server",
) =>
  useMarketplaceStore
    .getState()
    .track(entryKey("connector", connector.slug), async () => {
      await (type === "sign-in-mcp-server"
        ? signIn(server)
        : desktop.mcpServer({ type, name: server }));
    })
    .catch(report(`Couldn’t connect ${connector.name}`));

export const updatePlugins = (sources: ReadonlyArray<string>, label: string) =>
  useMarketplaceStore
    .getState()
    .track("plugins:update", () =>
      useMarketplaceStore
        .getState()
        .changePlugins(() => desktop.changePiPackages({ type: "update-pi-packages", sources })),
    )
    .then(
      () => {
        toast.success(`Updated ${label}`);
      },
      report(`Couldn’t update ${label}`),
    );

export const toggleInterfacePlugin = (id: string, name: string, enabled: boolean) =>
  useMarketplaceStore
    .getState()
    .track("plugins:toggle", () =>
      useMarketplaceStore.getState().changePlugins(async () => {
        await desktop.setPluginEnabled(id, enabled);

        return desktop.piExtensionCatalog();
      }),
    )
    .catch(report(`Couldn’t turn ${enabled ? "on" : "off"} ${name}`));

export const orderPlugins = (ids: ReadonlyArray<string>) =>
  useMarketplaceStore
    .getState()
    .track("plugins:toggle", () =>
      useMarketplaceStore.getState().changePlugins(async () => {
        await desktop.setPluginOrder(ids);

        return desktop.piExtensionCatalog();
      }),
    )
    .catch(report("Couldn’t change the order of plug-ins"));

export const startDaemonParts = () =>
  useMarketplaceStore
    .getState()
    .track("plugins:toggle", () =>
      useMarketplaceStore.getState().changePlugins(async () => {
        await desktop.startDaemonParts();

        return desktop.piExtensionCatalog();
      }),
    )
    .catch(report("Couldn’t turn plug-ins back on"));

export const togglePlugin = (path: string, name: string, enabled: boolean) =>
  useMarketplaceStore
    .getState()
    .track("plugins:toggle", () =>
      useMarketplaceStore
        .getState()
        .changePlugins(() => desktop.setPiExtensionEnabled(path, enabled)),
    )
    .catch(report(`Couldn’t turn ${enabled ? "on" : "off"} ${name}`));
