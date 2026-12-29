import type { ComponentRef, ReactNode, Ref } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { themed } from "../lib/theme";
import { Button } from "./controls";
import { Field } from "./field";
import { Icon } from "./icon";
import { Txt } from "./text";

export function ApprovalOptionView({
  label,
  description,
  chosen,
  multiple,
  onPress,
}: {
  readonly label: string;
  readonly description?: string;
  readonly chosen: boolean;
  readonly multiple: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ checked: chosen }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, (chosen || pressed) && styles.optionChosen]}
    >
      <View
        style={[
          styles.mark,
          multiple && styles.markSquare,
          chosen && (multiple ? styles.markOn : styles.markDot),
        ]}
      >
        {chosen && multiple ? <Icon icon="check" size={13} tone="primaryForeground" /> : null}
      </View>
      <View style={styles.fill}>
        <Txt variant="item">{label}</Txt>
        {description ? (
          <Txt variant="caption" tone="mutedForeground">
            {description}
          </Txt>
        ) : null}
      </View>
    </Pressable>
  );
}

export function QuestionView({
  question,
  other,
  writing,
  autoFocus = false,
  onOther,
  onWriting,
  children,
}: {
  readonly question: string;
  readonly other: string;
  readonly writing: boolean;
  readonly autoFocus?: boolean;
  readonly onOther: (text: string) => void;
  readonly onWriting?: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View>
      <Txt variant="title" accessibilityRole="header" style={styles.words}>
        {question}
      </Txt>
      {children}
      {writing ? (
        <View style={styles.other} onLayout={onWriting}>
          <Field
            accessibilityLabel="Other answer"
            placeholder="Your answer"
            autoFocus={autoFocus}
            value={other}
            onChangeText={onOther}
          />
        </View>
      ) : null}
    </View>
  );
}

export function CredentialFieldsView({
  reason,
  fields,
  children,
}: {
  readonly reason: string;
  readonly fields: ReactNode;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.credentials}>
      <View style={styles.request}>
        <Txt variant="caption" tone="mutedForeground">
          {reason}
        </Txt>
        {fields}
        <Txt variant="label">Available to</Txt>
      </View>
      {children}
    </View>
  );
}

export function CredentialFieldView({
  label,
  saved = false,
  value,
  busy = false,
  onChange,
}: {
  readonly label: string;
  readonly saved?: boolean;
  readonly value: string;
  readonly busy?: boolean;
  readonly onChange: (value: string) => void;
}) {
  return (
    <Field
      label={label}
      help={saved ? "Replaces the saved one." : undefined}
      value={value}
      onChangeText={onChange}
      editable={!busy}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
    />
  );
}

export function ToolRequestView({
  description,
  reason,
  target,
  always,
  input,
  details,
  onDetails,
}: {
  readonly description: string;
  readonly reason?: string | null;
  readonly target?: string;
  readonly always?: string;
  readonly input: string;
  readonly details: boolean;
  readonly onDetails: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.request}>
      <Txt variant="caption" tone="mutedForeground">
        {description}
      </Txt>
      {reason ? (
        <View style={styles.reason}>
          <Icon icon="warning" size={16} tone="removed" />
          <Txt variant="caption" tone="removed" style={styles.fill}>
            {reason}
          </Txt>
        </View>
      ) : null}
      {target ? (
        <Txt variant="mono" selectable style={styles.target}>
          {target}
        </Txt>
      ) : null}
      {always ? (
        <Txt variant="caption" tone="mutedForeground">
          Always allow remembers {always}.
        </Txt>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: details }}
        hitSlop={{ top: 6, bottom: 8 }}
        onPress={onDetails}
        style={styles.toggle}
      >
        <Txt variant="label" tone="mutedForeground">
          Request details
        </Txt>
        <Icon icon={details ? "disclosure" : "forward"} size={15} tone="mutedForeground" />
      </Pressable>
      {details ? (
        <Txt variant="mono" selectable style={styles.target}>
          {input}
        </Txt>
      ) : null}
    </View>
  );
}

