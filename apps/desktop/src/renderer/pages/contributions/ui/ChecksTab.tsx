import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { fixChecksPrompt } from "@chef/client-runtime/forge-item-prompts";
import { overallCheck } from "@chef/client-runtime/merge-lines";
import type { ForgeItemTarget } from "@chef/domain";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { useStartMission } from "../model/use-start-mission";
import {
  CheckLogView,
  CheckRowView,
  ChecksTabView,
  LoadingLogView,
  NoChecksView,
  StageView,
} from "./ChecksTabView";
import { useItem, type PullRequestDetail } from "./item-context";

type Log =
  | { status: "loading" }
  | { status: "ready"; text: string | null }
  | { status: "error"; message: string };

function CheckLog({ target, url, name }: { target: ForgeItemTarget; url: string; name: string }) {
  const [log, setLog] = useState<Log>({ status: "loading" });

  useEffect(() => {
    let current = true;

    desktop.forgeCheckLog(target, url).then(
      (text) => {
        if (current) setLog({ status: "ready", text });
      },
      (failure) => {
        if (current) setLog({ status: "error", message: userMessage(failure) });
      },
    );

    return () => {
      current = false;
    };
  }, [target, url]);

  if (log.status === "loading") return <LoadingLogView name={name} />;
  if (log.status === "error") return <CheckLogView name={name} text={null} error={log.message} />;

  return <CheckLogView name={name} text={log.text} />;
}

export function ChecksTab({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { detail, act, announce } = useItem();
  const start = useStartMission(detail);
  const [retrying, setRetrying] = useState(false);
  const { checks, pipeline, headCommit } = pullRequest;
  const { provider, hostname, repository, kind, number } = detail;
  const target = useMemo(
    () => forgeItemTarget({ provider, hostname, repository, kind, number }),
    [provider, hostname, repository, kind, number],
  );

  if (checks.length === 0) return <NoChecksView />;

  const failed = checks.filter((check) => check.state === "failure");
  const stages = [...Map.groupBy(checks, (check) => check.stage ?? "")];
  const title = pipeline ? `Pipeline ${pipeline.id}` : "Checks";

  async function retry() {
    setRetrying(true);

    try {
      await act({ type: "retry-checks" });
      announce("The failed jobs are running again.");
    } catch (failure) {
      toast.error("Couldn’t run the failed jobs again", { description: userMessage(failure) });
    } finally {
      setRetrying(false);
    }
  }

  return (
    <ChecksTabView
      title={title}
      url={pipeline?.url}
      commit={headCommit.slice(0, 7)}
      state={overallCheck(checks)}
      failed={failed.length}
      retrying={retrying}
      onRetry={detail.viewer.canWrite ? () => void retry() : undefined}
      onFixAll={
        start
          ? () =>
              start(
                fixChecksPrompt(
                  detail,
                  failed.map((check) => check.name),
                ),
              )
          : undefined
      }
    >
      {stages.map(([stage, jobs]) => (
        <StageView key={stage} stage={stage} title={title}>
          {jobs.map((check, index) => (
            <CheckRowView
              key={`${index}:${check.name}`}
              name={check.name}
              state={check.state}
              seconds={check.seconds}
              url={check.url}
              initiallyOpen={check === failed[0]}
              log={check.url && <CheckLog target={target} url={check.url} name={check.name} />}
              onFix={start ? () => start(fixChecksPrompt(detail, [check.name])) : undefined}
            />
          ))}
        </StageView>
      ))}
    </ChecksTabView>
  );
}
