import { plural } from "@chef/client-runtime/plural";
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
import type { ReactNode } from "react";

import { packIcon, skillIcon } from "../config/icons";
import type { SkillOrigin } from "./AddSkillDialogView";
import { EntryIcon, EntryRow, SkillEntryIcon, UpdateNotice } from "./MarketplaceLayout";

export function AddSkillMenuView({
  skillsCli,
  onAdd,
}: {
  skillsCli: boolean;
  onAdd(origin: SkillOrigin | "write"): void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" variant="outline" />}>
        <IconAdd data-icon="inline-start" aria-hidden="true" />
        Add skill
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem disabled={!skillsCli} onClick={() => onAdd("source")}>
          <IconCloudDownload aria-hidden="true" />
          From skills.sh or Git
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onAdd("folder")}>
          <IconFolderOpen aria-hidden="true" />
          From a folder
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onAdd("write")}>
          <IconEdit aria-hidden="true" />
          Write a skill
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PackBannerView({ slug, skills }: { slug: string; skills: number }) {
  return (
    <section
      aria-label={slug}
      className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-muted px-6 py-5"
    >
      <EntryIcon icon={packIcon} large />
      <div className="min-w-56 flex-1">
        <h2 className="text-base font-semibold">{slug}</h2>
        <p className="text-sm text-muted-foreground">
          {plural(skills, "skill")} for planning, writing less code and checking the work. Comes
          with Chef.
        </p>
      </div>
      <Button
        variant="outline"
        render={<Link to="/marketplace/skills/$name" params={{ name: slug }} />}
      >
        View pack
      </Button>
    </section>
  );
}

export function SkillsUpdateView({
  slug,
  version,
  installedVersion,
  edited,
  packSkills,
  busy,
  onUpdate,
  children,
}: {
  slug: string;
  version: string;
  installedVersion: string;
  edited: boolean;
  packSkills: number | undefined;
  busy: boolean;
  onUpdate(): void;
  children?: ReactNode;
}) {
  return (
    <UpdateNotice
      title={`${slug} ${version} is available`}
      action={
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onUpdate}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          {busy ? "Updating…" : edited ? "Review update" : "Update"}
        </Button>
      }
    >
      You have {installedVersion}.
      {edited
        ? " You changed its files, so review the update first."
        : packSkills !== undefined && ` All ${plural(packSkills, "skill")} update together.`}
      {children}
    </UpdateNotice>
  );
}

export function SkillsCliMissing() {
  return (
    <Alert role="status">
      <AlertTitle>Can’t add from skills.sh</AlertTitle>
      <AlertDescription>
        It needs npx, which comes with Node.js. Install Node.js, then reopen this page.
      </AlertDescription>
    </Alert>
  );
}

export function BuiltInSkillView({
  name,
  description,
  children,
}: {
  name: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={skillIcon()} />}
      name={name}
      badges={<Badge variant="secondary">Built-in</Badge>}
      description={description}
    >
      {children}
    </EntryRow>
  );
}

export function FoundSkillView({
  name,
  project,
  description,
  directory,
  children,
}: {
  name: string;
  project: string | undefined;
  description: string;
  directory: string;
  children: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={IconFolderOpen} />}
      name={name}
      badges={
        project !== undefined && (
          <Badge variant="secondary" className="max-w-56">
            <span className="truncate">{project}</span>
          </Badge>
        )
      }
      description={
        <>
          {description || "No description"}
          <span className="block truncate font-mono">{directory}</span>
        </>
      }
    >
      {children}
    </EntryRow>
  );
}

export function UpdateAllButton({
  disabled,
  updating,
  onUpdate,
}: {
  disabled: boolean;
  updating: boolean;
  onUpdate(): void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled || updating}
      onClick={onUpdate}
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

export function InstalledEntryView({
  slug,
  kind,
  category,
  edited,
  outdated,
  retired,
  description,
  listed,
  children,
}: {
  slug: string;
  kind: "skill" | "pack";
  category: string | undefined;
  edited: boolean;
  outdated: boolean;
  retired: boolean;
  description: string;
  listed: boolean;
  children: ReactNode;
}) {
  return (
    <EntryRow
      layout="list"
      media={<SkillEntryIcon kind={kind} category={category} />}
      name={slug}
      badges={
        <>
          {kind === "pack" && <Badge variant="secondary">Pack</Badge>}
          {edited && <Badge variant="outline">Edited</Badge>}
          {outdated && <Badge variant="secondary">Update available</Badge>}
          {retired && <Badge variant="outline">Retired</Badge>}
        </>
      }
      description={description}
      link={
        listed
          ? (label, className) => (
              <Link to="/marketplace/skills/$name" params={{ name: slug }} className={className}>
                {label}
              </Link>
            )
          : undefined
      }
    >
      {children}
    </EntryRow>
  );
}

export function InstalledEntryMenuView({
  slug,
  folderLabel,
  onShowFolder,
  onRemove,
}: {
  slug: string;
  folderLabel: string;
  onShowFolder?(): void;
  onRemove(): void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`More actions for ${slug}`}
          />
        }
      >
        <IconMore aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {onShowFolder && (
          <DropdownMenuItem onClick={onShowFolder}>
            <IconFolderOpen aria-hidden="true" />
            {folderLabel}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <IconDelete aria-hidden="true" />
          Remove…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function OwnSkillView({
  name,
  description,
  origin,
  cliMissing,
  updating,
  onUpdate,
  onEdit,
  onRemove,
  children,
}: {
  name: string;
  description: string;
  origin: string | undefined;
  cliMissing: boolean;
  updating: boolean;
  onUpdate(): void;
  onEdit(): void;
  onRemove(): void;
  children: ReactNode;
}) {
  const fromSkillsSh = origin !== undefined;

  return (
    <EntryRow
      layout="list"
      media={<EntryIcon icon={IconEdit} />}
      name={name}
      badges={
        fromSkillsSh ? (
          <Badge variant="secondary" className="max-w-56">
            <span className="truncate">skills.sh · {origin}</span>
          </Badge>
        ) : (
          <Badge variant="outline">Local</Badge>
        )
      }
      description={description || "No description"}
    >
      {fromSkillsSh ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={cliMissing || updating}
          aria-label={updating ? `Updating ${name}` : `Update ${name}`}
          onClick={onUpdate}
        >
          {updating && <Spinner data-icon="inline-start" aria-hidden />}
          {updating ? "Updating…" : "Update"}
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Edit ${name}`}
          onClick={onEdit}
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
              aria-label={`More actions for ${name}`}
            />
          }
        >
          <IconMore aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem variant="destructive" onClick={onRemove}>
            <IconDelete aria-hidden="true" />
            {fromSkillsSh ? "Remove…" : "Delete…"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {children}
    </EntryRow>
  );
}
