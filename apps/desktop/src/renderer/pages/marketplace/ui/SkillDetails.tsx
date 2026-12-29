import {
  matches,
  outdated,
  type SkillEntry,
  skillEntries,
  skillsInstall,
} from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceCatalog, MarketplacePack } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { entryKey, installSkills } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { InstallEntryButton } from "./MarketplaceLayout";
import { MissingEntry } from "./MissingEntry";
import {
  InstalledSkillActions,
  PackSectionTab,
  PackSkillRow,
  PackSkillsView,
  SkillDetailsView,
  SkillFileDialogView,
  SkillFileRow,
  SkillFilesView,
  SkillSource,
} from "./SkillDetailsView";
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

function Details({ catalog, entry }: { catalog: MarketplaceCatalog; entry: SkillEntry }) {
  const navigate = useNavigate();
  const install = skillsInstall(catalog, entry.slug);
  const busy = useMarketplaceStore((state) => state.running.has(entryKey(entry.kind, entry.slug)));
  const category = catalog.categories.find((item) => item.slug === entry.category);

  return (
    <SkillDetailsView
      slug={entry.slug}
      kind={entry.kind}
      category={entry.category}
      categoryLabel={category?.label ?? entry.category}
      edited={install !== undefined && install.edited.length > 0}
      summary={entry.summary}
      description={entry.description}
      installedVersion={install?.version}
      version={entry.version}
      author={entry.author}
      license={entry.license}
      source={
        entry.upstream && (
          <SkillSource
            repository={entry.upstream.repository}
            commit={entry.upstream.commit}
            path={entry.upstream.path}
          />
        )
      }
      notice={outdated(entry, install) && <SkillsUpdate catalog={catalog} entry={entry} />}
      actions={
        install ? (
          <InstalledSkillActions upToDate={!outdated(entry, install)}>
            <InstalledEntryMenu
              install={install}
              onRemoved={() => void navigate({ to: "/marketplace/skills" })}
            />
          </InstalledSkillActions>
        ) : (
          <InstallEntryButton
            installing={busy}
            onInstall={() => void installSkills(entry.kind, entry.slug)}
          />
        )
      }
    >
      {entry.kind === "pack" ? (
        <PackSkills pack={entry} />
      ) : (
        <SkillFiles slug={entry.slug} files={entry.files} />
      )}
    </SkillDetailsView>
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
    <PackSkillsView
      pack={pack.slug}
      tabs={sections.map((section) => (
        <PackSectionTab key={section.label} label={section.label} count={section.skills.length} />
      ))}
      section={current?.label}
      onSectionChange={(next) => {
        setLabel(next);
        setQuery("");
        setOpen(false);
      }}
      query={query}
      onQueryChange={setQuery}
      count={found.length}
      more={shown.length < found.length}
      onShowAll={() => setOpen(true)}
    >
      {shown.map((skill) => {
        const copy = installed?.find((item) => item.name === skill.name);

        return (
          <PackSkillRow key={skill.name} name={skill.name} description={skill.description}>
            {copy && <SkillSwitch skill={copy} />}
          </PackSkillRow>
        );
      })}
    </PackSkillsView>
  );
}

function SkillFiles({ slug, files }: { slug: string; files: ReadonlyArray<string> }) {
  const [viewing, setViewing] = useState<string>();
  const ordered = files.toSorted((left, right) =>
    left === "SKILL.md" ? -1 : right === "SKILL.md" ? 1 : left.localeCompare(right),
  );

  return (
    <>
      <SkillFilesView count={files.length}>
        {ordered.map((file) => (
          <SkillFileRow key={file} skill={slug} file={file} onView={() => setViewing(file)} />
        ))}
      </SkillFilesView>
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
    <SkillFileDialogView
      skill={slug}
      file={path}
      content={content}
      error={error}
      onClose={onClose}
    />
  );
}
