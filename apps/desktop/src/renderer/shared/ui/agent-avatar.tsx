import { botAvatar, piAvatar, type AgentAvatarId, type Bot, type Recipient } from "@chef/domain";
import { useEffect, useRef } from "react";

import {
  type AgentMood,
  cotton,
  gazes,
  hatLobes,
  inkOn,
  layoutOf,
  lookOf,
  openStage,
  posing,
  type Role,
  type Seat,
  stillOf,
} from "../lib/avatars";

export type { AgentMood };

export const botAvatarById = (
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
  botId: string,
): AgentAvatarId => botAvatar(bots.find((bot) => bot.id === botId) ?? { id: botId, avatar: null });

export const agentAvatarFor = (
  agent: Recipient,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): AgentAvatarId => (agent.type === "pi" ? piAvatar : botAvatarById(bots, agent.botId));

const degrees = (radians: number) => (radians * 180) / Math.PI;

function FlatAvatar({ avatar }: { avatar: AgentAvatarId }) {
  const { color, eyes } = lookOf(avatar);
  const { head, headPlace, hatPlace, hatScale } = layoutOf(posing(avatar));

  return (
    <>
      <g transform={`translate(${headPlace.x} ${headPlace.y})`}>
        <polygon
          points={head.corners.map(([x, y]) => `${x},${-y}`).join(" ")}
          fill={color}
          stroke={color}
          strokeWidth={head.rounding * 2}
          strokeLinejoin="round"
        />
        {gazes[eyes].map(([width, height, tilt], eye) => (
          <rect
            key={eye === 0 ? "left" : "right"}
            x={-width / 2}
            y={-height / 2}
            width={width}
            height={height}
            rx={Math.min(width, height) / 2}
            fill={inkOn(color)}
            transform={`translate(${eye === 0 ? -9.5 : 9.5} ${-head.eyeHeight}) rotate(${tilt})`}
          />
        ))}
      </g>
      <g
        transform={`translate(${hatPlace.x} ${hatPlace.y}) rotate(${degrees(hatPlace.turn)}) scale(${hatScale})`}
      >
        <g fill={cotton.puff}>
          {hatLobes.map(([x, y, radius]) => (
            <circle key={x} cx={x} cy={-y - 10} r={radius} />
          ))}
          <rect x="-22" y="-34" width="44" height="26" />
        </g>
        <rect x="-24" y="-11" width="48" height="13" rx="3" fill={cotton.cuff} />
      </g>
    </>
  );
}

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
  const still = stillOf(avatar, large ? "large" : "small");

  return (
    <svg
      data-slot="agent-avatar"
      data-avatar={avatar}
      viewBox="0 0 100 100"
      className={className ?? "size-6 shrink-0"}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {still ? <image href={still} width="100" height="100" /> : <FlatAvatar avatar={avatar} />}
    </svg>
  );
}

function LiveAvatar({ avatar, mood }: Role) {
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
      {mood && <LiveAvatar avatar={avatar} mood={mood} />}
      <AgentAvatar
        avatar={avatar}
        label={label}
        large={large}
        className="size-full peer-data-live:opacity-0"
      />
    </span>
  );
}
