import { type ReactNode, useEffect } from "react";
import { StyleSheet, View } from "react-native";

import { useColors } from "../src/lib/theme";
import { type Preferences, setPreferences } from "../src/model/preferences";

const styles = StyleSheet.create({
  phone: { width: 390, maxWidth: "100%", padding: 16 },
});

export function StorySurface({
  appearance,
  children,
}: {
  appearance: Preferences["appearance"];
  children: ReactNode;
}) {
  const colors = useColors();

  useEffect(() => setPreferences({ appearance }), [appearance]);

  return <View style={[styles.phone, { backgroundColor: colors.background }]}>{children}</View>;
}
