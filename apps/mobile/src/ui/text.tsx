import type { ReactNode } from "react";
import { type StyleProp, StyleSheet, Text, type TextProps, type TextStyle } from "react-native";

import { type Colors, fonts, useColors } from "../lib/theme";

const variants = StyleSheet.create({
  display: { fontFamily: fonts.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
  heading: { fontFamily: fonts.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.1 },
  title: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  item: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 21 },
  label: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  small: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  mono: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 20 },
});

export type TextVariant = keyof typeof variants;

export function Txt({
  variant = "body",
  tone = "foreground",
  style,
  children,
  ...props
}: Omit<TextProps, "style"> & {
  readonly variant?: TextVariant;
  readonly tone?: keyof Colors;
  readonly style?: StyleProp<TextStyle>;
  readonly children?: ReactNode;
}) {
  const colors = useColors();

  return (
    <Text
      maxFontSizeMultiplier={1.6}
      {...props}
      style={[variants[variant], { color: colors[tone] }, style]}
    >
      {children}
    </Text>
  );
}
