import type { AgentAvatarId } from "@chef/domain";
import { avatarFrame, type EyeMark, type FrameShape, type Matrix } from "open-bot-avatar";
import { useId, useMemo, type CSSProperties } from "react";

import { agentAvatarArt, type AgentAvatarArt } from "../lib/agent-avatars";

// SAFETY: the gallery's own white, the one its ghost and mug wear, so the toque reads as part of the same set.
const toqueWhite = "#f4f4f4";

const matrix = (values: Matrix) => `matrix(${values.join(" ")})`;

const artOf = (avatar: AgentAvatarId): AgentAvatarArt =>
  agentAvatarArt.find((art) => art.id === avatar) ?? agentAvatarArt[0]!;

function Eye({ mark, ink }: { mark: EyeMark; ink: string }) {
  if (mark.shape === "path") return <path d={mark.d} fill={ink} />;
  if (mark.shape === "arc")
    return (
      <path
        d={mark.d}
        fill="none"
        stroke={ink}
        strokeWidth={mark.strokeWidth}
        strokeLinecap="round"
      />
    );

  return (
    <rect
      x={mark.x}
      y={mark.y}
      width={mark.width}
      height={mark.height}
      rx={mark.radius}
      fill={ink}
    />
  );
}

export function agentAvatarName(id: AgentAvatarId): string {
  return artOf(id).definition.name;
}

// SAFETY: a tint of the avatar's color over the page background, so the white toque stands out in light and dark themes alike; set it as `--avatar-tint` and paint it with `bg-(--avatar-tint)`.
export function agentAvatarTint(id: AgentAvatarId, amount = 18): string {
  return `color-mix(in oklab, ${artOf(id).color} ${amount}%, var(--background))`;
}

// SAFETY: a still Open Bot Avatar frame drawn as React SVG. The toque is one of the body's parts, so it turns and gains depth with the rest; its slices are painted white and last, so it sits on the head rather than behind it.
export function AgentAvatar({
  avatar,
  className,
  label,
}: {
  avatar: AgentAvatarId;
  className?: string;
  label?: string;
}) {
  const id = useId().replaceAll(":", "");
  const art = artOf(avatar);
  const frame = useMemo(() => avatarFrame(art.definition, { color: art.color }), [art]);
  const isToque = (shape: FrameShape) =>
    shape.kind === "slice" && /^\d+/.exec(shape.key)?.[0] === String(art.hatPart);

  const draw = (shape: FrameShape) =>
    shape.kind === "slice" ? (
      <use
        key={shape.key}
        href={`#${id}${shape.path}`}
        transform={matrix(shape.matrix)}
        fill={isToque(shape) ? toqueWhite : frame.color}
      />
    ) : shape.kind === "eye" ? (
      <g key={shape.key} transform={matrix(shape.matrix)}>
        <Eye mark={shape.mark} ink={frame.ink} />
      </g>
    ) : null;

  return (
    <svg
      data-slot="agent-avatar"
      data-avatar={art.id}
      viewBox="0 0 100 100"
      overflow="visible"
      className={className ?? "size-6 shrink-0"}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <defs>
        {frame.paths.map((path) => (
          <path
            key={path.id}
            id={`${id}${path.id}`}
            d={path.d}
            fillRule={path.evenOdd ? "evenodd" : undefined}
          />
        ))}
      </defs>
      <g transform={matrix(frame.root)}>
        {frame.shapes.filter((shape) => !isToque(shape)).map(draw)}
        {frame.shapes.filter(isToque).map(draw)}
      </g>
    </svg>
  );
}

// SAFETY: at icon sizes the avatar sits on a round tile tinted with its own color, like the gallery's cards, so the toque still reads on a white surface.
export function AgentAvatarBadge({
  avatar,
  className,
  label,
}: {
  avatar: AgentAvatarId;
  className?: string;
  label?: string;
}) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full bg-(--avatar-tint) ${className ?? "size-6"}`}
      style={{ "--avatar-tint": agentAvatarTint(avatar) } as CSSProperties} // SAFETY: CSSProperties omits custom properties.
    >
      <AgentAvatar avatar={avatar} label={label} className="size-full" />
    </span>
  );
}
