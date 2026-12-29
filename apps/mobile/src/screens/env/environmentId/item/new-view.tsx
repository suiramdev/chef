import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, IconButton, Switch } from "../../../../ui/controls";
import { LineCount } from "../../../../ui/diff-lines-view";
import { Banner, Empty } from "../../../../ui/feedback";
import { Field } from "../../../../ui/field";
import { Group, Note, Row } from "../../../../ui/list";
import { NavBar, Screen } from "../../../../ui/screen";

export function NoPullRequestView({
  reason,
}: {
  readonly reason: "no-repository" | "not-connected";
}) {
  return (
    <Screen header={<NavBar title="New pull request" close />}>
      {reason === "no-repository" ? (
        <Empty
          icon="pull-request"
          title="No GitHub or GitLab repository yet"
          detail="Add a project with one to open a pull request from here."
        />
      ) : (
        <Empty icon="laptop" title="This server isn’t connected" />
      )}
    </Screen>
  );
}

export function RepositoryProblemView({
  error,
  onRetry,
}: {
  readonly error: string;
  readonly onRetry: () => void;
}) {
  return (
    <View style={styles.banner}>
      <Banner
        tone="bad"
        icon="warning"
        title="Couldn’t read the repository"
        detail={error}
        action={<Button label="Retry" size="sm" tone="secondary" onPress={onRetry} />}
      />
    </View>
  );
}

export function ComparisonView({
  commits,
  files,
  additions,
  deletions,
  unpublished = false,
}: {
  readonly commits: string;
  readonly files: string;
  readonly additions: number;
  readonly deletions: number;
  readonly unpublished?: boolean;
}) {
  return (
    <View style={styles.compared}>
      <Note>
        {`${commits}, ${files}${unpublished ? ". Creating it publishes this branch." : ""}`}
      </Note>
      <LineCount additions={additions} deletions={deletions} />
    </View>
  );
}

export function NewPullRequestView({
  noun,
  server,
  repository,
  from,
  into,
  comparison,
  title,
  body,
  bodyLimit,
  draft,
  writing = false,
  creating,
  disabled,
  writeDisabled,
  sheets,
  onRepository,
  onFrom,
  onInto,
  onTitle,
  onBody,
  onDraft,
  onWrite,
  onCreate,
  children,
}: {
  readonly noun: string;
  readonly server: string;
  readonly repository: string;
  readonly from: string;
  readonly into: string;
  readonly comparison?: ReactNode;
  readonly title: string;
  readonly body: string;
  readonly bodyLimit: number;
  readonly draft: boolean;
  readonly writing?: boolean;
  readonly creating?: boolean;
  readonly disabled?: boolean;
  readonly writeDisabled?: boolean;
  readonly sheets?: ReactNode;
  readonly onRepository: () => void;
  readonly onFrom: () => void;
  readonly onInto: () => void;
  readonly onTitle: (title: string) => void;
  readonly onBody: (body: string) => void;
  readonly onDraft: (draft: boolean) => void;
  readonly onWrite?: () => void;
  readonly onCreate: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Screen
      header={<NavBar title={`New ${noun}`} subtitle={server} close />}
      footer={
        <Button
          label={draft ? "Create draft" : `Create ${noun}`}
          busy={creating}
          disabled={disabled}
          onPress={onCreate}
        />
      }
    >
      <View style={styles.gap} />
      <Group>
        <Row title="Repository" value={repository} trail="forward" onPress={onRepository} />
        <Row title="From" value={from} trail="forward" onPress={onFrom} />
        <Row title="Into" value={into} trail="forward" onPress={onInto} />
      </Group>
      {comparison}
      <View style={styles.form}>
        <Field
          label="Title"
          value={title}
          onChangeText={onTitle}
          editable={!writing}
          action={
            onWrite ? (
              <IconButton
                icon="enhance"
                label="Write with AI"
                busy={writing}
                disabled={writeDisabled}
                onPress={onWrite}
              />
            ) : undefined
          }
        />
        <Field
          label="Description"
          area
          value={body}
          onChangeText={onBody}
          editable={!writing}
          error={
            body.length > bodyLimit
              ? `Shorten it to ${bodyLimit.toLocaleString("en-US")} characters.`
              : null
          }
        />
      </View>
      <Group>
        <Row
          title="Draft"
          detail="Nobody is asked to review it yet"
          control={<Switch label="Draft" value={draft} onChange={onDraft} />}
        />
      </Group>
      <View style={styles.gap} />
      {children}
      {sheets}
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { height: 12 },
  banner: { paddingHorizontal: 16, paddingTop: 12 },
  compared: { flexDirection: "row", alignItems: "flex-end" },
  form: { padding: 16, gap: 18 },
});
