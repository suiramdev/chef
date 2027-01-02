import { type AgentAvatarId, type Bot, botAvatar } from "@chef/domain";
import { memo } from "react";

import { useAvatarStill } from "../model/avatar-stills";
import { AvatarView, PictureAvatarView } from "./avatar-view";

export const AvatarImage = memo(function AvatarImage({
  avatar,
  size = 28,
}: {
  readonly avatar: AgentAvatarId;
  readonly size?: number;
}) {
  const still = useAvatarStill(avatar);

  return <AvatarView avatar={avatar} still={still} size={size} />;
});

export function BotAvatar({
  bot,
  size,
}: {
  readonly bot: Pick<Bot, "id" | "avatar" | "image">;
  readonly size?: number;
}) {
  if (bot.image) return <PictureAvatarView picture={bot.image} size={size} />;

  return <AvatarImage avatar={botAvatar(bot)} size={size} />;
}
