import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { radius, themed } from "../lib/theme";
import { AboveKeyboard } from "./above-keyboard";
import { IconButton } from "./controls";
import { holdTurn, takeTurn } from "./sheet-turns";
import { Txt } from "./text";

const opening = { duration: 260, easing: Easing.bezier(0.23, 1, 0.32, 1) };
const closing = { duration: 180, easing: Easing.bezier(0.4, 0, 1, 1) };

export function Sheet({
  open,
  title,
  onClose,
  onClosed,
  children,
  footer,
}: {
  readonly open: boolean;
  readonly title?: string;
  readonly onClose: () => void;
  readonly onClosed?: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(false);
  const offset = useSharedValue(height);

  useLayoutEffect(() => {
    if (mounted && !open) return holdTurn();
  }, [mounted, open]);

  useEffect(() => {
    if (open)
      return takeTurn(() => {
        setMounted(true);
        offset.set(withTiming(0, opening));
      });

    offset.set(
      withTiming(height, closing, (finished) => {
        if (finished) runOnJS(setMounted)(false);
      }),
    );
  }, [height, offset, open]);

  const closedOnAndroid = useEffectEvent(() => {
    if (Platform.OS === "android") onClosed?.();
  });

  const wasMounted = useRef(mounted);

  useEffect(() => {
    if (wasMounted.current && !mounted) closedOnAndroid();
    wasMounted.current = mounted;
  }, [mounted]);

  const drag = Gesture.Pan()
    .enabled(open)
    .activeOffsetY(8)
    .onUpdate((event) => {
      offset.set(event.translationY > 0 ? event.translationY : event.translationY / 6);
    })
    .onEnd((event) => {
      if (event.translationY > 110 || event.velocityY > 900) runOnJS(onClose)();
      else offset.set(withTiming(0, opening));
    });

  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));
  const fade = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - offset.get() / Math.max(1, height * 0.6)),
  }));

  return (
    <Modal
      transparent
      visible={mounted}
      onDismiss={onClosed}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, fade]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={styles.fill}
            onPress={onClose}
          />
        </Animated.View>
        <AboveKeyboard style={styles.dock} pointerEvents="box-none">
          <Animated.View
            accessibilityViewIsModal
            style={[styles.sheet, { maxHeight: height - insets.top - 24 }, slide]}
          >
            <GestureDetector gesture={drag}>
              <View>
                <View style={styles.grip}>
                  <View style={styles.gripMark} />
                </View>
                {title ? (
                  <View style={styles.header}>
                    <Txt variant="heading" accessibilityRole="header" style={styles.fill}>
                      {title}
                    </Txt>
                    <IconButton icon="close" label="Close" tone="filled" onPress={onClose} />
                  </View>
                ) : null}
              </View>
            </GestureDetector>
            <ScrollView
              style={styles.body}
              contentContainerStyle={{ paddingBottom: footer ? 12 : insets.bottom + 12 }}
              keyboardShouldPersistTaps="handled"
              alwaysBounceVertical={false}
            >
              {children}
            </ScrollView>
            {footer ? (
              <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                {footer}
              </View>
            ) : null}
          </Animated.View>
        </AboveKeyboard>
      </GestureHandlerRootView>
    </Modal>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    scrim: { backgroundColor: "rgba(0, 0, 0, 0.42)" },
    dock: { flex: 1, justifyContent: "flex-end" },
    sheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: radius.sheet,
      borderTopRightRadius: radius.sheet,
      overflow: "hidden",
    },
    grip: { height: 20, alignItems: "center", justifyContent: "center" },
    gripMark: { width: 36, height: 5, borderRadius: 3, backgroundColor: colors.border },
    header: {
      minHeight: 48,
      paddingLeft: 20,
      paddingRight: 8,
      paddingBottom: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    body: { flexGrow: 0, flexShrink: 1 },
    footer: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  }),
);
