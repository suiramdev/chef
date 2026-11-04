import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { AgentAccount, InstalledSkill, SkillCatalog, SkillTarget } from "@chef/domain";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import {
  type ChangeSkills,
  type SkillLocationOption,
  skillLocationOptions,
} from "../lib/skill-locations";
import { CommandError } from "./CommandError";
import { InstallSkillDialog } from "./InstallSkillDialog";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";
import { SkillEditorDialog } from "./SkillEditorDialog";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; catalog: SkillCatalog; agentAccountId: string };

export function SkillsSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;
  const accounts = view.snapshot.agentAccounts.filter(
    (account) => account.harnessId === "claude" && account.enabled,
  );

  return <SkillsCatalog accounts={accounts} />;
}

function SkillsCatalog({ accounts }: { accounts: ReadonlyArray<AgentAccount> }) {
  const { view } = useDesktopState();
  const [selectedId, setSelectedId] = useState(accounts[0]?.id);
  const account = accounts.find((item) => item.id === selectedId) ?? accounts[0];
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [updatingAll, setUpdatingAll] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  const accountId = account?.id;
  const accountRef = useRef(accountId);
  const projects = view.status === "ready" ? view.snapshot.projects : [];
  const repositoryKey = projects
    .filter((project) => project.archivedAt === null)
    .flatMap((project) => project.repositories.map((repository) => repository.id))
    .join();

  accountRef.current = accountId;

  const refresh = useCallback(() => {
    if (!accountId) return;
    const agentAccountId = accountId;

    desktop.skillCatalog(agentAccountId).then(
      (catalog) => {
        if (accountRef.current === agentAccountId)
          setLoad({ status: "ready", catalog, agentAccountId });
      },
      (cause: unknown) => {
        if (accountRef.current === agentAccountId)
          setLoad({ status: "error", message: userMessage(cause) });
      },
    );
  }, [accountId]);

  useEffect(() => {
    setLoad((current) => (current.status === "error" ? { status: "loading" } : current));
    refresh();
  }, [refresh, repositoryKey]);

  const change: ChangeSkills = useCallback(async (command) => {
    const catalog = await desktop.changeSkills(command);

    if (accountRef.current === command.agentAccountId)
      setLoad({ status: "ready", catalog, agentAccountId: command.agentAccountId });

    return catalog;
  }, []);

  if (!account)
    return (
      <SettingsPage title="Skills" description={pageDescription}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="stack">
              <IconSparklesTwo />
            </EmptyMedia>
            <EmptyTitle>No Claude Code provider</EmptyTitle>
            <EmptyDescription>
              Skills live in a Claude Code configuration. Add or enable a Claude Code provider in
              Settings → Provider to manage them.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </SettingsPage>
    );

  const catalog =
    load.status === "ready" && load.agentAccountId === account.id ? load.catalog : null;

  const locations = catalog ? skillLocationOptions(catalog, projects, account) : [];
  const cliMissing = catalog?.skillsCli === "missing";
  const busy = running !== null || updatingAll;
  const updatable = locations.filter((location) =>
    location.skills.some((skill) => skill.source.type === "skills.sh"),
  );

  async function updateAll() {
    if (!account) return;
    setUpdatingAll(true);

    try {
      for (const location of updatable)
        await change({
          type: "update-skills",
          agentAccountId: account.id,
          target: location.target,
          names: location.skills
            .filter((skill) => skill.source.type === "skills.sh")
            .map((skill) => skill.name),
        });

      toast.success("Skills from skills.sh are up to date");
    } catch (failure) {
      toast.error(userMessage(failure));
      refresh();
    } finally {
      setUpdatingAll(false);
    }
  }

  return (
    <SettingsPage
      title="Skills"
      description={pageDescription}
      actions={
        catalog && (
          <>
            {updatable.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || cliMissing}
                aria-busy={updatingAll || undefined}
                onClick={() => void updateAll()}
              >
                {updatingAll ? (
                  <Spinner data-icon="inline-start" aria-hidden />
                ) : (
                  <IconArrowRotateClockwise data-icon="inline-start" aria-hidden="true" />
                )}
                {updatingAll ? "Updating…" : "Update all"}
              </Button>
            )}
            <InstallSkillDialog
              account={account}
              locations={locations}
              disabled={busy || cliMissing}
              change={change}
            />
            <SkillEditorDialog account={account} locations={locations} change={change} />
          </>
        )
      }
    >
      {cliMissing && (
        <Alert>
          <AlertTitle>skills.sh actions are unavailable</AlertTitle>
          <AlertDescription>
            Installing and updating from skills.sh needs npx, which comes with Node.js. Install
            Node.js, then reopen this page. Local skills still work.
          </AlertDescription>
        </Alert>
      )}
      {load.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn’t load skills</AlertTitle>
          <AlertDescription>{load.message}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="sm" onClick={refresh}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <>
          <SettingsSection
            title="User"
            description={`Available in every project. Stored in ${catalog?.user.directory ?? "the Claude Code configuration"}.`}
            action={
              accounts.length > 1 && (
                <AccountPicker accounts={accounts} value={account.id} onChange={setSelectedId} />
              )
            }
          >
            {catalog ? (
              <SkillList
                location={locations[0]!}
                account={account}
                cliDisabled={busy || cliMissing}
                running={running}
                setRunning={setRunning}
                change={change}
              />
            ) : (
              <LoadingList />
            )}
          </SettingsSection>
          {catalog && (
            <ProjectSkills
              locations={locations.slice(1)}
              account={account}
              cliDisabled={busy || cliMissing}
              running={running}
              setRunning={setRunning}
              change={change}
            />
          )}
        </>
      )}
    </SettingsPage>
  );
}

