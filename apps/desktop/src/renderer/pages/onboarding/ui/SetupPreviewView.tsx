import { Elevated } from "@chef/ui/fluid/elevated";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconStore } from "@pixilui/icons/react/store";
import type { ReactNode } from "react";

import chefLogo from "../../../../../assets/chef.svg";

export function PreviewRowView({
  icon,
  label,
  active = false,
  pending = false,
}: {
  icon?: ReactNode;
  label: string;
  active?: boolean;
  pending?: boolean;
}) {
  return (
    <div
      data-active={active || undefined}
      data-pending={pending || undefined}
      className="flex h-7 min-w-0 items-center gap-2 rounded-control border border-transparent px-2 text-body data-active:bg-accent data-pending:border-dashed data-pending:border-border data-pending:text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0"
    >
      {icon}
      <span className="truncate">{label}</span>
    </div>
  );
}

export function PreviewEmptyView() {
  return <p className="px-2 text-body text-muted-foreground">None yet</p>;
}

export function SetupPreviewView({
  agents,
  missions,
  children,
}: {
  agents: ReactNode;
  missions: ReactNode;
  children: ReactNode;
}) {
  return (
    <div aria-hidden="true" inert className="absolute inset-x-10 top-22 -bottom-8 flex">
      <Elevated
        offset={3}
        shadowLevel={6}
        className="flex min-w-0 flex-1 overflow-hidden rounded-container"
      >
        <div className="flex w-44 shrink-0 flex-col gap-4 bg-sidebar px-2 pt-3">
          <div className="flex h-7 items-center gap-2 px-1.5 text-title weight-semibold">
            <img src={chefLogo} alt="" width={20} height={20} className="size-5 dark:invert" />
            chef.
          </div>
          <div className="flex flex-col gap-0.5">
            <PreviewRowView icon={<IconEdit />} label="New mission" />
            <PreviewRowView icon={<IconPullRequest />} label="Contributions" />
            <PreviewRowView icon={<IconStore />} label="Marketplace" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="px-2 text-caption text-muted-foreground">Agents</p>
            {agents}
          </div>
          <div className="flex flex-col gap-1">
            <p className="px-2 text-caption text-muted-foreground">Missions</p>
            {missions}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 bg-sidebar pt-2 pr-2">
          <div className="min-w-0 flex-1 rounded-t-container border border-b-0 bg-background px-5">
            {children}
          </div>
        </div>
      </Elevated>
    </div>
  );
}

export function PreviewComposerView({
  project,
  model,
  placeholder = "What would you like to work on?",
}: {
  project?: string;
  model: string;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-5 pt-30">
      <p className="text-center text-title weight-bold text-balance">
        {project ? `What should we build in ${project}?` : "What should we build?"}
      </p>
      <PreviewMessageBoxView model={model} placeholder={placeholder} />
    </div>
  );
}

export function PreviewMessageBoxView({
  model,
  placeholder,
}: {
  model: string;
  placeholder: string;
}) {
  return (
    <Elevated
      offset={2}
      shadowLevel={3}
      className="flex h-32 flex-col justify-between rounded-container p-3"
    >
      <p className="px-1 text-body text-muted-foreground">{placeholder}</p>
      <div className="flex items-center justify-between gap-2 pl-1">
        <span className="truncate text-body">{model}</span>
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground [&_svg]:size-4">
          <IconArrowUp />
        </span>
      </div>
    </Elevated>
  );
}

export function PreviewAgentView({
  avatar,
  name,
  description,
  children,
}: {
  avatar: ReactNode;
  name: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 pt-12 text-center">
      {avatar}
      <p className="text-title weight-bold">{name}</p>
      <p className="line-clamp-4 text-body text-pretty text-muted-foreground">{description}</p>
      {children && <div className="w-full pt-3 text-left">{children}</div>}
    </div>
  );
}

function Did({ verb, target }: { verb: string; target: string }) {
  return (
    <p className="flex items-center gap-2 text-body text-muted-foreground [&>svg]:size-3.5">
      <IconCheck />
      {verb}
      <code className="truncate font-mono text-caption text-foreground">{target}</code>
    </p>
  );
}

const requests = {
  ask: { command: "bun test", reason: "It runs the tests in this copy of the project." },
  auto: { command: "git push --force", reason: "It rewrites the branch on GitHub." },
  yolo: undefined,
} as const;

export function PreviewApprovalView({ mode }: { mode: keyof typeof requests }) {
  const request = requests[mode];

  return (
    <div className="flex flex-col gap-4 pt-8">
      <p className="ml-auto max-w-4/5 rounded-container bg-accent px-3.5 py-2.5 text-body">
        Scale the ingredients with the servings, then update my branch.
      </p>
      <div className="flex flex-col gap-2">
        <Did verb="Edited" target="src/scale.ts" />
        {mode !== "ask" && <Did verb="Ran" target="bun test" />}
        {mode === "yolo" && <Did verb="Ran" target="git push --force" />}
      </div>
      {request && (
        <Elevated
          offset={2}
          shadowLevel={4}
          className="flex flex-col gap-2.5 rounded-container p-3"
        >
          <div>
            <p className="text-body weight-semibold">Run this command?</p>
            <p className="text-caption text-muted-foreground">{request.reason}</p>
          </div>
          <code className="rounded-control bg-muted px-2.5 py-2 font-mono text-caption">
            {request.command}
          </code>
          <div className="flex items-center justify-end gap-3 text-body">
            <span>Deny</span>
            <span className="rounded-control bg-primary px-3 py-1 text-primary-foreground">
              Allow once
            </span>
          </div>
        </Elevated>
      )}
    </div>
  );
}
