import type { ReactNode } from "react";

import { Button } from "../ui/controls";
import { Empty } from "../ui/feedback";
import { SearchField } from "../ui/field";
import { Group, Note, PlainRows, Row, SectionHeader } from "../ui/list";
import { NavBar, Screen } from "../ui/screen";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";

export function ArchivedView({
  query,
  onQuery,
  searching,
  empty,
  children,
  sheet,
}: {
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly searching: boolean;
  readonly empty: boolean;
  readonly children?: ReactNode;
  readonly sheet?: ReactNode;
}) {
  return (
    <Screen header={<NavBar title="Archived" />}>
      <SearchField value={query} onChangeText={onQuery} placeholder="Search archived missions" />
      {empty ? (
        <Empty
          icon="archive"
          title={searching ? "Nothing matches" : "No archived missions"}
          detail={searching ? undefined : "Archive a mission to put it away without deleting it."}
        />
      ) : null}
      {children}
      {empty ? null : (
        <Note>Hold a mission to delete it for good. Settings, Archive prunes old ones.</Note>
      )}
      {sheet}
    </Screen>
  );
}

export function ArchivedServerView({
  title,
  count,
  children,
}: {
  readonly title: string | null;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <>
      {title ? <SectionHeader title={title} count={count} /> : <Txt style={{ height: 6 }} />}
      <PlainRows>{children}</PlainRows>
    </>
  );
}

export function ArchivedMissionRowView({
  name,
  project,
  archived,
  connected,
  onRestore,
  onPress,
  onLongPress,
}: {
  readonly name: string;
  readonly project: string;
  readonly archived: string;
  readonly connected: boolean;
  readonly onRestore: () => void;
  readonly onPress: () => void;
  readonly onLongPress: () => void;
}) {
  return (
    <Row
      title={name}
      detail={`${project}, archived ${archived} ago`}
      control={
        <Button
          label="Restore"
          size="sm"
          tone="secondary"
          disabled={!connected}
          onPress={onRestore}
        />
      }
      onPress={onPress}
      onLongPress={onLongPress}
    />
  );
}

export function ArchivedMissionSheet({
  open,
  name,
  canDelete,
  onClose,
  onRestore,
  onDelete,
}: {
  readonly open: boolean;
  readonly name?: string;
  readonly canDelete: boolean;
  readonly onClose: () => void;
  readonly onRestore: () => void;
  readonly onDelete: () => void;
}) {
  return (
    <Sheet open={open} title={name} onClose={onClose}>
      <Group>
        <Row icon="trash-restore" title="Restore" onPress={onRestore} />
        {canDelete ? (
          <Row
            icon="delete"
            title="Delete permanently"
            detail="This can’t be undone."
            tone="destructive"
            onPress={onDelete}
          />
        ) : null}
      </Group>
    </Sheet>
  );
}