export function ApprovalPanelView({
  title,
  progress,
  avatar,
  quiet = false,
  folded = false,
  step = 0,
  scrollerRef,
  pending,
  busy = false,
  incomplete = false,
  confirmLabel,
  onFold,
  onDeny,
  onBack,
  onAlways,
  onConfirm,
  children,
}: {
  readonly title: string;
  readonly progress?: string;
  readonly avatar?: ReactNode;
  readonly quiet?: boolean;
  readonly folded?: boolean;
  readonly step?: number;
  readonly scrollerRef?: Ref<ComponentRef<typeof ScrollView>>;
  readonly pending?: string | null;
  readonly busy?: boolean;
  readonly incomplete?: boolean;
  readonly confirmLabel: string;
  readonly onFold: () => void;
  readonly onDeny: () => void;
  readonly onBack?: () => void;
  readonly onAlways?: () => void;
  readonly onConfirm: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();
  const { height } = useWindowDimensions();

  return (
    <View style={styles.panel}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, progress].filter(Boolean).join(", ")}
        accessibilityHint={folded ? "Shows the request" : "Hides the request to read the chat"}
        accessibilityState={{ expanded: !folded }}
        onPress={onFold}
        style={styles.head}
      >
        {avatar}
        <Txt
          variant={quiet && !folded ? "caption" : "label"}
          tone={quiet && !folded ? "mutedForeground" : "foreground"}
          numberOfLines={1}
          style={styles.fill}
        >
          {title}
        </Txt>
        {progress ? (
          <Txt variant="caption" tone="mutedForeground">
            {progress}
          </Txt>
        ) : null}
        <Icon icon={folded ? "chevron-up" : "disclosure"} size={18} tone="mutedForeground" />
      </Pressable>
      {folded ? null : (
        <>
          <ScrollView
            key={step}
            ref={scrollerRef}
            style={{ maxHeight: height * 0.48 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            alwaysBounceVertical={false}
          >
            {children}
          </ScrollView>
          <View style={styles.actions}>
            <Button
              label="Deny"
              size="compact"
              tone="secondary"
              busy={pending === "deny"}
              disabled={busy}
              onPress={onDeny}
            />
            {onBack ? (
              <Button
                label="Back"
                size="compact"
                tone="secondary"
                disabled={busy}
                onPress={onBack}
              />
            ) : null}
            {onAlways ? (
              <Button
                label="Always allow"
                size="compact"
                tone="secondary"
                busy={pending === "always"}
                disabled={busy}
                onPress={onAlways}
              />
            ) : null}
            <Button
              label={confirmLabel}
              size="compact"
              busy={pending === "once"}
              disabled={busy || incomplete}
              onPress={onConfirm}
              style={styles.main}
            />
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    panel: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
    head: {
      minHeight: 44,
      paddingHorizontal: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    content: { paddingBottom: 8 },
    words: { paddingHorizontal: 16, paddingBottom: 6 },
    credentials: { gap: 8 },
    request: { paddingHorizontal: 16, gap: 8 },
    reason: { flexDirection: "row", gap: 7 },
    target: {
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 10,
      overflow: "hidden",
      backgroundColor: colors.active,
    },
    toggle: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 4 },
    option: {
      minHeight: 44,
      marginHorizontal: 8,
      paddingVertical: 7,
      paddingHorizontal: 8,
      borderRadius: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    optionChosen: { backgroundColor: colors.active },
    other: { paddingHorizontal: 16, paddingTop: 4 },
    mark: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: colors.mutedForeground,
      alignItems: "center",
      justifyContent: "center",
    },
    markSquare: { borderRadius: 6 },
    markDot: { borderWidth: 6, borderColor: colors.foreground },
    markOn: { backgroundColor: colors.foreground, borderColor: colors.foreground },
    actions: {
      paddingTop: 6,
      paddingHorizontal: 16,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    main: { flexGrow: 1 },
  }),
);
