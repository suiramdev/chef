import { type DraftGroup, groupDrafts, matches } from "@chef/client-runtime/drafts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { defaultDraftTitle, type Draft } from "@chef/domain";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { useNow } from "../../model/clock";
import { environments, type EnvironmentView } from "../../model/environments";
import { messageOf } from "../../model/remote";
import {
  allows,
  environmentParam,
  liveProjects,
  useEnvironments,
} from "../../model/use-environments";
import { IconButton } from "../../ui/controls";
import { Empty } from "../../ui/feedback";
import { SearchField } from "../../ui/field";
import { PlainRows, Row, SectionHeader } from "../../ui/list";
import { PickSheet } from "../../ui/pick-sheet";
import { NavBar, Screen } from "../../ui/screen";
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
    <Row
      key={draft.id}
      icon={draft.launchedAt ? "message-done" : "note"}
      title={draft.title}
      detail={draft.body.replace(/\s+/g, " ").trim() || "Empty"}
      detailLines={1}
      value={formatCompactRelativeTime(draft.updatedAt, now)}
      onPress={() => openDraft(environment, draft.id)}
    />
  );

  return (
    <Screen
      header={
        <NavBar
          title="Drafts"
          actions={
            places.length > 0 ? (
              <IconButton icon="add" label="New draft" onPress={() => setCreating(true)} />
            ) : null
          }
        />
      }
    >
      {all.some((environment) => (environment.snapshot?.drafts.length ?? 0) > 0) ? (
        <SearchField value={query} onChangeText={setQuery} placeholder="Search drafts" />
      ) : null}
      {groups.length === 0 ? (
        <Empty
          icon="note"
          title={search ? "No drafts match" : "No drafts yet"}
          detail={search ? undefined : "Write a mission down now and start it later."}
        />
      ) : (
        groups.map(({ environment, project, pending, launched }) => (
          <View key={`${environment.key} ${project.id}`}>
            <SectionHeader
              title={all.length > 1 ? `${project.name} on ${environment.label}` : project.name}
              count={pending.length}
            />
            <PlainRows>
              {pending.map((draft) => row(environment, draft))}
              {launched.map((draft) => row(environment, draft))}
            </PlainRows>
          </View>
        ))
      )}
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
    </Screen>
  );
}
