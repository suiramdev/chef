import { access, cp, readFile } from "node:fs/promises";
import path from "node:path";

// SAFETY: the ACP adapters run as their own processes, so they stay outside the daemon bundle and ship as installed with its production dependency closure, resolved the way Node resolves it. Peers marked optional and source maps serve no runtime, so neither ships. The vendors' own CLIs don't ship either: Chef runs the ones the user installed.
const vendorBinaries = /^@(?:anthropic-ai\/claude-agent-sdk|openai\/codex)-/;

export async function copyPackageClosure(fromDir, name, modulesDir) {
  const copied = new Set();
  const pending = [{ fromDir, name, optional: false }];

  while (pending.length) {
    const { fromDir: base, name: dependency, optional } = pending.pop();
    let sourceDir = null;

    for (let dir = base; ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, "node_modules", dependency);

      if (
        await access(path.join(candidate, "package.json")).then(
          () => true,
          () => false,
        )
      ) {
        sourceDir = candidate;

        break;
      }

      if (path.dirname(dir) === dir) break;
    }

    if (!sourceDir) {
      if (optional) continue;
      throw new Error(`${dependency} is not installed; Chef can't ship its agent adapters.`);
    }

    if (copied.has(sourceDir)) continue;
    copied.add(sourceDir);

    const marker = `${path.sep}node_modules${path.sep}`;
    const relative = sourceDir.slice(sourceDir.indexOf(marker) + marker.length);
    await cp(sourceDir, path.join(modulesDir, relative), {
      recursive: true,
      dereference: true,
      filter: (source) =>
        path.relative(sourceDir, source).split(path.sep)[0] !== "node_modules" &&
        !source.endsWith(".map"),
    });

    const manifest = JSON.parse(await readFile(path.join(sourceDir, "package.json"), "utf8"));
    const optionalPeers = new Set(
      Object.entries(manifest.peerDependenciesMeta ?? {}).flatMap(([peer, meta]) =>
        meta?.optional ? [peer] : [],
      ),
    );

    for (const [field, isOptional] of [
      ["dependencies", false],
      ["optionalDependencies", true],
      ["peerDependencies", true],
    ])
      for (const next of Object.keys(manifest[field] ?? {}))
        if (
          !vendorBinaries.test(next) &&
          (field !== "peerDependencies" || !optionalPeers.has(next))
        )
          pending.push({ fromDir: sourceDir, name: next, optional: isOptional });
  }

  return copied.size;
}
