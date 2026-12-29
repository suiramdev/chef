import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Button } from "../ui/controls";
import { Empty, Loading, Problem } from "../ui/feedback";
import { Group, Row, SectionHeader } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { CheckMark } from "./parts";

const states = { pending: "Running", success: "Passed", failure: "Failed", skipped: "Skipped" };

export function CheckLogView({
  log,
  error,
  onRetry,
}: {
  readonly log?: string | null;
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  if (error) return <Problem message={error} onRetry={onRetry} />;
  if (log === undefined) return <Loading label="Reading the log" />;

  return log === null ? (
    <Empty icon="terminal" title="There’s no log to show here" />
  ) : (
    <ScrollView horizontal contentContainerStyle={styles.log}>
      <Txt variant="mono" selectable>
        {log}
      </Txt>
    </ScrollView>
  );
}

export function CheckRowView({
  state,
  name,
  duration,
  onOpen,
}: {
  readonly state: keyof typeof states;
  readonly name: string;
  readonly duration?: string;
  readonly onOpen?: () => void;
}) {
  return (
    <Row
      media={<CheckMark state={state} />}
      title={name}
      value={duration ?? states[state]}
      trail={onOpen ? "forward" : undefined}
      onPress={onOpen}
    />
  );
}

export function CheckStageView({
  title,
  count,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <View>
      <SectionHeader title={title} count={count} />
      <Group>{children}</Group>
    </View>
  );
}

export function CheckSheetView({
  open,
  title,
  onOpenWeb,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title?: string;
  readonly onOpenWeb: () => void;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <Button
          label="Open on the web"
          tone="secondary"
          icon="arrow-up-right"
          onPress={onOpenWeb}
        />
      }
    >
      {children}
    </Sheet>
  );
}

export function ChecksView({
  failed = false,
  retrying,
  busy,
  sheet,
  onFix,
  onRetry,
  children,
}: {
  readonly failed?: boolean;
  readonly retrying?: boolean;
  readonly busy?: boolean;
  readonly sheet?: ReactNode;
  readonly onFix?: () => void;
  readonly onRetry?: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <View>
      {failed ? (
        <View style={styles.actions}>
          {onFix ? <Button label="Fix in a mission" size="sm" onPress={onFix} /> : null}
          {onRetry ? (
            <Button
              label="Run failed again"
              icon="retry"
              size="sm"
              tone="secondary"
              busy={retrying}
              disabled={busy}
              onPress={onRetry}
            />
          ) : null}
        </View>
      ) : null}
      {children}
      {sheet}
    </View>
  );
}

export function NoChecksView() {
  return <Empty icon="checklist" title="No checks on this commit" />;
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 6 },
  log: { paddingHorizontal: 16, paddingVertical: 8 },
});
