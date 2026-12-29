import {
  isRetired,
  listNames,
  matches,
  outdated,
  type SkillEntry,
  skillEntries,
  type SkillsInstall,
  skillsInstall,
  skillUsers,
} from "@chef/client-runtime/marketplace-entries";
import { plural } from "@chef/client-runtime/plural";
import type { InstalledSkill, MarketplaceCatalog, SkillCatalog } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import type { SectionSearch } from "../lib/search";
import { entryKey } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { AddSkillDialog } from "./AddSkillDialog";
import type { SkillOrigin } from "./AddSkillDialogView";
import { CategorizedEntries } from "./CategoryFilter";
import { EntrySection, Loaded, UpdateNotices } from "./MarketplaceLayout";
import { MarketplacePage, NothingFound } from "./MarketplacePage";
import { RemoveEntryDialog } from "./RemoveEntryDialog";
import { RemoveSkillDialog } from "./RemoveSkillDialog";
import { SkillEditorDialog } from "./SkillEditorDialog";
import { SkillEntryRow } from "./SkillEntryRow";
import {
  AddSkillMenuView,
  BuiltInSkillView,
  FoundSkillView,
  InstalledEntryMenuView,
  InstalledEntryView,
  OwnSkillView,
  PackBannerView,
  SkillsCliMissing,
  SkillsUpdateView,
  UpdateAllButton,
} from "./SkillsSectionView";
import { SkillSwitch } from "./SkillSwitch";
import { useEntryUpdate } from "./UpdateEntryDialog";

const ownSkills = (skills: ReadonlyArray<InstalledSkill>) =>
  skills.filter(({ source }) => source.type === "local" || source.type === "skills.sh");

export function MarketplaceSkills({ search }: { search: SectionSearch }) {
  const { view } = useDesktopState();
  const skills = ready(useMarketplaceStore((state) => state.skills));
  const catalog = ready(useMarketplaceStore((state) => state.catalog));

  if (view.status !== "ready") return null;

  const count =
    skills && catalog
      ? skills.skills.filter(({ source }) => source.type !== "marketplace").length +
        catalog.installs.filter((install) => install.kind !== "agent").length
      : undefined;

  return (
    <MarketplacePage
      section="skills"
      search={search}
      installedCount={count}
      add={<AddSkillMenu skillsCli={skills?.skillsCli} />}
      browse={(value) => (
        <>
          {!search.category && <PackBanner catalog={value} />}
          <CategorizedEntries
            section="skills"
            categories={value.categories}
            selected={search.category}
            entries={skillEntries(value)}
          >
            {(entry) => <SkillEntryRow key={entry.slug} catalog={value} entry={entry} />}
          </CategorizedEntries>
        </>
      )}
      installed={(query) => <InstalledSkills query={query} />}
    />
  );
}

function AddSkillMenu({ skillsCli }: { skillsCli: SkillCatalog["skillsCli"] | undefined }) {
  const [adding, setAdding] = useState<SkillOrigin | "write">();
  const { changeSkills } = useMarketplaceStore.getState();

  return (
    <>
      <AddSkillMenuView skillsCli={skillsCli === "available"} onAdd={setAdding} />
      {adding === "write" ? (
        <SkillEditorDialog change={changeSkills} onClose={() => setAdding(undefined)} />
      ) : (
        adding && (
          <AddSkillDialog
            origin={adding}
            change={changeSkills}
            onClose={() => setAdding(undefined)}
          />
        )
      )}
    </>
  );
}

function PackBanner({ catalog }: { catalog: MarketplaceCatalog }) {
  const pack = catalog.packs.find((item) => item.default);

  if (!pack) return null;

  return <PackBannerView slug={pack.slug} skills={pack.skills.length} />;
}

export function SkillsUpdate({
  catalog,
  entry,
}: {
  catalog: MarketplaceCatalog;
  entry: SkillEntry;
}) {
  const { start, dialog } = useEntryUpdate();
  const install = skillsInstall(catalog, entry.slug);
  const busy = useMarketplaceStore((state) => state.running.has(entryKey(entry.kind, entry.slug)));

  if (!install || !outdated(entry, install)) return null;

  return (
    <SkillsUpdateView
      slug={entry.slug}
      version={entry.version}
      installedVersion={install.version}
      edited={install.edited.length > 0}
      packSkills={entry.kind === "pack" ? entry.skills.length : undefined}
      busy={busy}
      onUpdate={() =>
        start({
          kind: entry.kind,
          slug: entry.slug,
          name: entry.slug,
          version: entry.version,
          edited: install.edited,
        })
      }
    >
      {dialog}
    </SkillsUpdateView>
  );
}

