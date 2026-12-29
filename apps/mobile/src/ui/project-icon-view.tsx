import { forgeMarks } from "@chef/client-runtime/forge-marks";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useColors } from "../lib/theme";
import { Icon } from "./icon";

export function ProjectIconView({
  image,
  avatar,
  forge,
  empty = false,
}: {
  readonly image?: string | null;
  readonly avatar?: string | null;
  readonly forge?: keyof typeof forgeMarks | null;
  readonly empty?: boolean;
}) {
  const colors = useColors();
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);

  if (image) return <Image source={{ uri: image }} style={styles.image} contentFit="cover" />;

  if (avatar && avatar !== failedAvatar)
    return (
      <Image
        source={{ uri: avatar }}
        style={styles.image}
        contentFit="cover"
        onError={() => setFailedAvatar(avatar)}
      />
    );

  return (
    <View style={styles.glyph} accessible={false}>
      {forge ? (
        <Svg width={16} height={16} viewBox="0 0 24 24">
          <Path d={forgeMarks[forge]} fill={colors.mutedForeground} />
        </Svg>
      ) : (
        <Icon icon={empty ? "progress" : "knowledge"} size={18} tone="mutedForeground" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { width: 20, height: 20, borderRadius: 4 },
  glyph: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
});
