import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { resolveConflictsPrompt } from "@chef/client-runtime/forge-item-prompts";
import { mergeBlocker, mergeMethods, mergeWarnings } from "@chef/client-runtime/merge-copy";
import { approvalLine, checksLine, type MergeLine } from "@chef/client-runtime/merge-lines";
import type { ForgeItemDetail, PullRequestMergeMethod } from "@chef/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import type { EnvironmentView } from "../model/environments";
import { allows } from "../model/use-environments";
import { Button } from "../ui/controls";
import { Group, Row } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { toast } from "../ui/toast";
import { type ItemActions, projectOf, startMission } from "./forge";
import { CheckMark } from "./parts";

export function MergeCard({
  environment,
  detail,
  pullRequest,
  item,
  onChecks,
}: {
  readonly environment: EnvironmentView;
  readonly detail: ForgeItemDetail;
  readonly pullRequest: NonNullable<ForgeItemDetail["pullRequest"]>;
  readonly item: ItemActions;
  readonly onChecks: () => void;
}) {
  const styles = useStyles();
  const [chosen, setChosen] = useState<PullRequestMergeMethod | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (detail.state !== "open") return null;
  const copy = forgeCopy(detail.provider);
  const { mergeMethods: allowed, baseBranch, headBranch, headCommit, mergeState } = pullRequest;
  const method = allowed.find((entry) => entry === chosen) ?? allowed[0];
  const conflicts = pullRequest.mergeable === "conflicting" || mergeState === "dirty";
  const blocker = mergeBlocker(pullRequest, copy.theName);
  const warning = mergeWarnings(copy.TheName)[mergeState];
  const checks = checksLine(pullRequest.checks, pullRequest.pipeline !== null);
  const approval = approvalLine(pullRequest);
  const branch: MergeLine | undefined = conflicts
    ? { state: "failure", title: `Conflicts with ${baseBranch}` }
    : mergeState === "behind"
      ? { state: "pending", title: `Behind ${baseBranch}` }
      : pullRequest.mergeable === "mergeable"
        ? { state: "success", title: `No conflicts with ${baseBranch}` }
        : undefined;

  const git = allows(environment, "git") && detail.viewer.canWrite;
  const draft = pullRequest.state === "draft";
  const startable =
    conflicts && allows(environment, "operate") && projectOf(environment, detail) !== null;

  return (
    <View style={styles.card}>
      {[checks, approval, branch].map((line) =>
        line ? (
          <View key={line.title} style={styles.line}>
            <CheckMark state={line.state} />
            <View style={styles.fill}>
              <Txt variant="label">{line.title}</Txt>
              {line.note ? (
                <Txt variant="caption" tone="mutedForeground">
                  {line.note}
                </Txt>
              ) : null}
            </View>
            {line === checks && line.state === "failure" ? (
              <Button label="See" size="sm" tone="ghost" onPress={onChecks} />
            ) : null}
            {line === branch && startable ? (
              <Button
                label="Resolve"
                size="sm"
                tone="secondary"
                onPress={() =>
                  startMission(
                    environment,
                    detail,
                    resolveConflictsPrompt(detail, { baseBranch, headBranch }),
                  )
                }
              />
            ) : null}
          </View>
        ) : null,
      )}
      {!git ? null : draft ? (
        <Button
          label="Ready for review"
          busy={item.pending === "mark-ready"}
          disabled={item.busy}
          onPress={() => void item.act({ type: "mark-ready" })}
        />
      ) : (
        <Button
          label="Merge"
          icon="git-merge"
          disabled={blocker !== undefined || !method || item.busy}
          onPress={() => setConfirming(true)}
        />
      )}
      {git && !draft && (blocker ?? warning) ? (
        <Txt variant="caption" tone="mutedForeground">
          {blocker ?? warning}
        </Txt>
      ) : null}
      <Sheet
        open={confirming}
        title={`Merge ${forgeItemReference(detail)} into ${baseBranch}?`}
        onClose={() => setConfirming(false)}
        footer={
          <Button
            label={method ? mergeMethods[method].action : "Merge"}
            busy={item.pending === "merge"}
            disabled={!method}
            onPress={() => {
              if (!method) return;

              void item.act({ type: "merge", headCommit, method }).then((done) => {
                if (!done) return;
                setConfirming(false);
                toast(`${copy.Request} ${forgeItemReference(detail)} merged`, {
                  icon: "git-merge",
                });
              });
            }}
          />
        }
      >
        <Txt variant="small" tone="mutedForeground" style={styles.words}>
          {[warning, "Merging can’t be undone from Chef."].filter(Boolean).join(" ")}
        </Txt>
        <Group>
          {allowed.map((entry) => (
            <Row
              key={entry}
              title={mergeMethods[entry].action}
              detail={mergeMethods[entry].description(baseBranch)}
              trail={entry === method ? "check" : undefined}
              onPress={() => setChosen(entry)}
            />
          ))}
        </Group>
      </Sheet>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: {
      marginHorizontal: 16,
      marginTop: 6,
      padding: 14,
      gap: 12,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
    },
    line: { flexDirection: "row", gap: 10, alignItems: "center" },
    fill: { flex: 1, minWidth: 0 },
    words: { paddingHorizontal: 20, paddingBottom: 12 },
  }),
);
