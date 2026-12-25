import { type StyleProp, View, type ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";

import { type Colors, useColors } from "../lib/theme";
import { type IconPath, iconShapes } from "./icon-shapes";

export type IconName = keyof typeof iconShapes;

export function Icon({
  icon,
  size = 22,
  tone = "foreground",
  color,
  style,
}: {
  readonly icon: IconName;
  readonly size?: number;
  readonly tone?: keyof Colors;
  readonly color?: string;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const ink = color ?? colors[tone];
  const shapes: ReadonlyArray<IconPath> = iconShapes[icon];

  return (
    <View
      style={style}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        {shapes.map(({ d, solid }) =>
          solid ? (
            <Path key={d} d={d} fill={ink} />
          ) : (
            <Path
              key={d}
              d={d}
              stroke={ink}
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ),
        )}
      </Svg>
    </View>
  );
}
