import { botAvatar, piAvatar, type AgentAvatarId, type Bot, type Recipient } from "@chef/domain";
import { avatarFrame, type EyeMark, type FrameShape, type Matrix } from "open-bot-avatar";
import { useId, useMemo } from "react";

import chefLogo from "../../../../assets/chef.svg";
import { agentAvatarArt, type AgentAvatarArt } from "../lib/agent-avatars";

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

export const botAvatarById = (
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
  botId: string,
): AgentAvatarId => botAvatar(bots.find((bot) => bot.id === botId) ?? { id: botId, avatar: null });

export const agentAvatarFor = (
  agent: Recipient,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): AgentAvatarId => (agent.type === "pi" ? piAvatar : botAvatarById(bots, agent.botId));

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

  // SAFETY: the default agent is presented as Chef, so its avatar is the Chef logo rather than Pi's art.
  if (avatar === piAvatar)
    return (
      <img
        data-slot="agent-avatar"
        data-avatar="chef"
        src={chefLogo}
        alt={label ?? ""}
        className={className ?? "size-6 shrink-0"}
      />
    );

  const draw = (shape: FrameShape) =>
    shape.kind === "slice" ? (
      <use
        key={shape.key}
        href={`#${id}${shape.path}`}
        transform={matrix(shape.matrix)}
        fill={frame.color}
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
      <g transform={matrix(frame.root)}>{frame.shapes.map(draw)}</g>
    </svg>
  );
}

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
    <span className={`grid shrink-0 place-items-center ${className ?? "size-6"}`}>
      <AgentAvatar avatar={avatar} label={label} className="size-full" />
    </span>
  );
}
