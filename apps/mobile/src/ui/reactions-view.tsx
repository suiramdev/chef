import { type ReactNode, useEffect, useEffectEvent } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
  ZoomOut,
} from "react-native-reanimated";

import { themed } from "../lib/theme";
import { tapFeedback } from "./controls";

const burstDuration = 700;

const landing = { damping: 11, stiffness: 260 };

const particles = Array.from({ length: 7 }, (_, index) => {
  const angle = -Math.PI * (0.12 + (0.76 * index) / 6);
  const reach = 44 + (index % 2) * 14;

  return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach, turn: (index - 3) * 14 };
});

function Particle({
  emoji,
  flight,
  x,
  y,
  turn,
}: {
  readonly emoji: string;
  readonly flight: SharedValue<number>;
  readonly x: number;
  readonly y: number;
  readonly turn: number;
}) {
  const styles = useStyles();

  const flying = useAnimatedStyle(() => {
    const at = flight.get();

    return {
      opacity: at === 0 ? 0 : Math.min(1, at * 6, (1 - at) * 3),
      transform: [
        { translateX: x * at },
        { translateY: y * at },
        { rotate: `${turn * at}deg` },
        { scale: 0.5 + 0.4 * at },
      ],
    };
  });

  return <Animated.Text style={[styles.particle, flying]}>{emoji}</Animated.Text>;
}

function Burst({ emoji, onDone }: { readonly emoji: string; readonly onDone?: () => void }) {
  const styles = useStyles();
  const flight = useSharedValue(0);
  const finish = useEffectEvent(() => onDone?.());

  useEffect(() => {
    const landed = () => finish();

    flight.set(
      withTiming(1, { duration: burstDuration, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(landed)();
      }),
    );
  }, [flight]);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.burst}
    >
      {particles.map(({ x, y, turn }) => (
        <Particle key={turn} emoji={emoji} flight={flight} x={x} y={y} turn={turn} />
      ))}
    </View>
  );
}

export function ReactionsView({
  mine = false,
  children,
}: {
  readonly mine?: boolean;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return <View style={[styles.reactions, mine ? styles.mine : undefined]}>{children}</View>;
}

export function ReactionChipView({
  emoji,
  label,
  waiting = false,
  picked = false,
  onCelebrated,
  onPress,
}: {
  readonly emoji: string;
  readonly label: string;
  readonly waiting?: boolean;
  readonly picked?: boolean;
  readonly onCelebrated?: () => void;
  readonly onPress?: () => void;
}) {
  const styles = useStyles();
  const still = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (picked && !still)
      scale.set(
        withSequence(withTiming(0.4, { duration: 0 }), withDelay(40, withSpring(1, landing))),
      );
  }, [picked, scale, still]);

  const popping = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return (
    <Animated.View exiting={ZoomOut.duration(120)}>
      <Animated.View style={popping}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={waiting ? `${label}, waiting for the agent’s next step` : label}
          accessibilityHint={onPress ? "Takes back this reaction" : undefined}
          disabled={!onPress}
          hitSlop={8}
          onPress={onPress}
          style={styles.chip}
        >
          <Text style={[styles.chipEmoji, waiting ? styles.waiting : undefined]}>{emoji}</Text>
        </Pressable>
      </Animated.View>
      {picked && !still ? <Burst emoji={emoji} onDone={onCelebrated} /> : null}
    </Animated.View>
  );
}

export function ReactionBarView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return (
    <View accessibilityLabel="React" style={styles.bar}>
      {children}
    </View>
  );
}

export function ReactionOptionView({
  emoji,
  label,
  index = 0,
  reacted = false,
  onPress,
}: {
  readonly emoji: string;
  readonly label: string;
  readonly index?: number;
  readonly reacted?: boolean;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Animated.View entering={ZoomIn.delay(80 + index * 25).duration(200)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: reacted }}
        onPress={() => {
          tapFeedback();
          onPress();
        }}
        style={({ pressed }) => [
          styles.option,
          reacted || pressed ? styles.optionOn : undefined,
          pressed ? styles.pressed : undefined,
        ]}
      >
        <Text style={styles.optionEmoji}>{emoji}</Text>
      </Pressable>
    </Animated.View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    reactions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      marginTop: -6,
      paddingHorizontal: 10,
      zIndex: 1,
    },
    mine: { justifyContent: "flex-end" },
    chip: {
      height: 30,
      minWidth: 40,
      paddingHorizontal: 9,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.card,
    },
    chipEmoji: { fontSize: 16, lineHeight: 21 },
    waiting: { opacity: 0.55 },
    burst: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: "center",
      justifyContent: "center",
    },
    particle: { position: "absolute", fontSize: 15, lineHeight: 20 },
    bar: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingHorizontal: 20,
      paddingBottom: 12,
    },
    option: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
    },
    optionOn: { backgroundColor: colors.active },
    pressed: { transform: [{ scale: 0.88 }] },
    optionEmoji: { fontSize: 27, lineHeight: 34 },
  }),
);
