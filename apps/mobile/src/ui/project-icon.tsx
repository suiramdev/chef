import { forgeMarks } from "@chef/client-runtime/forge-marks";
import type { Project } from "@chef/domain";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useColors } from "../lib/theme";
import { Icon } from "./icon";

export function ProjectIcon({
  project,
}: {
  readonly project: Pick<Project, "image" | "repositories"> | null;
}) {
  const colors = useColors();
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);

  if (project?.image)
    return <Image source={{ uri: project.image }} style={styles.image} contentFit="cover" />;

  const repository = project?.repositories.length === 1 ? project.repositories[0] : undefined;
  const avatar = repository?.avatarUrl;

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
      {repository?.provider ? (
        <Svg width={16} height={16} viewBox="0 0 24 24">
          <Path d={forgeMarks[repository.provider]} fill={colors.mutedForeground} />
        </Svg>
      ) : (
        <Icon icon={project ? "knowledge" : "progress"} size={18} tone="mutedForeground" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { width: 20, height: 20, borderRadius: 4 },
  glyph: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
});
