import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Icon } from "./icon";
import { Txt } from "./text";

export function HeldMessagesView({
  count,
  children,
}: {
  readonly count: number;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Icon icon="queue-message" size={18} tone="mutedForeground" />
      <View style={styles.text}>
        <Txt variant="caption" tone="mutedForeground">
          {count} {count === 1 ? "message" : "messages"} waiting for the agent’s next step
        </Txt>
        {children}
      </View>
    </View>
  );
}

export function HeldMessageView({ prompt }: { readonly prompt: string }) {
  return (
    <Txt variant="small" numberOfLines={1}>
      {prompt}
    </Txt>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: {
      marginHorizontal: 16,
      marginTop: 6,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 14,
      flexDirection: "row",
      gap: 10,
      backgroundColor: colors.active,
    },
    text: { flex: 1, minWidth: 0 },
  }),
);
