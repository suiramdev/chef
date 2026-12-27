import * as Haptics from "expo-haptics";
import { type ReactNode, useEffect } from "react";
import {
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Switch as NativeSwitch,
  View,
  type ViewStyle,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";

import { type Colors, radius, themed, useColors } from "../lib/theme";
import { Icon, type IconName } from "./icon";
import { Txt } from "./text";

export function tapFeedback(): void {
  if (process.env.EXPO_OS === "ios")
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

function Spinning({ size, children }: { readonly size: number; readonly children: ReactNode }) {
  const turn = useSharedValue(0);
  const still = useReducedMotion();

  useEffect(() => {
    if (still) return;
    turn.set(withRepeat(withTiming(360, { duration: 800, easing: Easing.linear }), -1));

    return () => cancelAnimation(turn);
  }, [still, turn]);

  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));

  return <Animated.View style={[{ width: size, height: size }, spin]}>{children}</Animated.View>;
}

export function Spinner({
  size = 16,
  tone = "mutedForeground",
}: {
  readonly size?: number;
  readonly tone?: keyof Colors;
}) {
  const colors = useColors();

  return (
    <Spinning size={size}>
      <Svg width={size} height={size} viewBox="0 0 16 16" fill="none">
        <Circle cx={8} cy={8} r={6} stroke={colors[tone]} strokeWidth={2} opacity={0.2} />
        <Path d="M8 2a6 6 0 0 1 6 6" stroke={colors[tone]} strokeWidth={2} strokeLinecap="round" />
      </Svg>
    </Spinning>
  );
}

export type SpeckState = "idle" | "busy" | "unread" | "attention";

export function Speck({
  state,
  size = 14,
}: {
  readonly state: SpeckState;
  readonly size?: number;
}) {
  const colors = useColors();

  if (state === "busy")
    return (
      <Spinning size={size}>
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle
            cx={12}
            cy={12}
            r={9.25}
            stroke={colors.foreground}
            strokeWidth={3.8}
            opacity={0.22}
          />
          <Path
            d="M12 2.75A9.25 9.25 0 0 1 21.09 13.73"
            stroke={colors.foreground}
            strokeWidth={3.8}
            strokeLinecap="round"
          />
        </Svg>
      </Spinning>
    );

  const ink = state === "attention" ? colors.modified : colors.foreground;

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {state === "attention" ? (
        <Circle cx={12} cy={12} r={9.25} stroke={ink} strokeWidth={3.8} />
      ) : null}
      <Circle
        cx={12}
        cy={12}
        r={state === "unread" ? 6.65 : 2.85}
        fill={ink}
        opacity={state === "idle" ? 0.55 : 1}
      />
    </Svg>
  );
}

export type ButtonTone = "primary" | "secondary" | "outline" | "ghost" | "destructive";

export function Button({
  label,
  onPress,
  tone = "primary",
  size = "md",
  icon,
  busy = false,
  disabled = false,
  style,
  accessibilityHint,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly tone?: ButtonTone;
  readonly size?: "md" | "compact" | "sm";
  readonly icon?: IconName;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly accessibilityHint?: string;
}) {
  const styles = useStyles();
  const ink =
    tone === "primary" ? "primaryForeground" : tone === "destructive" ? "removed" : "foreground";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      hitSlop={size === "sm" ? 6 : 0}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        size === "sm" && styles.small,
        size === "compact" && styles.compact,
        styles[tone],
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {busy ? (
        <Spinner size={size === "md" ? 18 : 14} tone={ink} />
      ) : icon ? (
        <Icon icon={icon} size={size === "md" ? 20 : 17} tone={ink} />
      ) : null}
      <Txt variant={size === "md" ? "title" : "label"} tone={ink} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  tone = "plain",
  busy = false,
  disabled = false,
  ink,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly onPress: () => void;
  readonly tone?: "plain" | "filled" | "solid";
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly ink?: keyof Colors;
}) {
  const styles = useStyles();
  const color = ink ?? (tone === "solid" ? "primaryForeground" : "foreground");

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.target,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.round,
          tone === "filled" && styles.secondary,
          tone === "solid" && styles.primary,
        ]}
      >
        {busy ? <Spinner size={18} tone={color} /> : <Icon icon={icon} tone={color} />}
      </View>
    </Pressable>
  );
}

