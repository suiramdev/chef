import { listNames } from "@chef/client-runtime/names";
import type { InstalledPlugin, PluginPart } from "@chef/domain";

import { desktop } from "../../../shared/api";
import { type OverrideStatus, type RunningPlugin, usePluginHost } from "../../../shared/plugins";
import { startDaemonParts } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import {
  AddedPart,
  DaemonSafeModeNoticeView,
  OverriddenPart,
  PluginChangesView,
  PluginProblem,
  SafeModeNoticeView,
} from "./PluginChangesView";

const newPartNames: Record<PluginPart, string> = {
  app: "Chef’s interface",
  daemon: "Chef’s local service",
};

type ChangingPlugin = {
  readonly id: string;
  readonly name: string;
  readonly overrides: ReadonlyArray<{ readonly address: string; readonly status: OverrideStatus }>;
};

function sharedParts(
  all: ReadonlyArray<ChangingPlugin>,
  id: string,
): ReadonlyMap<string, ReadonlyArray<string>> {
  const own = all.find((plugin) => plugin.id === id)?.overrides ?? [];

  return new Map(
    own.flatMap(({ address, status }): ReadonlyArray<[string, ReadonlyArray<string>]> => {
      if (status !== "on") return [];
      const others = all.flatMap((plugin) =>
        plugin.id !== id &&
        plugin.overrides.some((item) => item.address === address && item.status === "on")
          ? [plugin.name]
          : [],
      );

      return others.length > 0 ? [[address, others]] : [];
    }),
  );
}

const areaAddress = (area: string) => `area:${area}`;

const areaOverrides = (adds: RunningPlugin["adds"]): ChangingPlugin["overrides"] =>
  adds.flatMap(({ area }) => (area ? [{ address: areaAddress(area), status: "on" }] : []));

function useEverywhere(): ReadonlyArray<ChangingPlugin> {
  const running = usePluginHost((state) => state.running);
  const installed = ready(useMarketplaceStore((state) => state.plugins))?.plugins ?? [];

  return installed.map(({ id, name, daemon }) => ({
    id,
    name,
    overrides: [
      ...(running.find((plugin) => plugin.id === id)?.overrides ?? []),
      ...areaOverrides(running.find((plugin) => plugin.id === id)?.adds ?? []),
      ...(daemon?.overrides ?? []),
    ],
  }));
}

export function PluginStatus({ plugin, summary }: { plugin: InstalledPlugin; summary: string }) {
  const all = useEverywhere();
  const running = usePluginHost((state) => state.running).find((item) => item.id === plugin.id);
  const sharing = [...new Set([...sharedParts(all, plugin.id).values()].flat())];
  const off = [...(running?.overrides ?? []), ...(plugin.daemon?.overrides ?? [])].filter(
    (override) => override.status !== "on",
  ).length;

  const problem =
    plugin.problem ??
    (plugin.enabled
      ? (plugin.daemon?.problem ??
        running?.problem ??
        (off > 0 ? `${off} of its changes ${off === 1 ? "is" : "are"} off in this Chef` : null))
      : null);

  if (problem) return <PluginProblem>{problem}</PluginProblem>;

  if (plugin.newParts)
    return `New and off: its part in ${listNames(plugin.newParts.map((part) => newPartNames[part]))}`;

  return sharing.length > 0
    ? `${summary} · Changes the same part as ${listNames(sharing)}`
    : summary;
}

export function PluginChangesDialog({
  plugin,
  onClose,
}: {
  plugin: InstalledPlugin;
  onClose(): void;
}) {
  const current = usePluginHost((state) => state.running).find((item) => item.id === plugin.id);
  const overrides = [...(current?.overrides ?? []), ...(plugin.daemon?.overrides ?? [])];
  const adds = current?.adds ?? [];
  const problem = plugin.problem ?? plugin.daemon?.problem ?? current?.problem;
  const others = sharedParts(useEverywhere(), plugin.id);

  return (
    <PluginChangesView
      name={plugin.name}
      changes={overrides.length + adds.length > 0}
      problem={problem ?? undefined}
      onClose={onClose}
    >
      {adds.map(({ summary, area }) => {
        const shared = area ? (others.get(areaAddress(area)) ?? []) : [];

        return (
          <AddedPart key={summary} sharedWith={shared.length > 0 ? listNames(shared) : undefined}>
            {summary}
          </AddedPart>
        );
      })}
      {overrides.map(({ address, status }, index) => {
        const shared = others.get(address) ?? [];

        return (
          <OverriddenPart
            key={index}
            address={address}
            status={status}
            sharedWith={shared.length > 0 ? listNames(shared) : undefined}
          />
        );
      })}
    </PluginChangesView>
  );
}

export function SafeModeNotice() {
  const safeMode = usePluginHost((state) => state.safeMode);
  const daemonOff = usePluginHost((state) => state.daemonSafeMode !== null);

  if (!safeMode) return null;

  return (
    <SafeModeNoticeView
      reason={safeMode}
      daemonOff={daemonOff}
      onLeave={() => desktop.setSafeMode(false)}
    />
  );
}

export function DaemonSafeModeNotice() {
  const safeMode = usePluginHost((state) => state.daemonSafeMode);
  const chosenHere = usePluginHost((state) => state.safeMode === "requested");
  const starting = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  if (!safeMode || (safeMode.reason === "requested" && chosenHere)) return null;

  return (
    <DaemonSafeModeNoticeView
      reason={safeMode.reason}
      plugin={safeMode.plugin}
      starting={starting}
      onStart={() => void startDaemonParts()}
    />
  );
}
