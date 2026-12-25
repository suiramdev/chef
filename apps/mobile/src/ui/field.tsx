import { type ReactNode, useState } from "react";
import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";

import { fonts, radius, themed, useColors } from "../lib/theme";
import { Icon } from "./icon";
import { Txt } from "./text";

export function Field({
  label,
  help,
  error,
  warning,
  mono = false,
  area = false,
  action,
  ...input
}: Omit<TextInputProps, "style"> & {
  readonly label?: string;
  readonly help?: string;
  readonly error?: string | null;
  readonly warning?: string | null;
  readonly mono?: boolean;
  readonly area?: boolean;
  readonly action?: ReactNode;
}) {
  const styles = useStyles();
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  const note = error ?? warning ?? help;

  return (
    <View style={styles.field}>
      {label ? <Txt variant="label">{label}</Txt> : null}
      <View
        style={[
          styles.box,
          area && styles.area,
          focused && { borderColor: colors.accent },
          warning ? { borderColor: colors.warning } : null,
          error ? { borderColor: colors.destructive } : null,
        ]}
      >
        <TextInput
          accessibilityLabel={label ?? input.placeholder}
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.accent}
          multiline={area}
          textAlignVertical={area ? "top" : "center"}
          {...input}
          onFocus={(event) => {
            setFocused(true);
            input.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            input.onBlur?.(event);
          }}
          style={[styles.input, mono && styles.mono, area && styles.areaInput]}
        />
        {action}
      </View>
      {note ? (
        <Txt
          variant="caption"
          tone={error ? "removed" : warning ? "modified" : "mutedForeground"}
          accessibilityLiveRegion={error ? "polite" : "none"}
        >
          {note}
        </Txt>
      ) : null}
    </View>
  );
}

export function SearchField({
  value,
  onChangeText,
  placeholder,
  autoFocus,
}: {
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly placeholder: string;
  readonly autoFocus?: boolean;
}) {
  const styles = useStyles();
  const colors = useColors();

  return (
    <View style={styles.search}>
      <Icon icon="search" size={18} tone="mutedForeground" />
      <TextInput
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        selectionColor={colors.accent}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        clearButtonMode="while-editing"
        returnKeyType="search"
        style={styles.searchInput}
      />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    field: { gap: 7 },
    box: {
      minHeight: 50,
      paddingLeft: 14,
      paddingRight: 6,
      borderRadius: radius.field,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.card,
      flexDirection: "row",
      alignItems: "center",
    },
    area: { minHeight: 112, alignItems: "flex-start" },
    input: {
      flex: 1,
      minWidth: 0,
      paddingVertical: 12,
      paddingRight: 8,
      color: colors.foreground,
      fontFamily: fonts.regular,
      fontSize: 16,
    },
    areaInput: { minHeight: 100, maxHeight: 280, lineHeight: 22 },
    mono: { fontFamily: fonts.mono, fontSize: 15 },
    search: {
      height: 42,
      marginHorizontal: 16,
      marginVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.active,
    },
    searchInput: {
      flex: 1,
      height: 42,
      color: colors.foreground,
      fontFamily: fonts.regular,
      fontSize: 16,
    },
  }),
);
