import type { ViewProps } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

export function AboveKeyboard({ style, ...props }: ViewProps) {
  const { height } = useReanimatedKeyboardAnimation();
  const room = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -height.value) }));

  return <Animated.View {...props} style={[style, room]} />;
}
