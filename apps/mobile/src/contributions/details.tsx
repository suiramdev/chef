import type { ForgeItemDetail, ForgeRepositoryTarget } from "@chef/domain";
import { useState } from "react";

import type { EnvironmentView } from "../model/environments";
import { useRemote } from "../model/remote";
import { allows } from "../model/use-environments";
import { openMission } from "../model/use-mission-actions";
import { Row } from "../ui/list";
import { MultiPickSheet, PickSheet } from "../ui/pick-sheet";
import { ChoiceRowsView, ChoiceRowView, DetailsView, LinkedRowView } from "./details-view";
import { type ItemActions, openItem } from "./forge";
import { itemLook, LabelBadge } from "./parts";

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
    <ChoiceRowsView
      sheets={fields.map((field) =>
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
    >
      {fields.map((field) => (
        <ChoiceRowView
          key={field}
          title={titles[field]}
          value={values[field].join(", ")}
          onOpen={editable ? () => setOpen(field) : undefined}
        />
      ))}
    </ChoiceRowsView>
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
    <DetailsView
      labels={
        detail.labels.length > 0
          ? detail.labels.map((label) => (
              <LabelBadge key={label.name} name={label.name} color={label.color} />
            ))
          : null
      }
      missions={
        missions.length > 0
          ? missions.map((mission) => (
              <Row
                key={mission.id}
                icon="chat"
                title={mission.name}
                trail="forward"
                onPress={() =>
                  openMission(environment.environmentId ?? environment.key, mission.id)
                }
              />
            ))
          : null
      }
      linked={
        detail.linked.length > 0
          ? detail.linked.map((linked) => {
              const look = itemLook(linked);

              return (
                <LinkedRowView
                  key={linked.url}
                  icon={look.icon}
                  tone={look.tone}
                  title={linked.title}
                  repository={linked.repository}
                  number={linked.number}
                  onOpen={() => openItem(environment, linked)}
                />
              );
            })
          : null
      }
    >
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
    </DetailsView>
  );
}
