import type { InstalledPlugin } from "./index";

const breaking = (version: string): string | undefined => {
  const [, major, minor] = /^v?(\d+)(?:\.(\d+))?/.exec(version) ?? [];

  return major === "0" ? `0.${minor ?? "0"}` : major;
};

const compatibleVersions = (left: string | null, right: string | null): boolean =>
  left === null || right === null || breaking(left) === breaking(right);

export const versionProblem = (there: string | null, asking: string | null): string | null =>
  compatibleVersions(there, asking)
    ? null
    : `Its version there, ${there}, doesn’t work with version ${asking} here.`;

export function daemonPartProblem(
  plugin: InstalledPlugin | undefined,
  { allOff, version = null }: { readonly allOff: boolean; readonly version?: string | null },
): string | null {
  if (!plugin) return "It isn’t installed.";

  if (!plugin.enabled) return "It’s off.";

  if (allOff) return "Plug-ins are off.";

  if (plugin.newParts?.includes("daemon")) return "Its local service part is new, and still off.";

  if (plugin.daemon?.running) return versionProblem(plugin.version, version);

  return (
    plugin.problem ??
    (plugin.daemon
      ? (plugin.daemon.problem ?? "It isn’t running.")
      : "This version has no local service part.")
  );
}
