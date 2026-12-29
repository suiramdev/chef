import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useRemote, useSend } from "../../../../../model/remote";
import { useMission } from "../../../../../model/use-environments";
import {
  MissionPullRequestView,
  PullRequestFormView,
  PullRequestStatusView,
} from "../../../../../screens/env/environmentId/mission/missionId/pull-request-view";
import { goBack } from "../../../../../ui/screen";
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
    <MissionPullRequestView
      noun={copy.request}
      busy={busy}
      disabled={shownTitle.trim() === "" || entry?.result.status !== "none"}
      onCreate={() => void create()}
    >
      {remote.error || !entry ? (
        <PullRequestStatusView error={remote.error} onRetry={() => void remote.refresh()} />
      ) : (
        <PullRequestFormView
          from={entry.branch ?? "Detached HEAD"}
          into={entry.result.status === "none" ? entry.result.base?.branch : undefined}
          title={shownTitle}
          body={body}
          onTitle={setTitle}
          onBody={setBody}
        />
      )}
    </MissionPullRequestView>
  );
}
