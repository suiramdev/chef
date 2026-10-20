import type { Project } from "@chef/domain";

export function repositorySummary(project: Project): string {
  const [only] = project.repositories;

  if (project.repositories.length === 0) return "No repositories";
  if (project.repositories.length > 1) return `${project.repositories.length} repositories`;
  return only?.owner ? `${only.owner}/${only.name}` : (only?.name ?? "1 repository");
}

/** `ssh://git@host/group/repo.git` or `git@host:group/repo.git` → `host/group/repo`. */
export function remoteLabel(remoteUrl: string): string {
  const scp = /^[^@/\s]+@([^:/\s]+):(.+)$/.exec(remoteUrl);
  let host: string;
  let path: string;

  if (scp) {
    host = scp[1] ?? "";
    path = scp[2] ?? "";
  } else {
    try {
      const url = new URL(remoteUrl);
      host = url.host;
      path = url.pathname;
    } catch {
      return remoteUrl;
    }
  }

  return `${host}/${path.replace(/^\/+/, "").replace(/\.git$/, "")}`;
}
