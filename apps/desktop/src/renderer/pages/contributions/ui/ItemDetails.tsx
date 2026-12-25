import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemId, forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { plural } from "@chef/client-runtime/plural";
import type { ForgeItemDetail, ForgeReviewer } from "@chef/domain";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { OwnerIcon } from "../../../features/select-owner";
import { useItemMissions, workingLabel } from "../model/use-item-missions";
import { useRepositoryChoices } from "../model/use-repository-choices";
import { ChoiceSection, DetailSection, labelsNamed } from "./ChoiceSection";
import { useItem } from "./item-context";
import { ItemStateIcon, LabelBadge, Person, PersonAvatar } from "./item-parts";

const reviewerStates: Record<ForgeReviewer["state"], { label: string; color: string }> = {
  waiting: { label: "Waiting", color: "text-muted-foreground" },
  approved: { label: "Approved", color: "text-diff-added-foreground" },
  "changes-requested": { label: "Changes requested", color: "text-destructive" },
  commented: { label: "Commented", color: "text-muted-foreground" },
};

function Reviewer({ name, state }: { name: string; state: ForgeReviewer["state"] }) {
  const { detail } = useItem();
  const { label, color } = reviewerStates[state];

  return (
    <li className="flex min-w-0 items-center justify-between gap-2 text-sm">
      <Person name={name} viewer={detail.viewer.name} you />
      <span className={`inline-flex shrink-0 items-center gap-1 text-xs ${color}`}>
        {state === "approved" && <IconCheck aria-hidden="true" className="size-3.5" />}
        {label}
      </span>
    </li>
  );
}

function Missions() {
  const { detail } = useItem();
  const missionsOf = useItemMissions();
  const missions = missionsOf(
    detail.missions
      .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt))
      .map(({ missionId }) => missionId),
  );

  return (
    <DetailSection title={missions.length === 1 ? "Mission" : "Missions"}>
      {missions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No agent is on this yet</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {missions.map((entry) => (
            <li key={entry.mission.id}>
              <Link
                to="/missions/$missionId"
                params={{ missionId: entry.mission.id }}
                className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
              >
                {entry.owner ? (
                  <OwnerIcon owner={entry.owner} className="size-5" />
                ) : (
                  <IconGitFork aria-hidden="true" className="size-5 shrink-0" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{entry.mission.name}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    {entry.working && <Spinner role={undefined} aria-hidden className="size-3" />}
                    {entry.mission.archivedAt === null ? workingLabel(entry) : "Archived"}
                  </span>
                </span>
                <IconArrowUpRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </DetailSection>
  );
}

function Linked() {
  const { detail } = useItem();
  const issue = detail.kind === "issue";

  return (
    <DetailSection title={issue ? forgeCopy(detail.provider).Requests : "Closes when merged"}>
      {detail.linked.length === 0 ? (
        <p className="text-sm text-muted-foreground">{issue ? "None linked" : "No issue linked"}</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {detail.linked.map((item) => (
            <li key={forgeItemId(item)}>
              <Link
                to="/contributions/$itemId"
                params={{ itemId: forgeItemId(item) }}
                className="flex min-w-0 items-start gap-2 rounded-lg px-2 py-1.5 text-sm outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
              >
                <ItemStateIcon item={item} className="mt-0.5 size-4" />
                <span className="min-w-0 wrap-break-word">
                  {item.title}{" "}
                  <span className="text-muted-foreground">
                    {forgeItemReference(item)}
                    {item.state !== "open"
                      ? ` · ${item.state === "merged" ? "Merged" : "Closed"}`
                      : item.draft
                        ? " · Draft"
                        : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </DetailSection>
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
    <div className="flex min-w-0 flex-col">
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
            <ul className="flex flex-col gap-2">
              {names.map((name) => (
                <Reviewer
                  key={name}
                  name={name}
                  state={reviewers.find((reviewer) => reviewer.name === name)?.state ?? "waiting"}
                />
              ))}
            </ul>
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
        {(names) => (
          <ul className="flex flex-col gap-2 text-sm">
            {names.map((name) => (
              <li key={name}>
                <Person name={name} viewer={viewer.name} you />
              </li>
            ))}
          </ul>
        )}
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
          <ul className="flex flex-wrap gap-1.5">
            {labelsNamed(names, [...labels, ...(choices.load?.choices?.labels ?? [])]).map(
              (label) => (
                <li key={label.name} className="max-w-full">
                  <LabelBadge label={label} />
                </li>
              ),
            )}
          </ul>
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
        {([milestone]) => <p className="text-sm wrap-break-word">{milestone}</p>}
      </ChoiceSection>
      <Linked />
      {detail.kind === "issue" && participants.length > 0 && (
        <DetailSection title="Taking part">
          <ul className="flex flex-wrap gap-1">
            {participants.map((name) => (
              <li key={name}>
                <Tooltip>
                  <TooltipTrigger render={<span className="inline-flex" />}>
                    <PersonAvatar name={name} />
                    <span className="sr-only">{name}</span>
                  </TooltipTrigger>
                  <TooltipContent>{name}</TooltipContent>
                </Tooltip>
              </li>
            ))}
          </ul>
        </DetailSection>
      )}
      {!started && <Missions />}
    </div>
  );
}

export function ItemDetails({ collapsible }: { collapsible: boolean }) {
  const { detail } = useItem();
  const [expanded, setExpanded] = useState(false);
  const summary = detailsSummary(detail);

  return (
    <Collapsible
      open={!collapsible || expanded}
      onOpenChange={setExpanded}
      render={<div className={collapsible ? "min-w-0 rounded-xl border px-4" : "min-w-0"} />}
    >
      {collapsible && (
        <CollapsibleTrigger
          render={
            <button
              type="button"
              className="flex w-full min-w-0 cursor-pointer items-center gap-2 py-3 text-start text-sm outline-none focus-visible:outline-2 focus-visible:outline-ring"
            />
          }
        >
          <span className="font-medium">Details</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{summary}</span>
          <IconDisclosure aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </CollapsibleTrigger>
      )}
      <CollapsibleContent>
        <Fields />
      </CollapsibleContent>
    </Collapsible>
  );
}
