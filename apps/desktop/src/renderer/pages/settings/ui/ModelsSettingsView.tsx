import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconKey } from "@pixilui/icons/react/key";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { SettingsCard, SettingsPage } from "./SettingsLayout";

export function ModelsSettingsView({
  onAdd,
  dialog,
  children,
}: {
  onAdd?(): void;
  dialog?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      title="Models"
      description="What Chef runs on, and what it switches to when a quota runs out."
      actions={
        onAdd && (
          <Button type="button" onClick={onAdd}>
            <IconAdd aria-hidden="true" data-icon="inline-start" />
            Add account
          </Button>
        )
      }
    >
      {children}
      {dialog}
    </SettingsPage>
  );
}

export function ModelsUnavailable() {
  return <p className="text-body text-muted-foreground">Models aren't available on this server.</p>;
}

export function AccountsLoading() {
  return (
    <p role="status" className="text-body">
      <LoadingText>Loading your accounts…</LoadingText>
    </p>
  );
}

export function AccountsError({
  message,
  loading,
  onRetry,
}: {
  message: string;
  loading: boolean;
  onRetry(): void;
}) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-body">
      <span className="min-w-0 flex-1">Unable to load your accounts. {message}</span>
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function NoAccounts({ onAdd }: { onAdd(): void }) {
  return (
    <SettingsCard>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconKey aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Connect your first account</EmptyTitle>
          <EmptyDescription>
            Sign in to Claude Code or Codex with a plan you already pay for, or add an API key.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button type="button" onClick={onAdd}>
            <IconAdd aria-hidden="true" data-icon="inline-start" />
            Add account
          </Button>
        </EmptyContent>
      </Empty>
    </SettingsCard>
  );
}

export function NoAgents({
  checking,
  onCheck,
  children,
}: {
  checking: boolean;
  onCheck(): void;
  children: ReactNode;
}) {
  return (
    <>
      <SettingsCard>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconTerminal aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Install a coding agent</EmptyTitle>
            <EmptyDescription>
              Chef runs the coding agents on your computer, and found none. Install one, then sign
              in to it here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" variant="outline" loading={checking} onClick={onCheck}>
              Check again
            </Button>
          </EmptyContent>
        </Empty>
      </SettingsCard>
      <SettingsCard>{children}</SettingsCard>
    </>
  );
}

export function AvailableModelsView({ children }: { children: ReactNode }) {
  return (
    <SettingsPage
      back={
        <Button variant="ghost" size="sm" render={<Link to="/settings/models" />}>
          <IconArrowLeft aria-hidden="true" data-icon="inline-start" />
          Models
        </Button>
      }
      title="Available models"
      description="Choose which models appear in the model picker, their order and your favorites."
    >
      {children}
    </SettingsPage>
  );
}
