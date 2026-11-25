import { IconDices } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDices";
import { type AgentAvatarId, botAvatarIds } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { useRef, type CSSProperties, type KeyboardEvent } from "react";

import {
  AgentAvatar,
  AgentAvatarBadge,
  agentAvatarName,
  agentAvatarTint,
} from "../../../shared/ui/agent-avatar";

// SAFETY: prefers an avatar no other agent wears, so a new agent stands apart; once every avatar is taken any other one will do.
export function randomAvatar(
  taken: ReadonlyArray<AgentAvatarId>,
  current?: AgentAvatarId,
): AgentAvatarId {
  const others = botAvatarIds.filter((id) => id !== current);
  const free = others.filter((id) => !taken.includes(id));
  const pool = free.length ? free : others;

  return pool[Math.floor(Math.random() * pool.length)]!;
}

const columns = 6;

export function AvatarPicker({
  value,
  taken,
  onValueChange,
}: {
  value: AgentAvatarId;
  taken: ReadonlyArray<AgentAvatarId>;
  onValueChange(value: AgentAvatarId): void;
}) {
  const options = useRef<Array<HTMLButtonElement | null>>([]);

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = {
      ArrowRight: 1,
      ArrowDown: columns,
      ArrowLeft: -1,
      ArrowUp: -columns,
    }[event.key];

    const target =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? botAvatarIds.length - 1
          : step === undefined
            ? null
            : (index + step + botAvatarIds.length) % botAvatarIds.length;

    if (target === null) return;
    event.preventDefault();
    onValueChange(botAvatarIds[target]!);
    options.current[target]?.focus();
  };

  return (
    <div className="space-y-3 pt-2">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <AgentAvatarBadge avatar={value} className="size-16" />
          <div className="min-w-0">
            <span id="agent-avatar-label" className="block text-sm font-medium">
              Avatar
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {agentAvatarName(value)}
            </span>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onValueChange(randomAvatar(taken, value))}
        >
          <IconDices aria-hidden="true" />
          Random
        </Button>
      </div>
      <div
        role="radiogroup"
        aria-labelledby="agent-avatar-label"
        className="grid grid-cols-6 gap-3 p-1"
      >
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
              onClick={() => onValueChange(id)}
              onKeyDown={(event) => move(event, index)}
              style={{ "--avatar-tint": agentAvatarTint(id, checked ? 30 : 14) } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
              className="grid aspect-square cursor-pointer place-items-center rounded-xl bg-(--avatar-tint) ring-offset-2 ring-offset-background outline-none hover:ring-2 hover:ring-border focus-visible:ring-3 focus-visible:ring-ring/50 aria-checked:ring-2 aria-checked:ring-primary motion-safe:transition-shadow"
            >
              <AgentAvatar avatar={id} className="size-4/5" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
