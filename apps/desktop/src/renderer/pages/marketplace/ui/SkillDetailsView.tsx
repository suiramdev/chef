import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Input } from "@chef/ui/components/input";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconFile } from "@pixilui/icons/react/file";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { CommandError } from "../../../shared/ui/command-error";
import { skillIcon } from "../config/icons";
import {
  BackLabel,
  DetailPage,
  DetailSection,
  EntryIcon,
  EntryRow,
  EntrySection,
  Fact,
  SkillEntryIcon,
  VersionFacts,
} from "./MarketplaceLayout";

const repositoryName = (url: string) => url.replace(/^https:\/\/[^/]+\//, "");

export function SkillSource({
  repository,
  commit,
  path,
}: {
  repository: string;
  commit: string;
  path: string;
}) {
  return (
    <a
      href={`${repository}/tree/${commit}/${path}`}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-3"
    >
      {repositoryName(repository)} at {commit.slice(0, 7)}
    </a>
  );
}

export function InstalledSkillActions({
  upToDate,
  children,
}: {
  upToDate: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {upToDate && <span className="text-body text-muted-foreground">Installed</span>}
      {children}
    </>
  );
}

export function SkillDetailsView({
  slug,
  kind,
  category,
  categoryLabel,
  edited,
  summary,
  description,
  installedVersion,
  version,
  author,
  license,
  source,
  notice,
  actions,
  children,
}: {
  slug: string;
  kind: "skill" | "pack";
  category: string;
  categoryLabel: string;
  edited: boolean;
  summary: string;
  description: string;
  installedVersion: string | undefined;
  version: string;
  author: string;
  license: string;
  source?: ReactNode;
  notice?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <DetailPage
      back={
        <Link to="/marketplace/skills">
          <BackLabel>Skills</BackLabel>
        </Link>
      }
      media={<SkillEntryIcon kind={kind} category={category} large />}
      name={slug}
      badges={
        <>
          {kind === "pack" && <Badge variant="secondary">Pack</Badge>}
          {edited && <Badge variant="outline">Edited</Badge>}
        </>
      }
      summary={summary}
      notice={notice}
      actions={actions}
      facts={
        <>
          <Fact label="Category">{categoryLabel}</Fact>
          {kind === "skill" && <Fact label="Call it with">{`/${slug}`}</Fact>}
          <VersionFacts installed={installedVersion} latest={version} />
          <Fact label="Made by">{author}</Fact>
          <Fact label="License">{license}</Fact>
          {source && <Fact label="Source">{source}</Fact>}
        </>
      }
    >
      <DetailSection title={kind === "pack" ? "What’s in it" : "What it does"}>
        <p className="text-body">{description}</p>
      </DetailSection>
      {children}
    </DetailPage>
  );
}

export function PackSectionTab({ label, count }: { label: string; count: number }) {
  return (
    <TabsTrigger value={label}>
      {label}
      <span className="tabular-nums">{count}</span>
    </TabsTrigger>
  );
}

export function PackSkillRow({
  name,
  description,
  children,
}: {
  name: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={skillIcon()} />}
      name={`/${name}`}
      description={description}
    >
      {children}
    </EntryRow>
  );
}

export function PackSkillsView({
  pack,
  tabs,
  section,
  onSectionChange,
  query,
  onQueryChange,
  count,
  more,
  onShowAll,
  children,
}: {
  pack: string;
  tabs: ReactNode;
  section: string | undefined;
  onSectionChange(section: string): void;
  query: string;
  onQueryChange(query: string): void;
  count: number;
  more: boolean;
  onShowAll(): void;
  children: ReactNode;
}) {
  const typed = query.trim();

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs
          value={typed ? null : section}
          onValueChange={(next: string) => onSectionChange(next)}
        >
          <TabsList aria-label={`Skills in ${pack}`}>{tabs}</TabsList>
        </Tabs>
        <Input
          type="text"
          role="searchbox"
          value={query}
          className="min-w-40 flex-1"
          aria-label="Search this pack"
          placeholder="Search this pack"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </div>
      {count === 0 ? (
        <p className="text-body text-muted-foreground">Nothing in this pack matches “{typed}”.</p>
      ) : (
        <EntrySection title={typed ? "Matches" : (section ?? "Skills")} count={count} layout="list">
          {children}
        </EntrySection>
      )}
      {more && (
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={onShowAll}>
          Show all {count}
        </Button>
      )}
    </div>
  );
}

export function SkillFilesView({ count, children }: { count: number; children: ReactNode }) {
  return (
    <EntrySection title="Files" count={count} layout="list">
      {children}
    </EntrySection>
  );
}

export function SkillFileRow({
  skill,
  file,
  onView,
}: {
  skill: string;
  file: string;
  onView(): void;
}) {
  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={IconFile} />}
      name={file}
      description={file === "SKILL.md" ? "What your agents read first" : `Part of ${skill}`}
    >
      <Button type="button" variant="ghost" size="sm" aria-label={`View ${file}`} onClick={onView}>
        View
      </Button>
    </EntryRow>
  );
}

export function SkillFileDialogView({
  skill,
  file,
  content,
  error,
  onClose,
}: {
  skill: string;
  file: string;
  content: string | undefined;
  error: string | undefined;
  onClose(): void;
}) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{file}</DialogTitle>
          <DialogDescription>From {skill}</DialogDescription>
        </DialogHeader>
        <p role="status" className="sr-only">
          {!error && content === undefined ? "Loading the file…" : ""}
        </p>
        {error ? (
          <CommandError message={error} />
        ) : content === undefined ? (
          <div aria-busy="true" className="flex flex-col gap-2 rounded-control border bg-muted p-3">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        ) : (
          <pre
            tabIndex={0}
            className="max-h-96 overflow-auto rounded-control border bg-muted/50 p-3 font-mono text-caption whitespace-pre-wrap focus-visible:outline-2 focus-visible:outline-ring"
          >
            {content}
          </pre>
        )}
      </DialogContent>
    </Dialog>
  );
}
