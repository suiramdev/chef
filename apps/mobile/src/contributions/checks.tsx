import { formatDuration } from "@chef/client-runtime/duration";
import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { fixChecksPrompt } from "@chef/client-runtime/forge-item-prompts";
import type { ForgeItemDetail, PullRequestCheck } from "@chef/domain";
import { useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";

import type { EnvironmentView } from "../model/environments";
import { useRemote } from "../model/remote";
import { allows } from "../model/use-environments";
import { Button } from "../ui/controls";
import { Empty, Loading, Problem } from "../ui/feedback";
import { Group, Row, SectionHeader } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { toast } from "../ui/toast";
import { type ItemActions, projectOf, startMission } from "./forge";
import { CheckMark } from "./parts";

const terminalCodes = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

const states = {
  pending: "Running",
  success: "Passed",
  failure: "Failed",
  skipped: "Skipped",
} as const satisfies Record<PullRequestCheck["state"], string>;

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

  if (remote.error) return <Problem message={remote.error} onRetry={() => void remote.refresh()} />;
  if (!remote.value) return <Loading label="Reading the log" />;

  return remote.value.log ? (
    <ScrollView horizontal contentContainerStyle={styles.log}>
      <Txt variant="mono" selectable>
        {remote.value.log.replace(terminalCodes, "").slice(-20_000)}
      </Txt>
    </ScrollView>
  ) : (
    <Empty icon="terminal" title="There’s no log to show here" />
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

  if (checks.length === 0) return <Empty icon="checklist" title="No checks on this commit" />;
  const failed = checks.filter((check) => check.state === "failure");
  const startable = allows(environment, "operate") && projectOf(environment, detail) !== null;
  const stages = [...new Set(checks.map((check) => check.stage ?? ""))];

  return (
    <View>
      {failed.length > 0 ? (
        <View style={styles.actions}>
          {startable ? (
            <Button
              label="Fix in a mission"
              size="sm"
              onPress={() =>
                startMission(
                  environment,
                  detail,
                  fixChecksPrompt(
                    detail,
                    failed.map((check) => check.name),
                  ),
                )
              }
            />
          ) : null}
          {allows(environment, "git") && detail.viewer.canWrite ? (
            <Button
              label="Run failed again"
              icon="retry"
              size="sm"
              tone="secondary"
              busy={item.pending === "retry-checks"}
              disabled={item.busy}
              onPress={() =>
                void item
                  .act({ type: "retry-checks" })
                  .then((done) => done && toast("The failed jobs are running again"))
              }
            />
          ) : null}
        </View>
      ) : null}
      {stages.map((stage) => {
        const inStage = checks.filter((check) => (check.stage ?? "") === stage);

        return (
          <View key={stage}>
            <SectionHeader
              title={stage || (pipeline ? `Pipeline ${pipeline.id}` : "Checks")}
              count={inStage.length}
            />
            <Group>
              {inStage.map((check, index) => (
                <Row
                  key={`${check.name}${index}`}
                  media={<CheckMark state={check.state} />}
                  title={check.name}
                  value={
                    check.seconds === undefined
                      ? states[check.state]
                      : formatDuration(check.seconds)
                  }
                  trail={check.url ? "forward" : undefined}
                  onPress={check.url ? () => setOpen(check) : undefined}
                />
              ))}
            </Group>
          </View>
        );
      })}
      <Sheet
        open={open !== null}
        title={open?.name}
        onClose={() => setOpen(null)}
        footer={
          <Button
            label="Open on the web"
            tone="secondary"
            icon="arrow-up-right"
            onPress={() => open?.url && void Linking.openURL(open.url)}
          />
        }
      >
        {open?.url ? <CheckLog environment={environment} detail={detail} url={open.url} /> : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 6 },
  log: { paddingHorizontal: 16, paddingVertical: 8 },
});
