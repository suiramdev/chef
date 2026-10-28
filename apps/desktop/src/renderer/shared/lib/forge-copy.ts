import type { ForgeProvider } from "@chef/domain";

export type ForgeCopyKind = "github" | "gitlab" | "mixed" | "unknown";

export type ForgeCopy = {
  name: string;
  theName: string;
  TheName: string;
  request: string;
  Request: string;
  requests: string;
  Requests: string;
  badge: string;
  cli: string;
  sigil: "#" | "!";
  repository: string;
  repositories: string;
};

const neutral: ForgeCopy = {
  name: "forge",
  theName: "the forge",
  TheName: "The forge",
  request: "change request",
  Request: "Change request",
  requests: "change requests",
  Requests: "Change requests",
  badge: "Change request",
  cli: "your forge CLI",
  sigil: "#",
  repository: "repository",
  repositories: "repositories",
};

const copies: Record<ForgeCopyKind, ForgeCopy> = {
  github: {
    name: "GitHub",
    theName: "GitHub",
    TheName: "GitHub",
    request: "pull request",
    Request: "Pull request",
    requests: "pull requests",
    Requests: "Pull requests",
    badge: "PR",
    cli: "gh",
    sigil: "#",
    repository: "GitHub repository",
    repositories: "GitHub repositories",
  },
  gitlab: {
    name: "GitLab",
    theName: "GitLab",
    TheName: "GitLab",
    request: "merge request",
    Request: "Merge request",
    requests: "merge requests",
    Requests: "Merge requests",
    badge: "MR",
    cli: "glab",
    sigil: "!",
    repository: "GitLab project",
    repositories: "GitLab projects",
  },
  mixed: neutral,
  unknown: neutral,
};

export function forgeKind(
  provider: ForgeProvider | null | undefined,
): Exclude<ForgeCopyKind, "mixed"> {
  return provider === "github" || provider === "gitlab" ? provider : "unknown";
}

export function forgeCopy(kind: ForgeCopyKind | ForgeProvider | null | undefined): ForgeCopy {
  return kind === "mixed" || kind === "unknown" ? neutral : copies[forgeKind(kind)];
}

export function forgeKindOf(
  providers: ReadonlyArray<ForgeProvider | null | undefined>,
): ForgeCopyKind {
  const kinds = new Set(providers.map(forgeKind).filter((kind) => kind !== "unknown"));
  const [only = "unknown"] = kinds;

  return kinds.size > 1 ? "mixed" : only;
}

export function changeRequestReference(
  provider: ForgeProvider | null | undefined,
  number: number,
): string {
  return `${forgeCopy(provider).sigil}${number}`;
}
