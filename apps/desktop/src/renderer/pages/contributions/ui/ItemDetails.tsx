import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemId, forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { plural } from "@chef/client-runtime/plural";
import type { ForgeItemDetail } from "@chef/domain";
import { useState } from "react";

import { OwnerIcon } from "../../../features/select-owner";
import { MissionBadges } from "../../../shared/plugins";
import { useItemMissions, workingLabel } from "../model/use-item-missions";
import { useRepositoryChoices } from "../model/use-repository-choices";
import { ChoiceSection, labelsNamed } from "./ChoiceSection";
import { LabelsView, LabelView, MilestoneView, PeopleView } from "./ChoiceSectionView";
import { useItem } from "./item-context";
import {
  FieldsView,
  ItemDetailsView,
  LinkedItemView,
  LinkedView,
  MissionLinkView,
  MissionsView,
  ParticipantsView,
  ReviewersView,
  ReviewerView,
} from "./ItemDetailsView";

function Missions() {
  const { detail } = useItem();
  const missionsOf = useItemMissions();
  const missions = missionsOf(
    detail.missions
      .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt))
      .map(({ missionId }) => missionId),
  );

  return (
    <MissionsView count={missions.length}>
      {missions.map((entry) => (
        <MissionLinkView
          key={entry.mission.id}
          missionId={entry.mission.id}
          name={entry.mission.name}
          status={entry.mission.archivedAt === null ? workingLabel(entry) : "Archived"}
          working={entry.working}
          badges={<MissionBadges mission={entry.mission} />}
          agentIcon={entry.owner && <OwnerIcon owner={entry.owner} className="size-5" />}
        />
      ))}
    </MissionsView>
  );
}

function Linked() {
  const { detail } = useItem();
  const issue = detail.kind === "issue";

  return (
    <LinkedView
      title={issue ? forgeCopy(detail.provider).Requests : "Closes when merged"}
      empty={issue ? "None linked" : "No issue linked"}
    >
      {detail.linked.length > 0 &&
        detail.linked.map((item) => (
          <LinkedItemView
            key={forgeItemId(item)}
            itemId={forgeItemId(item)}
            title={item.title}
            reference={forgeItemReference(item)}
            kind={item.kind}
            state={item.state}
            draft={item.draft}
          />
        ))}
    </LinkedView>
  );
}

function detailsSummary({
  pullRequest,
  assignees,
  labels,
  milestone,
  linked,
  kind,
}: ForgeItemDetail): string {
  const reviewers = pullRequest?.reviewers.length ?? 0;

  return [
    reviewers > 0 && plural(reviewers, "reviewer"),
    !pullRequest && assignees.length > 0 && plural(assignees.length, "assignee"),
    labels.length > 0 && plural(labels.length, "label"),
    milestone && `milestone ${milestone}`,
    kind === "pull-request" &&
      linked.length > 0 &&
      `closes ${linked.map(forgeItemReference).join(", ")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

function Fields() {
  const { detail, act, announce } = useItem();
  const choices = useRepositoryChoices();
  const { provider, hostname, repository, pullRequest, viewer, labels, participants } = detail;
  const target = { provider, hostname, repository };
  const reviewers = pullRequest?.reviewers ?? [];
  const requestedReviewers = (names: ReadonlyArray<string>) =>
    provider === "github"
      ? names.filter((name) => {
          const known = reviewers.find((reviewer) => reviewer.name === name);

          return !known || known.state === "waiting";
        })
      : names;

  const started = detail.missions.length > 0;
  const editing = viewer.canWrite;

  return (
    <FieldsView>
      {started && <Missions />}
      {pullRequest && (
        <ChoiceSection
          field="reviewers"
          names={reviewers.map((reviewer) => reviewer.name)}
          target={target}
          choices={choices}
          exclude={detail.author}
          onSave={
            editing && detail.state === "open"
              ? async (names) => {
                  await act({ type: "set-reviewers", reviewers: requestedReviewers(names) });
                  announce("Reviewers changed.");
                }
              : undefined
          }
        >
          {(names) => (
            <ReviewersView>
              {names.map((name) => (
                <ReviewerView
                  key={name}
                  name={name}
                  viewer={viewer.name}
                  state={reviewers.find((reviewer) => reviewer.name === name)?.state ?? "waiting"}
                />
              ))}
            </ReviewersView>
          )}
        </ChoiceSection>
      )}
      <ChoiceSection
        field="assignees"
        names={detail.assignees}
        target={target}
        choices={choices}
        onSave={
          editing
            ? async (names) => {
                await act({ type: "set-assignees", assignees: names });
                announce("Assignees changed.");
              }
            : undefined
        }
      >
        {(names) => <PeopleView names={names} viewer={viewer.name} />}
      </ChoiceSection>
      <ChoiceSection
        field="labels"
        names={labels.map((label) => label.name)}
        target={target}
        choices={choices}
        onSave={
          editing
            ? async (names) => {
                await act({ type: "set-labels", labels: names });
                announce("Labels changed.");
              }
            : undefined
        }
      >
        {(names) => (
          <LabelsView>
            {labelsNamed(names, [...labels, ...(choices.load?.choices?.labels ?? [])]).map(
              ({ name, color }) => (
                <LabelView key={name} name={name} color={color} />
              ),
            )}
          </LabelsView>
        )}
      </ChoiceSection>
      <ChoiceSection
        field="milestone"
        names={detail.milestone ? [detail.milestone] : []}
        target={target}
        choices={choices}
        onSave={
          editing
            ? async ([milestone]) => {
                await act({ type: "set-milestone", milestone: milestone ?? null });
                announce("Milestone changed.");
              }
            : undefined
        }
      >
        {([milestone]) => <MilestoneView name={milestone} />}
      </ChoiceSection>
      <Linked />
      {detail.kind === "issue" && participants.length > 0 && (
        <ParticipantsView names={participants} />
      )}
      {!started && <Missions />}
    </FieldsView>
  );
}

export function ItemDetails({ collapsible }: { collapsible: boolean }) {
  const { detail } = useItem();
  const [expanded, setExpanded] = useState(false);
  const summary = detailsSummary(detail);

  return (
    <ItemDetailsView
      collapsible={collapsible}
      expanded={expanded}
      summary={summary}
      onExpandedChange={setExpanded}
    >
      <Fields />
    </ItemDetailsView>
  );
}
