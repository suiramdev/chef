import {
  matches,
  outdated,
  type SkillEntry,
  skillEntries,
  skillsInstall,
} from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceCatalog, MarketplacePack, MarketplaceUpstream } from "@chef/domain";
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
import { Spinner } from "@chef/ui/components/spinner";
import { Tabs, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconFile } from "@pixilui/icons/react/file";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { packIcon, skillIcon } from "../config/icons";
import { entryKey, installSkills } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import {
  BackLabel,
  DetailPage,
  DetailSection,
  EntryIcon,
  EntryRow,
  EntrySection,
} from "./MarketplaceLayout";
import { MissingEntry } from "./MissingEntry";
import { InstalledEntryMenu, SkillsUpdate } from "./SkillsSection";
import { SkillSwitch } from "./SkillSwitch";

export function MarketplaceSkillDetails({ name }: { name: string }) {
  return (
    <MissingEntry section="skills">
      {(catalog) => {
        const entry = skillEntries(catalog).find((item) => item.slug === name);

        return entry && <Details key={name} catalog={catalog} entry={entry} />;
      }}
    </MissingEntry>
  );
}

const repositoryName = (url: string) => url.replace(/^https:\/\/[^/]+\//, "");

function Source({ upstream }: { upstream: MarketplaceUpstream }) {
  return (
    <a
      href={`${upstream.repository}/tree/${upstream.commit}/${upstream.path}`}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-3"
    >
      {repositoryName(upstream.repository)} at {upstream.commit.slice(0, 7)}
    </a>
  );
}

function Details({ catalog, entry }: { catalog: MarketplaceCatalog; entry: SkillEntry }) {
  const navigate = useNavigate();
  const install = skillsInstall(catalog, entry.slug);
  const busy = useMarketplaceStore((state) => state.running.has(entryKey(entry.kind, entry.slug)));
  const category = catalog.categories.find((item) => item.slug === entry.category);

  return (
    <DetailPage
      back={
        <Link to="/marketplace/skills">
          <BackLabel>Skills</BackLabel>
        </Link>
      }
      media={
        <EntryIcon icon={entry.kind === "pack" ? packIcon : skillIcon(entry.category)} large />
      }
      name={entry.slug}
      badges={
        <>
          {entry.kind === "pack" && <Badge variant="secondary">Pack</Badge>}
          {install && install.edited.length > 0 && <Badge variant="outline">Edited</Badge>}
        </>
      }
      summary={entry.summary}
      notice={outdated(entry, install) && <SkillsUpdate catalog={catalog} entry={entry} />}
      actions={
        install ? (
          <>
            {!outdated(entry, install) && (
              <span className="text-sm text-muted-foreground">Installed</span>
            )}
            <InstalledEntryMenu
              install={install}
              onRemoved={() => void navigate({ to: "/marketplace/skills" })}
            />
          </>
        ) : (
          <Button
            type="button"
            disabled={busy}
            onClick={() => void installSkills(entry.kind, entry.slug)}
          >
            {busy ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <IconAdd data-icon="inline-start" aria-hidden="true" />
            )}
            {busy ? "Installing…" : "Install"}
          </Button>
        )
      }
      facts={[
        ["Category", category?.label ?? entry.category],
        ...(entry.kind === "skill" ? ([["Call it with", `/${entry.slug}`]] as const) : []),
        ...(install
          ? ([
              ["Installed", install.version],
              ["Latest", entry.version],
            ] as const)
          : ([["Version", entry.version]] as const)),
        ["Made by", entry.author],
        ["License", entry.license],
        ...(entry.upstream
          ? ([["Source", <Source key="source" upstream={entry.upstream} />]] as const)
          : []),
      ]}
    >
      <DetailSection title={entry.kind === "pack" ? "What’s in it" : "What it does"}>
        <p className="text-sm">{entry.description}</p>
      </DetailSection>
      {entry.kind === "pack" ? (
        <PackSkills pack={entry} />
      ) : (
        <SkillFiles slug={entry.slug} files={entry.files} />
      )}
    </DetailPage>
  );
}

