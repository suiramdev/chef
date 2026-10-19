import type { Draft, Project } from "@chef/domain";

export type DraftGroup = {
  project: Project;
  pending: ReadonlyArray<Draft>;
  launched: ReadonlyArray<Draft>;
};

export function matches(draft: Draft, query: string) {
  const needle = query.toLocaleLowerCase();

  return (
    draft.title.toLocaleLowerCase().includes(needle) ||
    draft.prompt.toLocaleLowerCase().includes(needle)
  );
}

export function groupDrafts(
  drafts: ReadonlyArray<Draft>,
  projects: ReadonlyArray<Project>,
): ReadonlyArray<DraftGroup> {
  return projects.flatMap((project) => {
    const own = drafts
      .filter((draft) => draft.projectId === project.id)
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    if (own.length === 0) return [];

    return [
      {
        project,
        pending: own.filter((draft) => draft.launchedAt === null),
        launched: own.filter((draft) => draft.launchedAt !== null),
      },
    ];
  });
}
