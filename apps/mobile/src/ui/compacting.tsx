import { StyleSheet, View } from "react-native";

import type { EnvironmentView } from "../model/environments";
import { Spinner } from "./controls";
import { Txt } from "./text";

export function Compacting({
  environment,
  threadId,
}: {
  readonly environment: EnvironmentView;
  readonly threadId: string | null;
}) {
  if (
    threadId === null ||
    environment.state !== "connected" ||
    !environment.snapshot?.compactingThreadIds?.includes(threadId)
  )
    return null;

  return (
    <View style={styles.row} accessibilityRole="alert">
      <Spinner size={14} />
      <Txt variant="small" tone="mutedForeground">
        Compacting the conversation…
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
});
