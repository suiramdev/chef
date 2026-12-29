import type { ReactNode } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Icon } from "./icon";
import { PlainRows } from "./list";
import { Txt } from "./text";

const keepsEditorFocus =
  Platform.OS === "web"
    ? { onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() }
    : {};

export function MentionPickerView({
  empty,
  children,
}: {
  readonly empty?: string | null;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.panel} {...keepsEditorFocus}>
      <ScrollView keyboardShouldPersistTaps="always">
        {empty === null || empty === undefined ? (
          <PlainRows>{children}</PlainRows>
        ) : (
          <View style={styles.empty}>
            <Icon icon="search" size={18} tone="mutedForeground" />
            <Txt variant="small" tone="mutedForeground">
              {empty}
            </Txt>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    panel: {
      maxHeight: 264,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    empty: { flexDirection: "row", alignItems: "center", gap: 8, padding: 16 },
  }),
);
