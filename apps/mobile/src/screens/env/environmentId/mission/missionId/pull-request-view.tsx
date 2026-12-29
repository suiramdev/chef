import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "../../../../../ui/controls";
import { Loading, Problem } from "../../../../../ui/feedback";
import { Field } from "../../../../../ui/field";
import { Group, Row } from "../../../../../ui/list";
import { NavBar, Screen } from "../../../../../ui/screen";

export function PullRequestStatusView({
  error,
  onRetry,
}: {
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  return error ? (
    <Problem message={error} onRetry={onRetry} />
  ) : (
    <Loading label="Reading the branch" />
  );
}

export function PullRequestFormView({
  from,
  into,
  title,
  body,
  onTitle,
  onBody,
}: {
  readonly from: string;
  readonly into?: string;
  readonly title: string;
  readonly body: string;
  readonly onTitle: (title: string) => void;
  readonly onBody: (body: string) => void;
}) {
  return (
    <>
      <View style={styles.gap} />
      <Group>
        <Row title="From" value={from} />
        {into === undefined ? null : <Row title="Into" value={into} />}
      </Group>
      <View style={styles.form}>
        <Field label="Title" value={title} onChangeText={onTitle} />
        <Field
          label="Description"
          area
          value={body}
          onChangeText={onBody}
          help="Markdown works here."
        />
      </View>
    </>
  );
}

export function MissionPullRequestView({
  noun,
  busy,
  disabled,
  onCreate,
  children,
}: {
  readonly noun: string;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly onCreate: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Screen
      header={<NavBar title={`New ${noun}`} close />}
      footer={
        <Button label={`Create ${noun}`} busy={busy} disabled={disabled} onPress={onCreate} />
      }
    >
      {children}
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { height: 8 },
  form: { padding: 16, gap: 18 },
});
