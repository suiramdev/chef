import { formatDuration } from "@chef/client-runtime/duration";
import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { fixChecksPrompt } from "@chef/client-runtime/forge-item-prompts";
import type { ForgeItemDetail, PullRequestCheck } from "@chef/domain";
import { useState } from "react";
import { Linking } from "react-native";

import type { EnvironmentView } from "../model/environments";
import { useRemote } from "../model/remote";
import { allows } from "../model/use-environments";
import { toast } from "../ui/toast";
import {
  CheckLogView,
  CheckRowView,
  CheckSheetView,
  ChecksView,
  CheckStageView,
  NoChecksView,
} from "./checks-view";
import { type ItemActions, projectOf, startMission } from "./forge";

const terminalCodes = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

function CheckLog({
  environment,
  detail,
  url,
}: {
  readonly environment: EnvironmentView;
  readonly detail: ForgeItemDetail;
  readonly url: string;
}) {
  const remote = useRemote(
    environment.key,
    { type: "forge-check-log", item: forgeItemTarget(detail), url },
    "forge-check-log",
    { timeoutMs: 60_000 },
  );

  return (
    <CheckLogView
      log={
        remote.value &&
        (remote.value.log ? remote.value.log.replace(terminalCodes, "").slice(-20_000) : null)
      }
      error={remote.error}
      onRetry={() => void remote.refresh()}
    />
  );
}

export function Checks({
  environment,
  detail,
  pullRequest,
  item,
}: {
  readonly environment: EnvironmentView;
  readonly detail: ForgeItemDetail;
  readonly pullRequest: NonNullable<ForgeItemDetail["pullRequest"]>;
  readonly item: ItemActions;
}) {
  const [open, setOpen] = useState<PullRequestCheck | null>(null);
  const { checks, pipeline } = pullRequest;

  if (checks.length === 0) return <NoChecksView />;
  const failed = checks.filter((check) => check.state === "failure");
  const startable = allows(environment, "operate") && projectOf(environment, detail) !== null;
  const stages = [...new Set(checks.map((check) => check.stage ?? ""))];

  return (
    <ChecksView
      failed={failed.length > 0}
      retrying={item.pending === "retry-checks"}
      busy={item.busy}
      onFix={
        startable
          ? () =>
              startMission(
                environment,
                detail,
                fixChecksPrompt(
                  detail,
                  failed.map((check) => check.name),
                ),
              )
          : undefined
      }
      onRetry={
        allows(environment, "git") && detail.viewer.canWrite
          ? () =>
              void item
                .act({ type: "retry-checks" })
                .then((done) => done && toast("The failed jobs are running again"))
          : undefined
      }
      sheet={
        <CheckSheetView
          open={open !== null}
          title={open?.name}
          onClose={() => setOpen(null)}
          onOpenWeb={() => open?.url && void Linking.openURL(open.url)}
        >
          {open?.url ? <CheckLog environment={environment} detail={detail} url={open.url} /> : null}
        </CheckSheetView>
      }
    >
      {stages.map((stage) => {
        const inStage = checks.filter((check) => (check.stage ?? "") === stage);

        return (
          <CheckStageView
            key={stage}
            title={stage || (pipeline ? `Pipeline ${pipeline.id}` : "Checks")}
            count={inStage.length}
          >
            {inStage.map((check, index) => (
              <CheckRowView
                key={`${check.name}${index}`}
                state={check.state}
                name={check.name}
                duration={check.seconds === undefined ? undefined : formatDuration(check.seconds)}
                onOpen={check.url ? () => setOpen(check) : undefined}
              />
            ))}
          </CheckStageView>
        );
      })}
    </ChecksView>
  );
}