function InstalledSkills({ query }: { query: string }) {
  const skills = useMarketplaceStore((state) => state.skills);
  const catalog = ready(useMarketplaceStore((state) => state.catalog));

  return (
    <Loaded
      resource={skills}
      title="Couldn’t load skills"
      retry={() => useMarketplaceStore.getState().refreshSkills()}
    >
      {(value) => <InstalledList skills={value} catalog={catalog} query={query} />}
    </Loaded>
  );
}

function InstalledList({
  skills,
  catalog,
  query,
}: {
  skills: SkillCatalog;
  catalog: MarketplaceCatalog | undefined;
  query: string;
}) {
  const entries = catalog ? skillEntries(catalog) : [];
  const installs = (catalog?.installs ?? []).filter(
    (install): install is SkillsInstall =>
      install.kind !== "agent" && (query === "" || matches(query, install.slug, ...install.skills)),
  );

  const found = (skill: InstalledSkill) =>
    query === "" || matches(query, skill.name, skill.description);

  const own = ownSkills(skills.skills).filter(found);
  const builtin = skills.skills.filter((skill) => skill.source.type === "chef" && found(skill));

  const project = skills.skills.filter((skill) => skill.source.type === "project" && found(skill));
  const user = skills.skills.filter((skill) => skill.source.type === "user" && found(skill));

  if (query && installs.length + own.length + builtin.length + project.length + user.length === 0)
    return <NothingFound query={query} />;

  return (
    <>
      {catalog && !query && (
        <UpdateNotices>
          {entries.map((entry) => (
            <SkillsUpdate key={entry.slug} catalog={catalog} entry={entry} />
          ))}
        </UpdateNotices>
      )}
      {skills.skillsCli === "missing" && <SkillsCliMissing />}
      {catalog && installs.length > 0 && (
        <EntrySection title="From the Marketplace" layout="list">
          {installs.map((install) => (
            <InstalledEntry
              key={install.slug}
              install={install}
              entry={entries.find((entry) => entry.slug === install.slug)}
              skills={skills.skills}
              retired={isRetired(
                catalog,
                entries.find((entry) => entry.slug === install.slug),
              )}
            />
          ))}
        </EntrySection>
      )}
      {own.length > 0 && (
        <EntrySection
          title="Added by you"
          layout="list"
          action={<UpdateAll skills={own} disabled={skills.skillsCli === "missing"} />}
        >
          {own.map((skill) => (
            <OwnSkill
              key={skill.directory}
              skill={skill}
              cliMissing={skills.skillsCli === "missing"}
            />
          ))}
        </EntrySection>
      )}
      {project.length > 0 && (
        <EntrySection
          title="From your projects"
          description="Found in .agents/skills and .claude/skills of each project’s repositories. Only that project’s missions load them."
          layout="list"
        >
          {project.map((skill) => (
            <FoundSkill key={skill.directory} skill={skill} />
          ))}
        </EntrySection>
      )}
      {user.length > 0 && (
        <EntrySection
          title="From your home folder"
          description="Found in ~/.agents/skills, ~/.claude/skills and ~/.pi/agent/skills on the computer running Chef. Every project loads them, unless another skill has the same name."
          layout="list"
        >
          {user.map((skill) => (
            <FoundSkill key={skill.directory} skill={skill} />
          ))}
        </EntrySection>
      )}
      {builtin.length > 0 && (
        <EntrySection title="Built into Chef" layout="list">
          {builtin.map((skill) => (
            <BuiltInSkillView key={skill.name} name={skill.name} description={skill.description}>
              <SkillSwitch skill={skill} />
            </BuiltInSkillView>
          ))}
        </EntrySection>
      )}
    </>
  );
}

function FoundSkill({ skill }: { skill: InstalledSkill }) {
  return (
    <FoundSkillView
      name={skill.name}
      project={skill.source.type === "project" ? skill.source.projectName : undefined}
      description={skill.description}
      directory={skill.directory}
    >
      <SkillSwitch skill={skill} />
    </FoundSkillView>
  );
}

