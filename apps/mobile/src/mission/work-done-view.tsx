import { StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Button, IconButton } from "../ui/controls";
import { Icon } from "../ui/icon";
import { Txt } from "../ui/text";

export function WorkDoneView({
  text,
  open = false,
  action,
  asks = false,
  disabled,
  manual,
  manualDisabled,
  onAction,
  onManual,
  onDismiss,
}: {
  readonly text: string;
  readonly open?: boolean;
  readonly action: string;
  readonly asks?: boolean;
  readonly disabled?: boolean;
  readonly manual?: string;
  readonly manualDisabled?: boolean;
  readonly onAction: () => void;
  readonly onManual?: () => void;
  readonly onDismiss: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.box}>
      <Icon icon="pull-request" size={18} tone={open ? "added" : "mutedForeground"} />
      <Txt variant="small" style={styles.title}>
        {text}
      </Txt>
      <View style={styles.actions}>
        <Button
          label={action}
          icon={asks ? "ai" : undefined}
          size="sm"
          disabled={disabled}
          onPress={onAction}
        />
        {manual && onManual ? (
          <IconButton icon="edit" label={manual} disabled={manualDisabled} onPress={onManual} />
        ) : null}
        <IconButton icon="close" label="Close suggestion" onPress={onDismiss} />
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: {
      marginHorizontal: 12,
      marginBottom: 8,
      paddingVertical: 4,
      paddingLeft: 14,
      paddingRight: 4,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.card,
    },
    title: { flex: 1, minWidth: 92 },
    actions: { flexDirection: "row", alignItems: "center" },
  }),
);
