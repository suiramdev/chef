import { botAvatar, piAvatar, type AgentAvatarId, type Bot, type Recipient } from "@chef/domain";
import { useEffect, useRef } from "react";

import { type AgentMood, cast, openStage, posters, type Role, type Seat } from "../lib/beasts";

export type { AgentMood };

export function agentAvatarName(id: AgentAvatarId): string {
  return cast[id].name;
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
  large = false,
}: {
  avatar: AgentAvatarId;
  className?: string;
  label?: string;
  large?: boolean;
}) {
  const { light, dark } = cast[avatar];

  return (
    <svg
      data-slot="agent-avatar"
      data-avatar={avatar}
      viewBox="0 0 100 100"
      overflow="visible"
      fill={`light-dark(${light}, ${dark})`}
      className={className ?? "size-6 shrink-0"}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <path fillRule="evenodd" d={posters[avatar][large ? "large" : "small"]} />
    </svg>
  );
}

function LiveBeast({ avatar, mood }: Role) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const seat = useRef<Seat | null>(null);
  const role = useRef<Role>({ avatar, mood });

  useEffect(() => {
    role.current = { avatar, mood };
    seat.current?.play(role.current);
  }, [avatar, mood]);

  useEffect(() => {
    let left = false;

    void openStage()
      .then((stage) => {
        if (left || !canvas.current) return;
        seat.current = stage?.seat(canvas.current, role.current) ?? null;
      })
      .catch(() => {});

    return () => {
      left = true;
      seat.current?.leave();
      seat.current = null;
    };
  }, []);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="peer pointer-events-none invisible absolute top-1/2 left-1/2 max-w-none -translate-1/2 data-live:visible"
    />
  );
}

export function AgentAvatarBadge({
  avatar,
  className,
  label,
  large,
  mood,
}: {
  avatar: AgentAvatarId;
  className?: string;
  label?: string;
  large?: boolean;
  mood?: AgentMood;
}) {
  return (
    <span
      data-mood={mood}
      className={`relative grid shrink-0 place-items-center ${className ?? "size-6"}`}
    >
      {mood && <LiveBeast avatar={avatar} mood={mood} />}
      <AgentAvatar
        avatar={avatar}
        label={label}
        large={large}
        className="size-full peer-data-live:opacity-0"
      />
    </span>
  );
}
