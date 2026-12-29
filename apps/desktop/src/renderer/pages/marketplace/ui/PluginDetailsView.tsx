import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { IconArrowUpCircle } from "@pixilui/icons/react/arrow-up-circle";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { pluginIcon } from "../config/icons";
import {
  BackLabel,
  DetailPage,
  DetailSection,
  EntryIcon,
  EntryRow,
  EntrySection,
  Fact,
} from "./MarketplaceLayout";

export function UpdatePluginButton({
  updating,
  onUpdate,
}: {
  updating: boolean;
  onUpdate(): void;
}) {
  return (
    <Button type="button" disabled={updating} onClick={onUpdate}>
      <IconArrowUpCircle data-icon="inline-start" aria-hidden="true" />
      {updating ? "Updating…" : "Update"}
    </Button>
  );
}

export function PluginInChef({
  slug,
  name,
  status,
  children,
}: {
  slug: string;
  name: string;
  status: ReactNode;
  children: ReactNode;
}) {
  return (
    <EntrySection title="In Chef" layout="list">
      <EntryRow
        layout="list"
        media={<EntryIcon icon={pluginIcon(slug)} />}
        name={name}
        description={status}
      >
        {children}
      </EntryRow>
    </EntrySection>
  );
}

export function PluginExtensions({ children }: { children: ReactNode }) {
  return (
    <EntrySection title="Extensions in this plug-in" layout="list">
      {children}
    </EntrySection>
  );
}

export function PluginExtensionRow({
  name,
  enabled,
  children,
}: {
  name: string;
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={pluginIcon()} />}
      name={name}
      description={enabled ? "Loads in every new conversation" : "Off: conversations don’t load it"}
    >
      {children}
    </EntryRow>
  );
}

export function PluginDetailsView({
  slug,
  name,
  example,
  summary,
  description,
  version,
  changes,
  author,
  license,
  source,
  actions,
  children,
}: {
  slug: string;
  name: string;
  example: boolean;
  summary: string;
  description: string;
  version: string | undefined;
  changes: string | undefined;
  author: string;
  license: string;
  source: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <DetailPage
      back={
        <Link to="/marketplace/plugins">
          <BackLabel>Plug-ins</BackLabel>
        </Link>
      }
      media={<EntryIcon icon={pluginIcon(slug)} large />}
      name={name}
      badges={example && <Badge variant="outline">Example</Badge>}
      summary={summary}
      actions={actions}
      facts={
        <>
          {version && <Fact label="Installed">{version}</Fact>}
          {changes !== undefined && <Fact label="Changes">{changes}</Fact>}
          <Fact label="Made by">{author}</Fact>
          <Fact label="License">{license}</Fact>
          <Fact label="Source">{source}</Fact>
        </>
      }
    >
      <DetailSection title="What it does">
        <p className="text-sm">{description}</p>
      </DetailSection>
      {children}
      <Alert role="note">
        <IconGuardrail aria-hidden="true" />
        <AlertTitle>Runs with your permissions</AlertTitle>
        <AlertDescription>
          A plug-in can read your files, run commands on this computer and change anything in Chef,
          including approvals.
        </AlertDescription>
      </Alert>
    </DetailPage>
  );
}
