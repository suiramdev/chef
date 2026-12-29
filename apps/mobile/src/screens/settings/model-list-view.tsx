import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { SwitchRow } from "../../settings/parts";
import { Button } from "../../ui/controls";
import { Field, SearchField } from "../../ui/field";
import { Group, Row, SectionHeader } from "../../ui/list";
import { ProviderLogo } from "../../ui/provider-logo";
import { Sheet } from "../../ui/sheet";

export function ModelListView({
  query,
  onQuery,
  editable,
  onAdd,
  children,
  sheets,
}: {
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly editable: boolean;
  readonly onAdd: () => void;
  readonly children?: ReactNode;
  readonly sheets?: ReactNode;
}) {
  return (
    <>
      <SearchField value={query} onChangeText={onQuery} placeholder="Search models" />
      {children}
      {editable ? (
        <>
          <View style={styles.gap} />
          <Group>
            <Row icon="add" title="Add custom model" onPress={onAdd} />
          </Group>
        </>
      ) : null}
      {sheets}
    </>
  );
}

export function ModelGroupView({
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

export function ListedModelView({
  provider,
  name,
  model,
  enabled,
  onPress,
}: {
  readonly provider: string;
  readonly name: string;
  readonly model: string;
  readonly enabled: boolean;
  readonly onPress?: () => void;
}) {
  return (
    <Row
      media={<ProviderLogo provider={provider} />}
      title={name}
      detail={model}
      value={enabled ? undefined : "Hidden"}
      tone={enabled ? "default" : "dim"}
      trail={onPress ? "forward" : undefined}
      onPress={onPress}
    />
  );
}

export function ModelOptionsSheet({
  open,
  name,
  enabled,
  favorite,
  custom,
  onEnabled,
  onFavorite,
  onRemove,
  onClose,
}: {
  readonly open: boolean;
  readonly name?: string;
  readonly enabled: boolean;
  readonly favorite: boolean;
  readonly custom: boolean;
  readonly onEnabled: (enabled: boolean) => Promise<boolean>;
  readonly onFavorite: (favorite: boolean) => Promise<boolean>;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} title={name} onClose={onClose}>
      {open ? (
        <Group>
          <SwitchRow title="Show in the picker" value={enabled} onChange={onEnabled} />
          <SwitchRow
            title="Favorite"
            detail="Listed first"
            value={favorite}
            onChange={onFavorite}
          />
          {custom ? (
            <Row title="Remove" tone="destructive" icon="delete" onPress={onRemove} />
          ) : null}
        </Group>
      ) : null}
    </Sheet>
  );
}

export function AddModelSheet({
  open,
  model,
  name,
  problem,
  busy = false,
  onModel,
  onName,
  onAdd,
  onClose,
}: {
  readonly open: boolean;
  readonly model: string;
  readonly name: string;
  readonly problem: string | null;
  readonly busy?: boolean;
  readonly onModel: (model: string) => void;
  readonly onName: (name: string) => void;
  readonly onAdd: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title="Add custom model"
      onClose={onClose}
      footer={
        <Button
          label="Add"
          busy={busy}
          disabled={!model.trim() || problem !== null}
          onPress={onAdd}
        />
      }
    >
      <View style={styles.form}>
        <Field
          label="Model ID"
          value={model}
          onChangeText={onModel}
          maxLength={256}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="provider/model"
          error={problem}
        />
        <Field label="Name" value={name} onChangeText={onName} maxLength={128} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { height: 14 },
  form: { paddingHorizontal: 16, gap: 14 },
});
