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
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconCloudDownload } from "@pixilui/icons/react/cloud-download";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconMore } from "@pixilui/icons/react/more";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { packIcon, skillIcon } from "../config/icons";
import type { SectionSearch } from "../lib/search";
import { entryKey } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";
import { AddSkillDialog, type SkillOrigin } from "./AddSkillDialog";
import { CategorizedEntries } from "./CategoryFilter";
import { EntryIcon, EntryRow, EntrySection, Loaded, UpdateNotice } from "./MarketplaceLayout";
import { MarketplacePage, NothingFound } from "./MarketplacePage";
import { RemoveEntryDialog } from "./RemoveEntryDialog";
import { RemoveSkillDialog } from "./RemoveSkillDialog";
import { SkillEditorDialog } from "./SkillEditorDialog";
import { SkillEntryRow } from "./SkillEntryRow";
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
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="outline" />}>
          <IconAdd data-icon="inline-start" aria-hidden="true" />
          Add skill
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem
            disabled={skillsCli !== "available"}
            onClick={() => setAdding("source")}
          >
            <IconCloudDownload aria-hidden="true" />
            From skills.sh or Git
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setAdding("folder")}>
            <IconFolderOpen aria-hidden="true" />
            From a folder
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setAdding("write")}>
            <IconEdit aria-hidden="true" />
            Write a skill
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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

  return (
    <section
      aria-label={pack.slug}
      className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-muted px-6 py-5"
    >
      <EntryIcon icon={packIcon} large />
      <div className="min-w-56 flex-1">
        <h2 className="text-base font-semibold">{pack.slug}</h2>
        <p className="text-sm text-muted-foreground">
          {plural(pack.skills.length, "skill")} for planning, writing less code and checking the
          work. Comes with Chef.
        </p>
      </div>
      <Button
        variant="outline"
        render={<Link to="/marketplace/skills/$name" params={{ name: pack.slug }} />}
      >
        View pack
      </Button>
    </section>
  );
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

  const edited = install.edited.length > 0;

  return (
    <UpdateNotice
      title={`${entry.slug} ${entry.version} is available`}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() =>
            start({
              kind: entry.kind,
              slug: entry.slug,
              name: entry.slug,
              version: entry.version,
              edited: install.edited,
            })
          }
        >
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          {busy ? "Updating…" : edited ? "Review update" : "Update"}
        </Button>
      }
    >
      You have {install.version}.
      {edited
        ? " You changed its files, so review the update first."
        : entry.kind === "pack" && ` All ${plural(entry.skills.length, "skill")} update together.`}
      {dialog}
    </UpdateNotice>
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
        <div className="space-y-2 empty:hidden">
          {entries.map((entry) => (
            <SkillsUpdate key={entry.slug} catalog={catalog} entry={entry} />
          ))}
        </div>
      )}
      {skills.skillsCli === "missing" && (
        <Alert role="status">
          <AlertTitle>Can’t add from skills.sh</AlertTitle>
          <AlertDescription>
            It needs npx, which comes with Node.js. Install Node.js, then reopen this page.
          </AlertDescription>
        </Alert>
      )}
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
            <EntryRow
              key={skill.name}
              layout="list"
              media={<EntryIcon icon={skillIcon()} />}
              name={skill.name}
              badges={<Badge variant="secondary">Built-in</Badge>}
              description={skill.description}
            >
              <SkillSwitch skill={skill} />
            </EntryRow>
          ))}
        </EntrySection>
      )}
    </>
  );
}

function FoundSkill({ skill }: { skill: InstalledSkill }) {
  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={IconFolderOpen} />}
      name={skill.name}
      badges={
        skill.source.type === "project" && (
          <Badge variant="secondary" className="max-w-56">
            <span className="truncate">{skill.source.projectName}</span>
          </Badge>
        )
      }
      description={
        <>
          {skill.description || "No description"}
          <span className="block truncate font-mono">{skill.directory}</span>
        </>
      }
    >
      <SkillSwitch skill={skill} />
    </EntryRow>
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

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled || updating}
      onClick={() => void update()}
    >
      {updating ? (
        <Spinner data-icon="inline-start" aria-hidden />
      ) : (
        <IconRegenerate data-icon="inline-start" aria-hidden="true" />
      )}
      {updating ? "Updating…" : "Update all from skills.sh"}
    </Button>
  );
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
    <EntryRow
      layout="list"
      media={<EntryIcon icon={install.kind === "pack" ? packIcon : skillIcon(entry?.category)} />}
      name={install.slug}
      badges={
        <>
          {install.kind === "pack" && <Badge variant="secondary">Pack</Badge>}
          {install.edited.length > 0 && <Badge variant="outline">Edited</Badge>}
          {outdated(entry, install) && <Badge variant="secondary">Update available</Badge>}
          {retired && <Badge variant="outline">Retired</Badge>}
        </>
      }
      description={[
        entry?.summary ?? own?.description,
        users.length > 0 && `Used by ${listNames(users.map((bot) => bot.name))}`,
      ]
        .filter(Boolean)
        .join(" · ")}
      link={
        entry &&
        ((children, className) => (
          <Link
            to="/marketplace/skills/$name"
            params={{ name: install.slug }}
            className={className}
          >
            {children}
          </Link>
        ))
      }
    >
      <InstalledEntryMenu install={install} />
      {install.kind === "skill" && own && <SkillSwitch skill={own} />}
    </EntryRow>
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
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`More actions for ${install.slug}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {folder && (
            <DropdownMenuItem
              onClick={() =>
                void desktop
                  .showInFolder(folder)
                  .catch((cause: unknown) => toast.error(userMessage(cause)))
              }
            >
              <IconFolderOpen aria-hidden="true" />
              {desktop.folderLabel()}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
            <IconDelete aria-hidden="true" />
            Remove…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
  const fromSkillsSh = skill.source.type === "skills.sh";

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
    <EntryRow
      layout="list"
      media={<EntryIcon icon={IconEdit} />}
      name={skill.name}
      badges={
        skill.source.type === "skills.sh" ? (
          <Badge variant="secondary" className="max-w-56">
            <span className="truncate">skills.sh · {skill.source.origin}</span>
          </Badge>
        ) : (
          <Badge variant="outline">Local</Badge>
        )
      }
      description={skill.description || "No description"}
    >
      {fromSkillsSh ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={cliMissing || updating}
          aria-label={updating ? `Updating ${skill.name}` : `Update ${skill.name}`}
          onClick={() => void update()}
        >
          {updating && <Spinner data-icon="inline-start" aria-hidden />}
          {updating ? "Updating…" : "Update"}
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Edit ${skill.name}`}
          onClick={() => setEditing(true)}
        >
          Edit
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={fromSkillsSh && cliMissing}
              aria-label={`More actions for ${skill.name}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
            <IconDelete aria-hidden="true" />
            {fromSkillsSh ? "Remove…" : "Delete…"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
    </EntryRow>
  );
}
