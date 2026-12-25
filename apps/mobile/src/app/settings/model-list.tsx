import {
  modelPreferences,
  type VisibleModel,
  visibleModels,
} from "@chef/client-runtime/agent-models";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { providerIdOf } from "../../model/models";
import { useRemote } from "../../model/remote";
import { SwitchRow, useSave } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Button } from "../../ui/controls";
import { Loading, Problem } from "../../ui/feedback";
import { Field, SearchField } from "../../ui/field";
import { Group, Row, SectionHeader } from "../../ui/list";
import { ProviderLogo } from "../../ui/provider-logo";
import { Sheet } from "../../ui/sheet";

function ModelList({ environment, snapshot, editable }: ServerPage) {
  const [account] = snapshot.agentAccounts;
  const settings = snapshot.agentAccountSettings.find(
    (entry) => entry.agentAccountId === account?.id,
  );

  const remote = useRemote(
    environment.key,
    account ? { type: "agent-account-models", agentAccountId: account.id } : null,
    "agent-account-models",
    { timeoutMs: 30_000 },
  );

  const { busy, save } = useSave(environment.key);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [id, setId] = useState("");
  const [name, setName] = useState("");

  if (remote.error && !remote.value)
    return <Problem message={remote.error} onRetry={() => void remote.refresh()} />;

  if (!remote.value || !settings) return <Loading label="Loading models" />;

  const models = visibleModels(remote.value.models, settings.models);
  const shown = models.filter((model) =>
    `${model.name} ${model.id}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const persist = (next: ReadonlyArray<VisibleModel>) =>
    save({
      type: "set-agent-account-models",
      agentAccountId: settings.agentAccountId,
      models: modelPreferences(next),
    });

  const update = (wanted: string, change: Partial<VisibleModel>) =>
    persist(models.map((model) => (model.id === wanted ? { ...model, ...change } : model)));

  const opened = models.find((model) => model.id === open);
  const newId = id.trim();
  const problem = /\s/.test(newId)
    ? "Model IDs can’t contain spaces."
    : models.some((model) => model.id === newId)
      ? "You already have this model."
      : null;

  const groups = [
    { title: "Favorites", models: shown.filter((model) => model.favorite) },
    { title: "Models", models: shown.filter((model) => !model.favorite) },
  ];

  return (
    <>
      <SearchField value={query} onChangeText={setQuery} placeholder="Search models" />
      {groups.map((group) =>
        group.models.length === 0 ? null : (
          <View key={group.title}>
            <SectionHeader title={group.title} count={group.models.length} />
            <Group>
              {group.models.map((model) => (
                <Row
                  key={model.id}
                  media={<ProviderLogo provider={providerIdOf(model.id)} />}
                  title={model.name}
                  detail={model.id}
                  value={model.enabled ? undefined : "Hidden"}
                  tone={model.enabled ? "default" : "dim"}
                  trail={editable ? "forward" : undefined}
                  onPress={editable ? () => setOpen(model.id) : undefined}
                />
              ))}
            </Group>
          </View>
        ),
      )}
      {editable ? (
        <>
          <View style={styles.gap} />
          <Group>
            <Row icon="add" title="Add custom model" onPress={() => setAdding(true)} />
          </Group>
        </>
      ) : null}
      <Sheet open={opened !== undefined} title={opened?.name} onClose={() => setOpen(null)}>
        {opened ? (
          <Group>
            <SwitchRow
              title="Show in the picker"
              value={opened.enabled}
              onChange={(enabled) => update(opened.id, { enabled })}
            />
            <SwitchRow
              title="Favorite"
              detail="Listed first"
              value={opened.favorite}
              onChange={(favorite) => update(opened.id, { favorite })}
            />
            {opened.custom ? (
              <Row
                title="Remove"
                tone="destructive"
                icon="delete"
                onPress={() => {
                  setOpen(null);
                  void persist(models.filter((model) => model.id !== opened.id));
                }}
              />
            ) : null}
          </Group>
        ) : null}
      </Sheet>
      <Sheet
        open={adding}
        title="Add custom model"
        onClose={() => setAdding(false)}
        footer={
          <Button
            label="Add"
            busy={busy}
            disabled={!newId || problem !== null}
            onPress={() =>
              void persist([
                ...models,
                {
                  id: newId,
                  name: name.trim() || newId,
                  description: "",
                  custom: true,
                  favorite: false,
                  enabled: true,
                  reasoning: false,
                  effortLevels: [],
                },
              ]).then((done) => {
                if (!done) return;
                setAdding(false);
                setId("");
                setName("");
              })
            }
          />
        }
      >
        <View style={styles.form}>
          <Field
            label="Model ID"
            value={id}
            onChangeText={setId}
            maxLength={256}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="provider/model"
            error={problem}
          />
          <Field label="Name" value={name} onChangeText={setName} maxLength={128} />
        </View>
      </Sheet>
    </>
  );
}

export default function ModelListScreen() {
  return (
    <ServerPageScreen title="Models in the picker">
      {(page) => <ModelList {...page} />}
    </ServerPageScreen>
  );
}

const styles = StyleSheet.create({
  gap: { height: 14 },
  form: { paddingHorizontal: 16, gap: 14 },
});
