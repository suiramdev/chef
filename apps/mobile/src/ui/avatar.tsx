import { cotton, gazes, hatLobes, inkOn, layoutOf, lookOf, posing } from "@chef/avatars";
import { type AgentAvatarId, type Bot, botAvatar } from "@chef/domain";
import { Image } from "expo-image";
import { memo } from "react";
import { View } from "react-native";
import Svg, { Circle, G, Polygon, Rect } from "react-native-svg";

import { useFeltStill } from "../model/felt-stills";

const degrees = (radians: number) => (radians * 180) / Math.PI;

function FlatAvatar({ avatar, size }: { readonly avatar: AgentAvatarId; readonly size: number }) {
  const { color, eyes } = lookOf(avatar);
  const { head, headPlace, hatPlace, hatScale } = layoutOf(posing(avatar));

  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <G transform={`translate(${headPlace.x} ${headPlace.y})`}>
        <Polygon
          points={head.corners.map(([x, y]) => `${x},${-y}`).join(" ")}
          fill={color}
          stroke={color}
          strokeWidth={head.rounding * 2}
          strokeLinejoin="round"
        />
        {gazes[eyes].map(([width, height, tilt], eye) => (
          <Rect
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
      </G>
      <G
        transform={`translate(${hatPlace.x} ${hatPlace.y}) rotate(${degrees(hatPlace.turn)}) scale(${hatScale})`}
      >
        <G fill={cotton.puff}>
          {hatLobes.map(([x, y, radius]) => (
            <Circle key={x} cx={x} cy={-y - 10} r={radius} />
          ))}
          <Rect x={-22} y={-34} width={44} height={26} />
        </G>
        <Rect x={-24} y={-11} width={48} height={13} rx={3} fill={cotton.cuff} />
      </G>
    </Svg>
  );
}

export const AvatarImage = memo(function AvatarImage({
  avatar,
  size = 28,
}: {
  readonly avatar: AgentAvatarId;
  readonly size?: number;
}) {
  const still = useFeltStill(avatar);

  return (
    <View style={{ width: size, height: size }} accessible={false}>
      {still ? (
        <Image source={{ uri: still }} style={{ width: size, height: size }} contentFit="contain" />
      ) : (
        <FlatAvatar avatar={avatar} size={size} />
      )}
    </View>
  );
});

export function BotAvatar({
  bot,
  size,
}: {
  readonly bot: Pick<Bot, "id" | "avatar" | "image">;
  readonly size?: number;
}) {
  if (bot.image)
    return (
      <Image
        source={{ uri: bot.image }}
        style={{ width: size ?? 28, height: size ?? 28, borderRadius: (size ?? 28) / 2 }}
        contentFit="cover"
      />
    );

  return <AvatarImage avatar={botAvatar(bot)} size={size} />;
}
