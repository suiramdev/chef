import { IconColorPalette } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconColorPalette";
import { IconDices } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDices";
import { type AgentAvatarId, avatarEyes, avatarShapes } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { avatarOf, colorName, lookOf, palette, shapeName } from "../../../shared/lib/avatars";
import { AgentAvatar, AgentAvatarBadge } from "../../../shared/ui/agent-avatar";

const anyOf = <T,>(items: ReadonlyArray<T>): T => items[Math.floor(Math.random() * items.length)]!;

export function randomAvatar(
  taken: ReadonlyArray<AgentAvatarId>,
  current?: AgentAvatarId,
): AgentAvatarId {
  const worn = [...taken, ...(current ? [current] : [])].map((id) => lookOf(id).color);
  const free = palette.filter(({ color }) => !worn.includes(color));

  return avatarOf({
    shape: anyOf(avatarShapes),
    color: anyOf(free.length ? free : palette).color,
    eyes: anyOf(avatarEyes),
  });
}

const optionRing =
  "ring-offset-2 ring-offset-background outline-none hover:ring-2 hover:ring-border motion-safe:transition-shadow";

function targetOf(key: string, index: number, count: number, columns: number): number | null {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;

  const steps: Record<string, number | undefined> = {
    ArrowRight: 1,
    ArrowDown: columns,
    ArrowLeft: -1,
    ArrowUp: -columns,
  };

  const step = steps[key];

  return step === undefined ? null : (index + step + count) % count;
}

const columnsAround = (option: HTMLElement) => {
  const grid = option.closest<HTMLElement>("[data-choice-grid]");

  return grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 1;
};

interface Choice<T extends string> {
  readonly value: T;
  readonly name: string;
  readonly face: ReactNode;
}

function Choices<T extends string>({
  label,
  options,
  value,
  disabled,
  onValueChange,
  className,
  children,
}: {
  label: string;
  options: ReadonlyArray<Choice<T>>;
  value: string;
  disabled: boolean;
  onValueChange(value: T): void;
  className: string;
  children?: ReactNode;
}) {
  const labelId = useId();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const chosen = options.findIndex((option) => option.value === value);

  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target = targetOf(event.key, index, options.length, columnsAround(event.currentTarget));

    if (target === null) return;
    event.preventDefault();
    onValueChange(options[target]!.value);
    buttons.current[target]?.focus();
  };

  return (
    <div className="space-y-1">
      <span id={labelId} className="block text-xs text-muted-foreground">
        {label}
      </span>
      <div data-choice-grid className={`grid gap-2 p-1 ${className}`}>
        <div role="radiogroup" aria-labelledby={labelId} className="contents">
          {options.map((option, index) => (
            <button
              key={option.value}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={index === chosen}
              aria-label={option.name}
              title={option.name}
              tabIndex={index === Math.max(0, chosen) ? 0 : -1}
              disabled={disabled}
              onClick={() => onValueChange(option.value)}
              onKeyDown={(event) => move(event, index)}
              className={`grid aspect-square cursor-pointer place-items-center rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 aria-checked:ring-2 aria-checked:ring-primary ${optionRing}`}
            >
              {option.face}
            </button>
          ))}
        </div>
        {children}
      </div>
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" className="size-4/5">
      <circle cx="5" cy="5" r="5" fill={color} />
    </svg>
  );
}

const settleMilliseconds = 120;

function CustomColor({
  color,
  chosen,
  disabled,
  onColorChange,
}: {
  color: string;
  chosen: boolean;
  disabled: boolean;
  onColorChange(color: string): void;
}) {
  const [picking, setPicking] = useState<string>();
  const change = useRef(onColorChange);

  change.current = onColorChange;

  useEffect(() => {
    if (picking === undefined) return;

    const settled = setTimeout(() => {
      change.current(picking);
      setPicking(undefined);
    }, settleMilliseconds);

    return () => clearTimeout(settled);
  }, [picking]);

  return (
    <label
      title="Custom color"
      data-chosen={chosen || undefined}
      className={`relative grid aspect-square cursor-pointer place-items-center rounded-xl has-focus-visible:ring-3 has-focus-visible:ring-ring/50 data-chosen:ring-2 data-chosen:ring-primary ${optionRing}`}
    >
      {chosen || picking ? (
        <Swatch color={picking ?? color} />
      ) : (
        <IconColorPalette aria-hidden="true" className="size-5 text-muted-foreground" />
      )}
      <input
        type="color"
        aria-label="Custom color"
        value={picking ?? color}
        disabled={disabled}
        onChange={(event) => setPicking(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}

interface AvatarChoice {
  readonly value: AgentAvatarId;
  readonly disabled?: boolean;
  onValueChange(value: AgentAvatarId): void;
}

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

export function AvatarOptions({ value, disabled = false, onValueChange }: AvatarChoice) {
  const look = lookOf(value);
  const named = palette.some(({ color }) => color === look.color);

  return (
    <div className="space-y-3">
      <Choices
        label="Shape"
        value={look.shape}
        disabled={disabled}
        onValueChange={(shape) => onValueChange(avatarOf({ ...look, shape }))}
        className="grid-cols-4 sm:grid-cols-8"
        options={avatarShapes.map((shape) => ({
          value: shape,
          name: shapeName(shape),
          face: <AgentAvatar avatar={avatarOf({ ...look, shape })} className="size-4/5" />,
        }))}
      />
      <Choices
        label="Color"
        value={look.color}
        disabled={disabled}
        onValueChange={(color) => onValueChange(avatarOf({ ...look, color }))}
        className="grid-cols-8 sm:grid-cols-12"
        options={palette.map(({ name, color }) => ({
          value: color,
          name,
          face: <Swatch color={color} />,
        }))}
      >
        <CustomColor
          color={look.color}
          chosen={!named}
          disabled={disabled}
          onColorChange={(color) => onValueChange(avatarOf({ ...look, color }))}
        />
      </Choices>
    </div>
  );
}

export function AvatarPicker({
  value,
  taken,
  onValueChange,
  disabled = false,
}: AvatarChoice & { taken: ReadonlyArray<AgentAvatarId> }) {
  const labelId = useId();
  const { shape, color } = lookOf(value);

  return (
    <div role="group" aria-labelledby={labelId} className="max-w-md space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <AgentAvatarBadge avatar={value} mood="idle" large className="size-16" />
          <div className="min-w-0">
            <span id={labelId} className="block text-sm font-medium">
              Avatar
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {shapeName(shape)}, {colorName(color)}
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
      <AvatarOptions value={value} disabled={disabled} onValueChange={onValueChange} />
    </div>
  );
}
