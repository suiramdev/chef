import { type DraftGroup, groupDrafts, matches } from "@chef/client-runtime/drafts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { defaultDraftTitle, type Draft } from "@chef/domain";
import { router } from "expo-router";
import { useState } from "react";

import { useNow } from "../../model/clock";
import { environments, type EnvironmentView } from "../../model/environments";
import { messageOf } from "../../model/remote";
import {
  allows,
  environmentParam,
  liveProjects,
  useEnvironments,
} from "../../model/use-environments";
import { DraftGroupView, DraftRowView, DraftsView } from "../../screens/drafts/index-view";
import { PickSheet } from "../../ui/pick-sheet";
import { toastError } from "../../ui/toast";

const openDraft = (environment: EnvironmentView, draftId: string) =>
  router.push({
    pathname: "/drafts/[draftId]",
    params: { draftId, server: environmentParam(environment) },
  });

export default function DraftsScreen() {
  const all = useEnvironments();
  const now = useNow();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const search = query.trim();
  const places = all.flatMap((environment) =>
    environment.state === "connected" && allows(environment, "operate")
      ? liveProjects(environment.snapshot).map((project) => ({ environment, project }))
      : [],
  );

  const create = async (projectId: string) => {
    const at = places.find(({ project }) => project.id === projectId);

    if (!at) return;

    try {
      const { draftId } = await environments.call(
        at.environment.key,
        { type: "create-draft", projectId, title: defaultDraftTitle, body: "" },
        "draft-created",
      );

      openDraft(at.environment, draftId);
    } catch (cause) {
      toastError(messageOf(cause));
    }
  };

  const groups = all.flatMap((environment) =>
    groupDrafts(
      (environment.snapshot?.drafts ?? []).filter((draft) => !search || matches(draft, search)),
      liveProjects(environment.snapshot),
    ).map((group): DraftGroup & { readonly environment: EnvironmentView } => ({
      ...group,
      environment,
    })),
  );

  const row = (environment: EnvironmentView, draft: Draft) => (
    <DraftRowView
      key={draft.id}
      title={draft.title}
      body={draft.body}
      started={Boolean(draft.launchedAt)}
      updated={formatCompactRelativeTime(draft.updatedAt, now)}
      onPress={() => openDraft(environment, draft.id)}
    />
  );

  return (
    <DraftsView
      onNew={places.length > 0 ? () => setCreating(true) : undefined}
      searchable={all.some((environment) => (environment.snapshot?.drafts.length ?? 0) > 0)}
      query={query}
      onQuery={setQuery}
      empty={groups.length === 0}
      sheet={
        <PickSheet
          open={creating}
          title="Project"
          search={places.length > 8 ? "Search projects" : undefined}
          value={undefined}
          options={places.map(({ environment, project }) => ({
            value: project.id,
            label: project.name,
            detail: all.length > 1 ? environment.label : undefined,
          }))}
          onClose={() => setCreating(false)}
          onPick={(projectId) => {
            setCreating(false);
            void create(projectId);
          }}
        />
      }
    >
      {groups.map(({ environment, project, pending, launched }) => (
        <DraftGroupView
          key={`${environment.key} ${project.id}`}
          project={project.name}
          server={all.length > 1 ? environment.label : undefined}
          count={pending.length}
        >
          {pending.map((draft) => row(environment, draft))}
          {launched.map((draft) => row(environment, draft))}
        </DraftGroupView>
      ))}
    </DraftsView>
  );
}
