import { StyleSheet, View } from "react-native";

import { Spinner } from "./controls";
import { Txt } from "./text";

export function CompactingView() {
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
