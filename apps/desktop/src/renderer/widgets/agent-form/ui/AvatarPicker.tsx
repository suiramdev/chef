import { IconDices } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDices";
import { type AgentAvatarId, botAvatarIds } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { useId, useRef, type KeyboardEvent } from "react";

import { AgentAvatarBadge, agentAvatarName } from "../../../shared/ui/agent-avatar";

export function randomAvatar(
  taken: ReadonlyArray<AgentAvatarId>,
  current?: AgentAvatarId,
): AgentAvatarId {
  const others = botAvatarIds.filter((id) => id !== current);
  const free = others.filter((id) => !taken.includes(id));
  const pool = free.length ? free : others;

  return pool[Math.floor(Math.random() * pool.length)]!;
}

const columnsOf = (group: HTMLElement | null) =>
  group ? getComputedStyle(group).gridTemplateColumns.split(" ").length : 1;

function targetOf(key: string, index: number, columns: number): number | null {
  if (key === "Home") return 0;
  if (key === "End") return botAvatarIds.length - 1;

  const steps: Record<string, number | undefined> = {
    ArrowRight: 1,
    ArrowDown: columns,
    ArrowLeft: -1,
    ArrowUp: -columns,
  };

  const step = steps[key];

  if (step === undefined) return null;

  return (index + step + botAvatarIds.length) % botAvatarIds.length;
}

type AvatarChoice = {
  value: AgentAvatarId;
  disabled?: boolean;
  onValueChange(value: AgentAvatarId): void;
};

export function RandomAvatarButton({
  value,
  taken,
  disabled = false,
  onValueChange,
}: AvatarChoice & { taken: ReadonlyArray<AgentAvatarId> }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={() => onValueChange(randomAvatar(taken, value))}
    >
      <IconDices aria-hidden="true" />
      Random
    </Button>
  );
}

export function AvatarPicker({
  value,
  taken,
  onValueChange,
  disabled = false,
}: {
  value: AgentAvatarId;
  taken: ReadonlyArray<AgentAvatarId>;
  onValueChange(value: AgentAvatarId): void;
  disabled?: boolean;
}) {
  const labelId = useId();

  return (
    <div className="max-w-sm space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <AgentAvatarBadge avatar={value} mood="idle" large className="size-16" />
          <div className="min-w-0">
            <span id={labelId} className="block text-sm font-medium">
              Avatar
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {agentAvatarName(value)}
            </span>
          </div>
        </div>
        <RandomAvatarButton
          value={value}
          taken={taken}
          disabled={disabled}
          onValueChange={onValueChange}
        />
      </div>
      <AvatarGrid
        labelledBy={labelId}
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        className="grid-cols-6"
      />
    </div>
  );
}

export function AvatarGrid({
  labelledBy,
  value,
  disabled = false,
  onValueChange,
  className = "",
}: AvatarChoice & { labelledBy: string; className?: string }) {
  const options = useRef<Array<HTMLButtonElement | null>>([]);

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target = targetOf(event.key, index, columnsOf(event.currentTarget.parentElement));

    if (target === null) return;
    event.preventDefault();
    onValueChange(botAvatarIds[target]!);
    options.current[target]?.focus();
  };

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={`grid gap-3 p-1 ${className}`}>
      {botAvatarIds.map((id, index) => {
        const checked = id === value;

        return (
          <button
            key={id}
            ref={(element) => {
              options.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={agentAvatarName(id)}
            title={agentAvatarName(id)}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            onClick={() => onValueChange(id)}
            onKeyDown={(event) => move(event, index)}
            className="grid aspect-square cursor-pointer place-items-center rounded-xl ring-offset-2 ring-offset-background outline-none hover:ring-2 hover:ring-border focus-visible:ring-3 focus-visible:ring-ring/50 aria-checked:ring-2 aria-checked:ring-primary motion-safe:transition-shadow"
          >
            <AgentAvatarBadge avatar={id} mood="idle" className="size-4/5" />
          </button>
        );
      })}
    </div>
  );
}
