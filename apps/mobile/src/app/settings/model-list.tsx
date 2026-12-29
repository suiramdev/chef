import {
  modelPreferences,
  type VisibleModel,
  visibleModels,
} from "@chef/client-runtime/agent-models";
import { useState } from "react";

import { providerIdOf } from "../../model/models";
import { useRemote } from "../../model/remote";
import {
  AddModelSheet,
  ListedModelView,
  ModelGroupView,
  ModelListView,
  ModelOptionsSheet,
} from "../../screens/settings/model-list-view";
import { useSave } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Loading, Problem } from "../../ui/feedback";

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
    <ModelListView
      query={query}
      onQuery={setQuery}
      editable={editable}
      onAdd={() => setAdding(true)}
      sheets={
        <>
          <ModelOptionsSheet
            open={opened !== undefined}
            name={opened?.name}
            enabled={opened?.enabled ?? false}
            favorite={opened?.favorite ?? false}
            custom={opened?.custom ?? false}
            onClose={() => setOpen(null)}
            onEnabled={async (enabled) => (opened ? update(opened.id, { enabled }) : false)}
            onFavorite={async (favorite) => (opened ? update(opened.id, { favorite }) : false)}
            onRemove={() => {
              setOpen(null);
              void persist(models.filter((model) => model.id !== opened?.id));
            }}
          />
          <AddModelSheet
            open={adding}
            model={id}
            name={name}
            problem={problem}
            busy={busy}
            onModel={setId}
            onName={setName}
            onClose={() => setAdding(false)}
            onAdd={() =>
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
        </>
      }
    >
      {groups.map((group) =>
        group.models.length === 0 ? null : (
          <ModelGroupView key={group.title} title={group.title} count={group.models.length}>
            {group.models.map((model) => (
              <ListedModelView
                key={model.id}
                provider={providerIdOf(model.id)}
                name={model.name}
                model={model.id}
                enabled={model.enabled}
                onPress={editable ? () => setOpen(model.id) : undefined}
              />
            ))}
          </ModelGroupView>
        ),
      )}
    </ModelListView>
  );
}

export default function ModelListScreen() {
  return (
    <ServerPageScreen title="Models in the picker">
      {(page) => <ModelList {...page} />}
    </ServerPageScreen>
  );
}
