import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AboveKeyboard } from "../ui/above-keyboard";
import { Button, ChipStrip } from "../ui/controls";
import { Empty } from "../ui/feedback";
import { Icon, type IconName } from "../ui/icon";
import { Txt } from "../ui/text";

const night = "#111111";

const keys: ReadonlyArray<{
  readonly label: string;
  readonly text?: string;
  readonly icon?: IconName;
  readonly data: string;
}> = [
  { label: "Escape", text: "esc", data: "\u001b" },
  { label: "Tab", text: "tab", data: "\t" },
  { label: "Control C", text: "^C", data: "\u0003" },
  { label: "Control D", text: "^D", data: "\u0004" },
  { label: "Left", icon: "arrow-left", data: "\u001b[D" },
  { label: "Up", icon: "arrow-up", data: "\u001b[A" },
  { label: "Down", icon: "arrow-down", data: "\u001b[B" },
  { label: "Right", icon: "arrow-right", data: "\u001b[C" },
];

export function ShellView({
  note,
  again,
  onAgain,
  onKey,
  children,
}: {
  readonly note?: string | null;
  readonly again?: "New shell" | "Reconnect";
  readonly onAgain: () => void;
  readonly onKey: (data: string) => void;
  readonly children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();

  return (
    <AboveKeyboard style={styles.shell}>
      <View style={styles.screen}>{children}</View>
      {note ? (
        <View style={styles.note}>
          <Txt variant="caption" style={styles.ink} accessibilityLiveRegion="polite">
            {note}
          </Txt>
          {again ? (
            <Button
              label={again}
              size="sm"
              tone="secondary"
              onPress={onAgain}
              style={styles.again}
            />
          ) : null}
        </View>
      ) : null}
      <View style={[styles.keys, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {keys.map(({ label, text, icon, data }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => onKey(data)}
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
          >
            {icon ? (
              <Icon icon={icon} size={18} color="#ffffff" />
            ) : (
              <Txt variant="small" style={styles.ink}>
                {text}
              </Txt>
            )}
          </Pressable>
        ))}
      </View>
    </AboveKeyboard>
  );
}

export function NoTerminalView({
  reason,
  server,
  onScan,
}: {
  readonly reason: "locked" | "archived";
  readonly server: string;
  readonly onScan: () => void;
}) {
  return reason === "locked" ? (
    <Empty
      icon="lock"
      title="This phone can’t open a terminal"
      detail={`It was paired without Terminal access. Make a new code on ${server} with Terminal turned on, then scan it.`}
      action={<Button label="Scan new code" icon="qr-code" onPress={onScan} />}
    />
  ) : (
    <Empty
      icon="terminal"
      title="No terminal here"
      detail="Restore this mission to open its terminal."
    />
  );
}

export function MissionTerminalView({
  choices,
  children,
}: {
  readonly choices?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <View style={styles.shell}>
      {choices ? <ChipStrip>{choices}</ChipStrip> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: night },
  screen: { flex: 1, backgroundColor: night },
  ink: { color: "#ffffff" },
  note: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  again: { backgroundColor: "#ffffff" },
  keys: {
    flexDirection: "row",
    gap: 6,
    paddingTop: 8,
    paddingHorizontal: 8,
    backgroundColor: "#1d1d1d",
  },
  key: {
    flex: 1,
    height: 42,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  keyPressed: { backgroundColor: "rgba(255, 255, 255, 0.3)" },
});
