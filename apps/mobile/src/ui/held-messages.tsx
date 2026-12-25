import type { HeldMessage } from "@chef/domain";
import { StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Icon } from "./icon";
import { Txt } from "./text";

export function HeldMessages({ messages }: { readonly messages: ReadonlyArray<HeldMessage> }) {
  const styles = useStyles();

  if (messages.length === 0) return null;

  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Icon icon="queue-message" size={18} tone="mutedForeground" />
      <View style={styles.text}>
        <Txt variant="caption" tone="mutedForeground">
          {messages.length} {messages.length === 1 ? "message" : "messages"} waiting for the agent’s
          next step
        </Txt>
        {messages.map((message) => (
          <Txt key={message.id} variant="small" numberOfLines={1}>
            {message.prompt}
          </Txt>
        ))}
      </View>
    </View>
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
