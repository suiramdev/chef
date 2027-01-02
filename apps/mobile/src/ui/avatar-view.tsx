import { inkOn, lookOf, outlineOf, toneOf } from "@chef/avatars";
import type { AgentAvatarId } from "@chef/domain";
import { Image } from "expo-image";
import { useId } from "react";
import { View } from "react-native";
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Stop } from "react-native-svg";

const outline = outlineOf();

function FlatAvatar({ avatar, size }: { readonly avatar: AgentAvatarId; readonly size: number }) {
  const id = useId();
  const { color } = lookOf(avatar);
  const { top, low } = toneOf(color);

  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={top} />
          <Stop offset="1" stopColor={low} />
        </LinearGradient>
      </Defs>
      <G transform="translate(4 6) scale(0.92)">
        <Path d={outline} fill={`url(#${id})`} />
        {[42.5, 59.5].map((x) => (
          <Ellipse
            key={x}
            cx={x}
            cy={57}
            rx={4.1}
            ry={7.8}
            fill={inkOn(color)}
            transform={`rotate(10 ${x} 57)`}
          />
        ))}
      </G>
    </Svg>
  );
}

export function AvatarView({
  avatar,
  still,
  size,
}: {
  readonly avatar: AgentAvatarId;
  readonly still?: string;
  readonly size: number;
}) {
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      {still ? (
        <Image source={{ uri: still }} style={{ width: size, height: size }} contentFit="contain" />
      ) : (
        <FlatAvatar avatar={avatar} size={size} />
      )}
    </View>
  );
}

export function PictureAvatarView({
  picture,
  size = 28,
}: {
  readonly picture: string;
  readonly size?: number;
}) {
  return (
    <Image
      source={{ uri: picture }}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      contentFit="cover"
    />
  );
}
