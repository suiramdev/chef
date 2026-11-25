import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import type { InstalledSkill, SkillCatalog } from "@chef/domain";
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
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import type { ChangeSkills } from "../lib/skills";
import { CommandError } from "./CommandError";
import { InstallSkillDialog } from "./InstallSkillDialog";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";
import { SkillEditorDialog } from "./SkillEditorDialog";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; catalog: SkillCatalog };

export function SkillsSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return <SkillsCatalog />;
}

function SkillsCatalog() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [updatingAll, setUpdatingAll] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  const refresh = useCallback(() => {
    desktop.skillCatalog().then(
      (catalog) => setLoad({ status: "ready", catalog }),
      (cause: unknown) => setLoad({ status: "error", message: userMessage(cause) }),
    );
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const change: ChangeSkills = useCallback(async (command) => {
    const catalog = await desktop.changeSkills(command);

    setLoad({ status: "ready", catalog });

    return catalog;
  }, []);

  const catalog = load.status === "ready" ? load.catalog : null;
  const cliMissing = catalog?.skillsCli === "missing";
  const busy = running !== null || updatingAll;
  const updatable = (catalog?.skills ?? []).filter((skill) => skill.source.type === "skills.sh");

  async function updateAll() {
    setUpdatingAll(true);

    try {
      await change({ type: "update-skills", names: updatable.map((skill) => skill.name) });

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
      eyebrow="Capabilities"
      title="Skills"
      description="Instructions Pi loads when a task needs them. Mention one with / in the composer."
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
            <InstallSkillDialog disabled={busy || cliMissing} change={change} />
            <SkillEditorDialog change={change} />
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
        <SettingsSection
          title="Installed"
          description={`Available in every project. Limit an agent’s skills in Settings › Agents.${catalog ? ` Stored in ${catalog.directory}.` : ""}`}
        >
          {catalog ? (
            <SkillList
              skills={catalog.skills}
              cliDisabled={busy || cliMissing}
              running={running}
              setRunning={setRunning}
              change={change}
            />
          ) : (
            <LoadingList />
          )}
        </SettingsSection>
      )}
    </SettingsPage>
  );
}

type RowProps = {
  cliDisabled: boolean;
  running: string | null;
  setRunning(key: string | null): void;
  change: ChangeSkills;
};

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

function SkillList({ skills, ...row }: RowProps & { skills: ReadonlyArray<InstalledSkill> }) {
  if (skills.length === 0)
    return (
      <div className={settingsCard}>
        <p className="px-4 py-3 text-sm text-muted-foreground">
          No skills yet. Create one or add one from skills.sh.
        </p>
      </div>
    );

  return (
    <ul aria-label="Installed skills" className={settingsCard}>
      {skills.map((skill) => (
        <li key={skill.directory}>
          <SkillRow skill={skill} {...row} />
        </li>
      ))}
    </ul>
  );
}

function SkillRow({
  skill,
  cliDisabled,
  running,
  setRunning,
  change,
}: RowProps & { skill: InstalledSkill }) {
  const [confirming, setConfirming] = useState(false);
  const fromSkillsSh = skill.source.type === "skills.sh";
  const updating = running === `update:${skill.name}`;

  // SAFETY: a built-in skill ships with Chef, so it has nothing to edit, update or remove.
  if (skill.source.type === "chef")
    return (
      <SettingsRow
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-all">{skill.name}</span>
            <Badge variant="secondary">Built-in</Badge>
          </span>
        }
        description={<span className="line-clamp-2">{skill.description}</span>}
      />
    );

  async function update() {
    setRunning(`update:${skill.name}`);

    try {
      await change({ type: "update-skills", names: [skill.name] });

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
          <SkillEditorDialog change={change} skill={skill} />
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
  setRunning,
  change,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  skill: InstalledSkill;
  setRunning(key: string | null): void;
  change: ChangeSkills;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const fromSkillsSh = skill.source.type === "skills.sh";

  async function remove() {
    setPending(true);
    setError(undefined);

    if (fromSkillsSh) setRunning(`remove:${skill.name}`);

    try {
      await change({ type: fromSkillsSh ? "remove-skill" : "delete-skill", name: skill.name });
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
              ? "Removes it with the skills CLI. You can add it again from skills.sh."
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
