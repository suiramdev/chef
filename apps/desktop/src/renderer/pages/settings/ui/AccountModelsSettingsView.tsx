import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Switch } from "@chef/ui/components/switch";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArrowDown } from "@pixilui/icons/react/arrow-down";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconStar } from "@pixilui/icons/react/star";
import { useId, type ReactNode } from "react";

import { SettingsSection, SettingsCard } from "./SettingsLayout";

export function ModelToggleRow({
  modelId,
  name,
  tags,
  favorite,
  enabled,
  first,
  last,
  onFavorite,
  onMove,
  onEnabledChange,
  onRemove,
}: {
  modelId: string;
  name: string;
  tags: string;
  favorite: boolean;
  enabled: boolean;
  first: boolean;
  last: boolean;
  onFavorite(): void;
  onMove(offset: -1 | 1): void;
  onEnabledChange(enabled: boolean): void;
  onRemove?(): void;
}) {
  return (
    <li className="flex h-10 items-center gap-2 px-3">
      <WithTooltip label={`Favorite ${name}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Favorite ${name}`}
          aria-pressed={favorite}
          onClick={onFavorite}
        >
          <IconStar
            fill={favorite ? "currentColor" : "none"}
            aria-hidden="true"
            className={favorite ? "text-favorite" : "text-muted-foreground"}
          />
        </Button>
      </WithTooltip>
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="truncate text-body">{name}</span>
        {name !== modelId && (
          <span className="min-w-0 truncate font-mono text-caption text-muted-foreground">
            {modelId}
          </span>
        )}
      </div>
      {tags !== "" && <span className="shrink-0 text-caption text-muted-foreground">{tags}</span>}
      <div className="flex shrink-0 items-center">
        <WithTooltip label={`Move ${name} up`}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Move ${name} up`}
            disabled={first}
            onClick={() => onMove(-1)}
          >
            <IconArrowUp aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </WithTooltip>
        <WithTooltip label={`Move ${name} down`}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Move ${name} down`}
            disabled={last}
            onClick={() => onMove(1)}
          >
            <IconArrowDown aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </WithTooltip>
      </div>
      <Switch
        size="sm"
        aria-label={`Show ${name}`}
        checked={enabled}
        onCheckedChange={onEnabledChange}
      />
      {onRemove && (
        <WithTooltip label={`Remove ${name}`}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${name}`}
            onClick={onRemove}
          >
            <IconDelete aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </WithTooltip>
      )}
    </li>
  );
}

export function ModelGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();

  return (
    <div>
      <h4 id={id} className="px-3 pt-3 pb-1 text-caption weight-semibold text-muted-foreground">
        {title}
      </h4>
      <ul aria-labelledby={id}>{children}</ul>
    </div>
  );
}

export function ModelsLoading() {
  return (
    <div role="status">
      <span className="sr-only">Loading models…</span>
      {["w-40", "w-32", "w-48", "w-36"].map((width) => (
        <div key={width} className="flex h-10 items-center gap-3 px-3">
          <Skeleton className="size-4 shrink-0" />
          <Skeleton className={`h-3 ${width}`} />
          <Skeleton className="ml-auto h-4 w-7 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function ModelsProblem({ message }: { message: string }) {
  return (
    <div role="alert" className="px-3 py-2.5 text-body">
      {message} Custom models can still be managed.
    </div>
  );
}

export function ModelsNote({ children }: { children: ReactNode }) {
  return <div className="px-3 py-2.5 text-body text-muted-foreground">{children}</div>;
}

export function AddCustomModelForm({
  modelId,
  name,
  error,
  saving,
  onModelIdChange,
  onNameChange,
  onSubmit,
  onClose,
}: {
  modelId: string;
  name: string;
  error: string | undefined;
  saving: boolean;
  onModelIdChange(modelId: string): void;
  onNameChange(name: string): void;
  onSubmit(): void;
  onClose(): void;
}) {
  const id = useId();

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Input
        autoFocus
        aria-label="Model ID"
        placeholder="Model ID"
        className="w-56"
        autoComplete="off"
        spellCheck={false}
        required
        value={modelId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-add-error` : undefined}
        onChange={(event) => onModelIdChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      />
      <Input
        aria-label="Display name (optional)"
        placeholder="Display name (optional)"
        className="w-56"
        autoComplete="off"
        value={name}
        onChange={(event) => onNameChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      />
      <Button type="submit" size="sm" loading={saving}>
        Add model
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onClose}>
        Cancel
      </Button>
      {error && (
        <div id={`${id}-add-error`} role="alert" className="w-full text-caption text-destructive">
          {error}
        </div>
      )}
    </form>
  );
}

export function AccountModelsSettingsView({
  filter,
  models,
  favorites,
  allDisabled,
  adding,
  addForm,
  error,
  onFilterChange,
  onToggleAll,
  onToggleAdding,
  children,
}: {
  filter: string;
  models: number;
  favorites: number;
  allDisabled: boolean;
  adding: boolean;
  addForm?: ReactNode;
  error: string | undefined;
  onFilterChange(filter: string): void;
  onToggleAll(): void;
  onToggleAdding(): void;
  children: ReactNode;
}) {
  return (
    <SettingsSection title="Models">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Input
            aria-label="Filter models"
            placeholder="Filter models"
            className="max-w-64 flex-1"
            autoComplete="off"
            value={filter}
            onChange={(event) => onFilterChange(event.target.value)}
          />
          <span className="ml-auto shrink-0 text-caption text-muted-foreground">
            {models} {models === 1 ? "model" : "models"} · {favorites}{" "}
            {favorites === 1 ? "favorite" : "favorites"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={models === 0}
            onClick={onToggleAll}
          >
            {allDisabled ? "Enable all" : "Disable all"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={adding}
            onClick={onToggleAdding}
          >
            <IconAdd aria-hidden="true" />
            Add custom model
          </Button>
        </div>
        {addForm}
        {error && (
          <div role="alert" className="text-caption text-destructive">
            {error}
          </div>
        )}
        <SettingsCard className="pb-1">{children}</SettingsCard>
      </div>
    </SettingsSection>
  );
}
