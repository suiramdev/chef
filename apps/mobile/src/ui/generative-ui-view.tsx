import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Button } from "./controls";
import { Txt } from "./text";

export function WithdrawnInterfaceView({ title }: { readonly title?: string | null }) {
  return (
    <Txt variant="small" tone="mutedForeground">
      {title ? `“${title}” couldn’t be shown.` : "This interface couldn’t be shown."}
    </Txt>
  );
}

export function GenerativeUiView({
  title,
  height,
  tall = false,
  expanded = false,
  onToggle,
  children,
}: {
  readonly title?: string | null;
  readonly height: number;
  readonly tall?: boolean;
  readonly expanded?: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.block}>
      <Txt variant="caption" tone="mutedForeground">
        {title || "Interface"}
      </Txt>
      <View style={[styles.frame, { height }]}>{children}</View>
      {tall ? (
        <Button
          label={expanded ? "Collapse" : "Expand"}
          size="sm"
          tone="ghost"
          onPress={onToggle}
          style={styles.toggle}
        />
      ) : null}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    block: { gap: 6 },
    frame: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      overflow: "hidden",
    },
    toggle: { alignSelf: "flex-start" },
  }),
);
