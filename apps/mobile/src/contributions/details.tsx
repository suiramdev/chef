import type { ForgeItemDetail, ForgeRepositoryTarget } from "@chef/domain";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { EnvironmentView } from "../model/environments";
import { useRemote } from "../model/remote";
import { allows } from "../model/use-environments";
import { openMission } from "../model/use-mission-actions";
import { Icon } from "../ui/icon";
import { Group, Row, SectionHeader } from "../ui/list";
import { MultiPickSheet, PickSheet } from "../ui/pick-sheet";
import { type ItemActions, openItem } from "./forge";
import { itemLook, LabelBadge, Labels } from "./parts";

export type ChoiceField = "reviewers" | "assignees" | "labels" | "milestone";

export type Choices = Readonly<Record<ChoiceField, ReadonlyArray<string>>>;

const titles = {
  reviewers: "Reviewers",
  assignees: "Assignees",
  labels: "Labels",
  milestone: "Milestone",
} as const satisfies Record<ChoiceField, string>;

const same = (left: ReadonlyArray<string>, right: ReadonlyArray<string>) =>
  left.length === right.length && left.every((name) => right.includes(name));

export function ChoiceRows({
  environment,
  target,
  fields,
  values,
  editable,
  onChange,
}: {
  readonly environment: EnvironmentView;
  readonly target: ForgeRepositoryTarget;
  readonly fields: ReadonlyArray<ChoiceField>;
  readonly values: Choices;
  readonly editable: boolean;
  readonly onChange: (field: ChoiceField, names: ReadonlyArray<string>) => void;
}) {
  const [open, setOpen] = useState<ChoiceField | null>(null);
  const { provider, hostname, repository } = target;
  const remote = useRemote(
    environment.key,
    editable
      ? { type: "forge-repository-choices", repository: { provider, hostname, repository } }
      : null,
    "forge-repository-choices",
    { timeoutMs: 45_000 },
  );

  const choices = remote.value?.choices;
  const empty = remote.error ?? (choices ? "Nothing to choose from." : "Loading…");
  const offered = (field: ChoiceField) => [
    ...new Set([
      ...values[field],
      ...(field === "labels"
        ? (choices?.labels.map((label) => label.name) ?? [])
        : field === "milestone"
          ? (choices?.milestones ?? [])
          : (choices?.people ?? [])),
    ]),
  ];

  return (
    <>
      <Group>
        {fields.map((field) => (
          <Row
            key={field}
            title={titles[field]}
            value={values[field].join(", ") || "None"}
            trail={editable ? "forward" : undefined}
            onPress={editable ? () => setOpen(field) : undefined}
          />
        ))}
      </Group>
      {fields.map((field) =>
        field === "milestone" ? (
          <PickSheet<string | null>
            key={field}
            open={open === field}
            title={titles[field]}
            empty={empty}
            value={values.milestone[0] ?? null}
            options={[
              { value: null, label: "None" },
              ...offered(field).map((name) => ({ value: name, label: name })),
            ]}
            onClose={() => setOpen(null)}
            onPick={(name) => {
              setOpen(null);
              onChange(field, name === null ? [] : [name]);
            }}
          />
        ) : (
          <MultiPickSheet
            key={field}
            open={open === field}
            title={titles[field]}
            search={`Search ${titles[field].toLowerCase()}`}
            empty={empty}
            values={values[field]}
            options={offered(field).map((name) => ({ value: name, label: name }))}
            onClose={(names) => {
              setOpen(null);

              if (!same(names, values[field])) onChange(field, names);
            }}
          />
        ),
      )}
    </>
  );
}

export function Details({
  environment,
  detail,
  item,
}: {
  readonly environment: EnvironmentView;
  readonly detail: ForgeItemDetail;
  readonly item: ItemActions;
}) {
  const { pullRequest } = detail;
  const editable = allows(environment, "git") && detail.viewer.canWrite;
  const missions = detail.missions.flatMap(({ missionId }) => {
    const mission = environment.snapshot?.missions.find((entry) => entry.id === missionId);

    return mission ? [mission] : [];
  });

  const values: Choices = {
    reviewers: pullRequest?.reviewers.map((reviewer) => reviewer.name) ?? [],
    assignees: detail.assignees,
    labels: detail.labels.map((label) => label.name),
    milestone: detail.milestone ? [detail.milestone] : [],
  };

  const save = (field: ChoiceField, names: ReadonlyArray<string>) => {
    switch (field) {
      case "reviewers":
        return item.act({ type: "set-reviewers", reviewers: names });
      case "assignees":
        return item.act({ type: "set-assignees", assignees: names });
      case "labels":
        return item.act({ type: "set-labels", labels: names });
      case "milestone":
        return item.act({ type: "set-milestone", milestone: names[0] ?? null });
    }
  };

  return (
    <View>
      {detail.labels.length > 0 ? (
        <View style={styles.labels}>
          <Labels>
            {detail.labels.map((label) => (
              <LabelBadge key={label.name} label={label} />
            ))}
          </Labels>
        </View>
      ) : null}
      <ChoiceRows
        environment={environment}
        target={detail}
        editable={editable}
        fields={
          pullRequest
            ? ["reviewers", "assignees", "labels", "milestone"]
            : ["assignees", "labels", "milestone"]
        }
        values={values}
        onChange={(field, names) => void save(field, names)}
      />
      {missions.length > 0 ? (
        <>
          <SectionHeader title="Missions" />
          <Group>
            {missions.map((mission) => (
              <Row
                key={mission.id}
                icon="chat"
                title={mission.name}
                trail="forward"
                onPress={() =>
                  openMission(environment.environmentId ?? environment.key, mission.id)
                }
              />
            ))}
          </Group>
        </>
      ) : null}
      {detail.linked.length > 0 ? (
        <>
          <SectionHeader title="Linked" />
          <Group>
            {detail.linked.map((linked) => {
              const look = itemLook(linked);

              return (
                <Row
                  key={linked.url}
                  media={<Icon icon={look.icon} size={19} tone={look.tone} />}
                  title={linked.title}
                  detail={`${linked.repository} #${linked.number}`}
                  trail="forward"
                  onPress={() => openItem(environment, linked)}
                />
              );
            })}
          </Group>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ labels: { paddingHorizontal: 16, paddingBottom: 12 } });