const previewed = 8;

function PackSkills({ pack }: { pack: MarketplacePack }) {
  const installed = ready(useMarketplaceStore((state) => state.skills))?.skills.filter(
    ({ source }) => source.type === "marketplace" && source.entry === pack.slug,
  );

  const [label, setLabel] = useState<string>(pack.sections[0]?.label ?? "");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const sections = pack.sections.map((section) => ({
    ...section,
    skills: pack.skills.filter(({ name }) =>
      section.prefix
        ? name.startsWith(section.prefix)
        : !pack.sections.some((other) => other.prefix && name.startsWith(other.prefix)),
    ),
  }));

  const current = sections.find((section) => section.label === label) ?? sections[0];
  const typed = query.trim();
  const found = typed
    ? pack.skills.filter((skill) => matches(typed, skill.name, skill.description))
    : (current?.skills ?? []);

  const shown = typed || open ? found : found.slice(0, previewed);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs
          value={typed ? null : current?.label}
          onValueChange={(next: string) => {
            setLabel(next);
            setQuery("");
            setOpen(false);
          }}
        >
          <TabsList aria-label={`Skills in ${pack.slug}`}>
            {sections.map((section) => (
              <TabsTrigger key={section.label} value={section.label}>
                {section.label}
                <span className="tabular-nums">{section.skills.length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          type="text"
          role="searchbox"
          value={query}
          className="min-w-40 flex-1"
          aria-label="Search this pack"
          placeholder="Search this pack"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {found.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing in this pack matches “{typed}”.</p>
      ) : (
        <EntrySection
          title={typed ? "Matches" : (current?.label ?? "Skills")}
          count={found.length}
          layout="list"
        >
          {shown.map((skill) => {
            const copy = installed?.find((item) => item.name === skill.name);

            return (
              <EntryRow
                key={skill.name}
                layout="list"
                media={<EntryIcon icon={skillIcon()} />}
                name={`/${skill.name}`}
                description={skill.description}
              >
                {copy && <SkillSwitch skill={copy} />}
              </EntryRow>
            );
          })}
        </EntrySection>
      )}
      {shown.length < found.length && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => setOpen(true)}
        >
          Show all {found.length}
        </Button>
      )}
    </div>
  );
}

function SkillFiles({ slug, files }: { slug: string; files: ReadonlyArray<string> }) {
  const [viewing, setViewing] = useState<string>();
  const ordered = files.toSorted((left, right) =>
    left === "SKILL.md" ? -1 : right === "SKILL.md" ? 1 : left.localeCompare(right),
  );

  return (
    <>
      <EntrySection title="Files" count={files.length} layout="list">
        {ordered.map((file) => (
          <EntryRow
            key={file}
            layout="list"
            media={<EntryIcon icon={IconFile} />}
            name={file}
            description={file === "SKILL.md" ? "What your agents read first" : `Part of ${slug}`}
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`View ${file}`}
              onClick={() => setViewing(file)}
            >
              View
            </Button>
          </EntryRow>
        ))}
      </EntrySection>
      {viewing && <FileDialog slug={slug} path={viewing} onClose={() => setViewing(undefined)} />}
    </>
  );
}

function FileDialog({ slug, path, onClose }: { slug: string; path: string; onClose(): void }) {
  const [content, setContent] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let current = true;

    desktop.readMarketplaceFile(slug, path).then(
      (text) => current && setContent(text),
      (cause: unknown) => current && setError(userMessage(cause)),
    );

    return () => {
      current = false;
    };
  }, [slug, path]);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{path}</DialogTitle>
          <DialogDescription>From {slug}</DialogDescription>
        </DialogHeader>
        {error ? (
          <CommandError message={error} />
        ) : content === undefined ? (
          <Spinner aria-label="Loading the file" />
        ) : (
          <pre
            tabIndex={0}
            className="max-h-96 overflow-auto rounded-md border bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap focus-visible:outline-2 focus-visible:outline-ring"
          >
            {content}
          </pre>
        )}
      </DialogContent>
    </Dialog>
  );
}
