import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Chip, ChipStrip, IconButton } from "../../ui/controls";
import { Empty, Loading, Problem } from "../../ui/feedback";
import { Field, SearchField } from "../../ui/field";
import { Group, Note, PlainRows, Row, SectionHeader } from "../../ui/list";

const tabs = [
  { id: "github", label: "GitHub" },
  { id: "gitlab", label: "GitLab" },
  { id: "gitea", label: "Gitea / Codeberg" },
  { id: "forgejo", label: "Forgejo" },
  { id: "url", label: "Git URL" },
  { id: "folder", label: "Folder" },
] as const;

export type SourceTab = (typeof tabs)[number]["id"];

export function AddProjectView({
  named,
  name,
  suggestedName = "My product",
  picked,
  pickedCount,
  tab,
  text,
  server,
  folder = "the projects folder",
  onName,
  onTab,
  onText,
  onAdd,
  children,
}: {
  readonly named: boolean;
  readonly name: string;
  readonly suggestedName?: string;
  readonly picked?: ReactNode;
  readonly pickedCount: number;
  readonly tab: SourceTab;
  readonly text: string;
  readonly server: string;
  readonly folder?: string;
  readonly onName: (name: string) => void;
  readonly onTab: (tab: SourceTab) => void;
  readonly onText: (text: string) => void;
  readonly onAdd: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <>
      {named ? (
        <View style={styles.form}>
          <Field label="Name" value={name} onChangeText={onName} placeholder={suggestedName} />
        </View>
      ) : null}
      {pickedCount > 0 ? (
        <>
          <SectionHeader title="Adding" count={pickedCount} />
          <Group>{picked}</Group>
        </>
      ) : null}
      <SectionHeader title="Repositories" />
      <ChipStrip>
        {tabs.map(({ id, label }) => (
          <Chip key={id} label={label} active={tab === id} onPress={() => onTab(id)} />
        ))}
      </ChipStrip>
      {tab === "url" || tab === "folder" ? (
        <View style={styles.form}>
          <Field
            label={tab === "url" ? "Git URL" : `Folder on ${server}`}
            mono
            value={text}
            onChangeText={onText}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={tab === "url" ? "https://github.com/you/repo.git" : "~/code/my-repo"}
            onSubmitEditing={onAdd}
          />
          <Button label="Add" tone="secondary" disabled={!text.trim()} onPress={onAdd} />
        </View>
      ) : (
        children
      )}
      <Note>
        {tab === "folder"
          ? "A checkout that’s already on that computer."
          : `Cloned into ${folder} on ${server}.`}
      </Note>
    </>
  );
}

export function PickedRepositoryView({
  name,
  place,
  onRemove,
}: {
  readonly name: string;
  readonly place: string;
  readonly onRemove: () => void;
}) {
  return (
    <Row
      icon="git-branch"
      title={name}
      detail={place}
      detailLines={1}
      control={<IconButton icon="close" label={`Remove ${name}`} onPress={onRemove} />}
    />
  );
}

export function ForgeSignedOutView({
  installed,
  onSourceControl,
}: {
  readonly installed: boolean;
  readonly onSourceControl: () => void;
}) {
  return (
    <Empty
      icon="lock"
      title={installed ? "Not signed in on this server" : "Its command-line tool isn’t installed"}
      detail="Use a Git URL, or set it up under Source control."
      action={
        <Button label="Source control" size="sm" tone="secondary" onPress={onSourceControl} />
      }
    />
  );
}

export function RepositoryListView({
  hosts,
  query,
  problem,
  loading = false,
  empty,
  loadingMore = false,
  onQuery,
  onRetry,
  onMore,
  children,
}: {
  readonly hosts?: ReactNode;
  readonly query: string;
  readonly problem?: string | null;
  readonly loading?: boolean;
  readonly empty: boolean;
  readonly loadingMore?: boolean;
  readonly onQuery: (query: string) => void;
  readonly onRetry: () => void;
  readonly onMore?: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <>
      {hosts ? <ChipStrip>{hosts}</ChipStrip> : null}
      <SearchField value={query} onChangeText={onQuery} placeholder="Search repositories" />
      {problem ? (
        <Problem message={problem} onRetry={onRetry} />
      ) : loading ? (
        <Loading label="Loading repositories" />
      ) : empty ? (
        <Empty icon="git-branch" title="No repositories match" />
      ) : (
        <PlainRows>{children}</PlainRows>
      )}
      {onMore ? (
        <View style={styles.search}>
          <Button label="Load more" tone="secondary" busy={loadingMore} onPress={onMore} />
        </View>
      ) : null}
    </>
  );
}

export function ListedRepositoryView({
  name,
  owner,
  picked,
  onPress,
}: {
  readonly name: string;
  readonly owner: string;
  readonly picked: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Row
      icon="git-branch"
      title={name}
      detail={owner}
      trail={picked ? "check" : undefined}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  form: { paddingHorizontal: 16, paddingVertical: 8, gap: 10 },
  search: { paddingHorizontal: 16, paddingVertical: 6 },
});
