import type { ViewProps } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const gapAboveKeyboard = 8;

export function AboveKeyboard({ style, ...props }: ViewProps) {
  const { height } = useReanimatedKeyboardAnimation();
  const { bottom } = useSafeAreaInsets();
  const homeIndicatorRoom = Math.max(0, bottom - gapAboveKeyboard);
  const room = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, -height.value - homeIndicatorRoom),
  }));

  return <Animated.View {...props} style={[style, room]} />;
}