export function Switch({
  value,
  label,
  onChange,
  disabled,
}: {
  readonly value: boolean;
  readonly label: string;
  readonly onChange: (value: boolean) => void;
  readonly disabled?: boolean;
}) {
  const colors = useColors();

  return (
    <NativeSwitch
      accessibilityLabel={label}
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      trackColor={{ true: colors.accent, false: colors.input }}
      ios_backgroundColor={colors.input}
      thumbColor="#ffffff"
    />
  );
}

export function Chip({
  label,
  count,
  active = false,
  dot,
  icon,
  onPress,
}: {
  readonly label: string;
  readonly count?: number;
  readonly active?: boolean;
  readonly dot?: string;
  readonly icon?: IconName;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      {icon ? (
        <Icon icon={icon} size={16} tone={active ? "primaryForeground" : "foreground"} />
      ) : null}
      <Txt variant="label" tone={active ? "primaryForeground" : "foreground"} numberOfLines={1}>
        {label}
      </Txt>
      {count === undefined ? null : (
        <Txt variant="small" tone={active ? "primaryForeground" : "mutedForeground"}>
          {count}
        </Txt>
      )}
    </Pressable>
  );
}

export function ChipStrip({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.strip}
      contentContainerStyle={styles.stripContent}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export type TabItem<Id extends string> = {
  readonly id: Id;
  readonly label: string;
  readonly count?: number;
};

export function TabStrip<Id extends string>({
  tabs,
  active,
  onChange,
}: {
  readonly tabs: ReadonlyArray<TabItem<Id>>;
  readonly active: Id;
  readonly onChange: (id: Id) => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.tabs}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsContent}
        accessibilityRole="tablist"
      >
        {tabs.map((tab) => (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab.id === active }}
            onPress={() => onChange(tab.id)}
            style={styles.tab}
          >
            <Txt
              variant={tab.id === active ? "label" : "small"}
              tone={tab.id === active ? "foreground" : "mutedForeground"}
            >
              {tab.label}
            </Txt>
            {tab.count ? (
              <Txt variant="caption" tone="mutedForeground">
                {tab.count}
              </Txt>
            ) : null}
            {tab.id === active ? <View style={styles.tabMark} /> : null}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function Segmented<Id extends string>({
  options,
  value,
  onChange,
}: {
  readonly options: ReadonlyArray<{ readonly id: Id; readonly label: string }>;
  readonly value: Id;
  readonly onChange: (id: Id) => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {options.map((option) => (
        <Pressable
          key={option.id}
          accessibilityRole="tab"
          accessibilityState={{ selected: option.id === value }}
          onPress={() => onChange(option.id)}
          style={[styles.segment, option.id === value && styles.segmentActive]}
        >
          <Txt
            variant={option.id === value ? "label" : "small"}
            tone={option.id === value ? "foreground" : "mutedForeground"}
            numberOfLines={1}
          >
            {option.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    button: {
      height: 50,
      paddingHorizontal: 18,
      borderRadius: radius.field,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    small: { height: 36, paddingHorizontal: 13, borderRadius: 11, gap: 6 },
    compact: { height: 44, paddingHorizontal: 12, gap: 6 },
    primary: { backgroundColor: colors.primary },
    secondary: { backgroundColor: colors.active },
    outline: { borderWidth: 1, borderColor: colors.border },
    ghost: {},
    destructive: { backgroundColor: `${colors.destructive}26` },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
    target: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    round: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
    },
    chip: {
      height: 36,
      paddingHorizontal: 13,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    dot: { width: 8, height: 8, borderRadius: 4 },
    strip: { flexGrow: 0, flexShrink: 0 },
    stripContent: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
    tabs: { borderBottomWidth: 1, borderBottomColor: colors.border },
    tabsContent: { paddingHorizontal: 7 },
    tab: {
      height: 44,
      paddingHorizontal: 9,
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
    },
    tabMark: {
      position: "absolute",
      left: 9,
      right: 9,
      bottom: 0,
      height: 2,
      borderTopLeftRadius: 2,
      borderTopRightRadius: 2,
      backgroundColor: colors.foreground,
    },
    segmented: {
      flexDirection: "row",
      marginHorizontal: 16,
      marginVertical: 8,
      padding: 3,
      borderRadius: 13,
      backgroundColor: colors.active,
    },
    segment: { flex: 1, height: 38, alignItems: "center", justifyContent: "center" },
    segmentActive: { backgroundColor: colors.raised, borderRadius: 10 },
  }),
);