function UpdateAll({
  skills,
  disabled,
}: {
  skills: ReadonlyArray<InstalledSkill>;
  disabled: boolean;
}) {
  const [updating, setUpdating] = useState(false);
  const names = skills
    .filter((skill) => skill.source.type === "skills.sh")
    .map((skill) => skill.name);

  if (names.length === 0) return null;

  async function update() {
    setUpdating(true);

    try {
      await useMarketplaceStore.getState().changeSkills({ type: "update-skills", names });
      toast.success("Skills from skills.sh are up to date");
    } catch (failure) {
      toast.error(userMessage(failure));
      useMarketplaceStore.getState().refreshSkills();
    } finally {
      setUpdating(false);
    }
  }

  return <UpdateAllButton disabled={disabled} updating={updating} onUpdate={() => void update()} />;
}

function InstalledEntry({
  install,
  entry,
  skills,
  retired,
}: {
  install: SkillsInstall;
  entry: SkillEntry | undefined;
  skills: ReadonlyArray<InstalledSkill>;
  retired: boolean;
}) {
  const { view } = useDesktopState();
  const users = view.status === "ready" ? skillUsers(view.snapshot.bots, install.skills) : [];

  const own = skills.find((skill) => skill.name === install.slug);

  return (
    <InstalledEntryView
      slug={install.slug}
      kind={install.kind}
      category={entry?.category}
      edited={install.edited.length > 0}
      outdated={outdated(entry, install)}
      retired={retired}
      description={[
        entry?.summary ?? own?.description,
        users.length > 0 && `Used by ${listNames(users.map((bot) => bot.name))}`,
      ]
        .filter(Boolean)
        .join(" · ")}
      listed={entry !== undefined}
    >
      <InstalledEntryMenu install={install} />
      {install.kind === "skill" && own && <SkillSwitch skill={own} />}
    </InstalledEntryView>
  );
}

export function InstalledEntryMenu({
  install,
  onRemoved,
}: {
  install: SkillsInstall;
  onRemoved?(): void;
}) {
  const { view } = useDesktopState();
  const [removing, setRemoving] = useState(false);
  const skills = ready(useMarketplaceStore((state) => state.skills));
  const users = view.status === "ready" ? skillUsers(view.snapshot.bots, install.skills) : [];

  const folder = skills?.skills.find((skill) => install.skills.includes(skill.name))?.directory;
  const names = listNames(users.map((bot) => bot.name));

  return (
    <>
      <InstalledEntryMenuView
        slug={install.slug}
        folderLabel={desktop.folderLabel()}
        onShowFolder={
          folder
            ? () =>
                void desktop
                  .showInFolder(folder)
                  .catch((cause: unknown) => toast.error(userMessage(cause)))
            : undefined
        }
        onRemove={() => setRemoving(true)}
      />
      {removing && (
        <RemoveEntryDialog
          kind={install.kind}
          slug={install.slug}
          name={install.slug}
          description={[
            install.kind === "pack"
              ? `Removes all ${plural(install.skills.length, "skill")}.`
              : "You can install it again from the Marketplace.",
            users.length === 1 && `${names} uses it and will work without it.`,
            users.length > 1 && `${names} use it and will work without it.`,
          ]
            .filter(Boolean)
            .join(" ")}
          unused={[]}
          onClose={() => setRemoving(false)}
          onRemoved={onRemoved}
        />
      )}
    </>
  );
}

function OwnSkill({ skill, cliMissing }: { skill: InstalledSkill; cliMissing: boolean }) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [updating, setUpdating] = useState(false);
  const { changeSkills } = useMarketplaceStore.getState();

  async function update() {
    setUpdating(true);

    try {
      await changeSkills({ type: "update-skills", names: [skill.name] });
      toast.success(`${skill.name} is up to date`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setUpdating(false);
    }
  }

  return (
    <OwnSkillView
      name={skill.name}
      description={skill.description}
      origin={skill.source.type === "skills.sh" ? skill.source.origin : undefined}
      cliMissing={cliMissing}
      updating={updating}
      onUpdate={() => void update()}
      onEdit={() => setEditing(true)}
      onRemove={() => setRemoving(true)}
    >
      <SkillSwitch skill={skill} />
      {editing && (
        <SkillEditorDialog change={changeSkills} skill={skill} onClose={() => setEditing(false)} />
      )}
      <RemoveSkillDialog
        key={removing ? "open" : "closed"}
        open={removing}
        onOpenChange={setRemoving}
        skill={skill}
        change={changeSkills}
      />
    </OwnSkillView>
  );
}