const pageDescription =
  "Instructions Claude Code loads when a mission needs them. Mention one with / in the composer.";

type RowProps = {
  account: AgentAccount;
  cliDisabled: boolean;
  running: string | null;
  setRunning(key: string | null): void;
  change: ChangeSkills;
};

function ProjectSkills({
  locations,
  ...row
}: RowProps & { locations: ReadonlyArray<SkillLocationOption> }) {
  const projects = new Map<string, SkillLocationOption[]>();

  for (const location of locations)
    projects.set(location.projectName ?? "", [
      ...(projects.get(location.projectName ?? "") ?? []),
      location,
    ]);

  return [...projects].map(([projectName, repositories]) => (
    <SettingsSection
      key={repositories[0]!.key}
      title={projectName}
      description={
        repositories.length === 1
          ? `Project skills, stored in ${repositories[0]!.directory}.`
          : "Project skills, stored in each repository’s .claude/skills folder."
      }
    >
      <div className="space-y-4">
        {repositories.map((location) => (
          <div key={location.key}>
            {repositories.length > 1 && (
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                {location.repositoryName}
              </h3>
            )}
            <SkillList location={location} {...row} />
          </div>
        ))}
      </div>
    </SettingsSection>
  ));
}

function AccountPicker({
  accounts,
  value,
  onChange,
}: {
  accounts: ReadonlyArray<AgentAccount>;
  value: string;
  onChange(id: string): void;
}) {
  const items = accounts.map((account) => ({ value: account.id, label: account.name }));

  return (
    <Select items={items} value={value} onValueChange={(next) => next && onChange(next)}>
      <SelectTrigger size="sm" className="w-48 shrink-0" aria-label="Provider for user skills">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function LoadingList() {
  return (
    <div className={settingsCard} aria-busy="true" aria-label="Loading skills">
      {[0, 1, 2].map((index) => (
        <div key={index} className="flex min-h-14 flex-col justify-center gap-1.5 px-4 py-3">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-64" />
        </div>
      ))}
    </div>
  );
}

function SkillList({ location, ...row }: RowProps & { location: SkillLocationOption }) {
  if (location.skills.length === 0)
    return (
      <div className={settingsCard}>
        <p className="px-4 py-3 text-sm text-muted-foreground">
          No skills yet. Create one or add one from skills.sh.
        </p>
      </div>
    );

  return (
    <ul aria-label={`${location.label} skills`} className={settingsCard}>
      {location.skills.map((skill) => (
        <li key={skill.directory}>
          <SkillRow skill={skill} target={location.target} location={location} {...row} />
        </li>
      ))}
    </ul>
  );
}

function SkillRow({
  skill,
  target,
  location,
  account,
  cliDisabled,
  running,
  setRunning,
  change,
}: {
  skill: InstalledSkill;
  target: SkillTarget;
  location: SkillLocationOption;
  account: AgentAccount;
  cliDisabled: boolean;
  running: string | null;
  setRunning(key: string | null): void;
  change: ChangeSkills;
}) {
  const [confirming, setConfirming] = useState(false);
  const fromSkillsSh = skill.source.type === "skills.sh";
  const key = `${location.key}:${skill.name}`;
  const updating = running === `update:${key}`;

  async function update() {
    setRunning(`update:${key}`);

    try {
      await change({
        type: "update-skills",
        agentAccountId: account.id,
        target,
        names: [skill.name],
      });

      toast.success(`${skill.name} is up to date`);
    } catch (failure) {
      toast.error(userMessage(failure));
    } finally {
      setRunning(null);
    }
  }

  return (
    <SettingsRow
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="break-all">{skill.name}</span>
          {skill.source.type === "skills.sh" ? (
            <Badge variant="secondary" className="max-w-56">
              <span className="truncate">skills.sh · {skill.source.origin}</span>
            </Badge>
          ) : (
            <Badge variant="outline">Local</Badge>
          )}
        </span>
      }
      description={
        skill.description ? (
          <span className="line-clamp-2">{skill.description}</span>
        ) : (
          <span className="italic">No description</span>
        )
      }
    >
      <div className="flex shrink-0 items-center gap-1">
        {fromSkillsSh ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={cliDisabled}
            aria-busy={updating || undefined}
            aria-label={updating ? `Updating ${skill.name}` : `Update ${skill.name}`}
            onClick={() => void update()}
          >
            {updating && <Spinner data-icon="inline-start" aria-hidden />}
            {updating ? "Updating…" : "Update"}
          </Button>
        ) : (
          <SkillEditorDialog
            account={account}
            locations={[location]}
            change={change}
            skill={skill}
          />
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={fromSkillsSh && cliDisabled}
                aria-label={`More actions for ${skill.name}`}
              />
            }
          >
            <IconDotGrid1x3Horizontal aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem variant="destructive" onClick={() => setConfirming(true)}>
              <IconTrashCan aria-hidden="true" />
              {fromSkillsSh ? "Remove…" : "Delete…"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <RemoveSkillDialog
        key={confirming ? "open" : "closed"}
        open={confirming}
        onOpenChange={setConfirming}
        skill={skill}
        target={target}
        account={account}
        setRunning={setRunning}
        change={change}
      />
    </SettingsRow>
  );
}

function RemoveSkillDialog({
  open,
  onOpenChange,
  skill,
  target,
  account,
  setRunning,
  change,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  skill: InstalledSkill;
  target: SkillTarget;
  account: AgentAccount;
  setRunning(key: string | null): void;
  change: ChangeSkills;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const fromSkillsSh = skill.source.type === "skills.sh";

  async function remove() {
    setPending(true);
    setError(undefined);

    if (fromSkillsSh) setRunning(`remove:${skill.directory}`);

    try {
      await change({
        type: fromSkillsSh ? "remove-skill" : "delete-skill",
        agentAccountId: account.id,
        target,
        name: skill.name,
      });
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);

      return;
    } finally {
      if (fromSkillsSh) setRunning(null);
    }

    onOpenChange(false);
    toast.success(`${skill.name} ${fromSkillsSh ? "removed" : "deleted"}`);
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconTrashCan />
          </AlertDialogMedia>
          <AlertDialogTitle>
            {fromSkillsSh ? "Remove" : "Delete"} “{skill.name}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {fromSkillsSh
              ? "Removes it from Claude Code with the skills CLI. You can add it again from skills.sh."
              : `This deletes ${skill.directory} and every file in it.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => void remove()}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            {fromSkillsSh ? "Remove" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
