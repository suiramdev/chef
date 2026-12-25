import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { useRemote, useSend } from "../../../../../model/remote";
import { useMission } from "../../../../../model/use-environments";
import { Button } from "../../../../../ui/controls";
import { Loading, Problem } from "../../../../../ui/feedback";
import { Field } from "../../../../../ui/field";
import { Group, Row } from "../../../../../ui/list";
import { goBack, NavBar, Screen } from "../../../../../ui/screen";
import { toast } from "../../../../../ui/toast";

export default function MissionPullRequestScreen() {
  const params = useLocalSearchParams<{
    environmentId: string;
    missionId: string;
    repositoryId: string;
  }>();

  const { missionId, repositoryId } = params;
  const { environment, mission } = useMission(params.environmentId, missionId);
  const remote = useRemote(
    environment?.key,
    { type: "mission-pull-requests", missionId },
    "mission-pull-requests",
    { timeoutMs: 30_000 },
  );

  const { busy, send } = useSend(environment?.key);
  const [title, setTitle] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const entry = remote.value?.pullRequests.find((item) => item.repositoryId === repositoryId);
  const copy = forgeCopy(entry?.provider);
  const shownTitle = title ?? mission?.name ?? "";

  const create = async () => {
    const reply = await send(
      { type: "create-pull-request", missionId, repositoryId, title: shownTitle.trim(), body },
      "pull-request-created",
      { timeoutMs: 60_000 },
    );

    if (!reply) return;
    await remote.refresh();
    toast(`${copy.Request} #${reply.pullRequest.number} opened`);
    goBack();
  };

  return (
    <Screen
      header={<NavBar title={`New ${copy.request}`} close />}
      footer={
        <Button
          label={`Create ${copy.request}`}
          busy={busy}
          disabled={shownTitle.trim() === "" || entry?.result.status !== "none"}
          onPress={() => void create()}
        />
      }
    >
      {remote.error ? (
        <Problem message={remote.error} onRetry={() => void remote.refresh()} />
      ) : !entry ? (
        <Loading label="Reading the branch" />
      ) : (
        <>
          <View style={styles.gap} />
          <Group>
            <Row title="From" value={entry.branch ?? "Detached HEAD"} />
            {entry.result.status === "none" && entry.result.base ? (
              <Row title="Into" value={entry.result.base.branch} />
            ) : null}
          </Group>
          <View style={styles.form}>
            <Field label="Title" value={shownTitle} onChangeText={setTitle} />
            <Field
              label="Description"
              area
              value={body}
              onChangeText={setBody}
              help="Markdown works here."
            />
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { height: 8 },
  form: { padding: 16, gap: 18 },
});
