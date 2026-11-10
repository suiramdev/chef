import { homedir } from "node:os";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";

// SAFETY: a guard names an action that always waits for the developer, whatever the approval mode or remembered rule. The checks are deterministic and cheap; they catch the common catastrophic shapes, not every way a shell can cause damage.

export interface GuardContext {
  cwd: string;
  workspaces: readonly string[];
  protectedDirectories: readonly string[];
  home?: string;
}

export function inside(root: string, path: string): boolean {
  const offset = relative(root, path);

  return (
    offset === "" || (!isAbsolute(offset) && offset !== ".." && !offset.startsWith(`..${sep}`))
  );
}

// SAFETY: editing hook, editor, agent, shell or credential configuration can run code later or leak secrets, so these paths always ask.
export const sensitiveSegments: ReadonlySet<string> = new Set([
  ".aws",
  ".cargo",
  ".claude",
  ".codex",
  ".devcontainer",
  ".git",
  ".gnupg",
  ".husky",
  ".idea",
  ".kube",
  ".mvn",
  ".ssh",
  ".vscode",
  ".yarn",
]);

export const sensitiveNames: ReadonlySet<string> = new Set([
  ".bash_aliases",
  ".bash_login",
  ".bash_logout",
  ".bash_profile",
  ".bashrc",
  ".bazelrc",
  ".bunfig.toml",
  ".claude.json",
  ".devcontainer.json",
  ".envrc",
  ".gitconfig",
  ".gitmodules",
  ".lefthook.yaml",
  ".lefthook.yml",
  ".mcp.json",
  ".npmrc",
  ".pnp.cjs",
  ".pnp.loader.mjs",
  ".pnpmfile.cjs",
  ".pre-commit-config.yaml",
  ".profile",
  ".ripgreprc",
  ".yarnrc",
  ".yarnrc.yml",
  ".zlogin",
  ".zlogout",
  ".zprofile",
  ".zshenv",
  ".zshrc",
  "bunfig.toml",
  "gradle-wrapper.properties",
  "lefthook.yaml",
  "lefthook.yml",
  "maven-wrapper.properties",
]);

// SAFETY: segments are taken below the workspace (or home) that holds the path, so a workspace that itself lives under a dot folder is not sensitive as a whole.
export function sensitivePath(
  path: string,
  workspaces: readonly string[],
  home: string = homedir(),
): boolean {
  const root =
    workspaces.find((workspace) => inside(workspace, path)) ?? (inside(home, path) ? home : "/");

  const segments = relative(root, path).split(sep);

  return (
    segments.some(
      (segment, index) =>
        sensitiveSegments.has(segment) || (segment === ".config" && segments[index + 1] === "git"),
    ) || sensitiveNames.has(basename(path))
  );
}

// SAFETY: a workspace nested in a protected checkout (a worktree under the checkout's data folder) stays usable; a protected folder nested in a workspace stays protected.
export function checkoutPath(context: GuardContext, path: string): boolean {
  return context.protectedDirectories.some((directory) => {
    const root = resolve(directory);

    return (
      inside(root, path) &&
      !context.workspaces.some(
        (workspace) => workspace !== root && inside(root, workspace) && inside(workspace, path),
      )
    );
  });
}

export function fileEditGuard(context: GuardContext, path: string): string | null {
  const target = resolve(context.cwd, path);

  if (checkoutPath(context, target)) return "Edits the Repository's original checkout.";
  if (sensitivePath(target, context.workspaces, context.home))
    return `Edits a sensitive file: ${basename(target)}.`;

  return null;
}
