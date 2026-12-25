import { useColorScheme } from "react-native";

import { usePreferences } from "../model/preferences";
import { themeColors } from "./theme-colors";

export type Colors = { readonly [Name in keyof typeof themeColors.light]: string };

export type Theme = { readonly dark: boolean; readonly colors: Colors };

export const radius = { chip: 10, field: 14, card: 16, sheet: 28 } as const;

export const fonts = {
  regular: "Allo-Regular",
  medium: "Allo-Medium",
  semibold: "Allo-SemiBold",
  bold: "Allo-Bold",
  mono: process.env.EXPO_OS === "ios" ? "Menlo" : "monospace",
} as const;

const themes: Record<"light" | "dark", Theme> = {
  light: { dark: false, colors: themeColors.light },
  dark: { dark: true, colors: themeColors.dark },
};

export function useTheme(): Theme {
  const system = useColorScheme();
  const { appearance } = usePreferences();

  return themes[(appearance === "system" ? system : appearance) === "dark" ? "dark" : "light"];
}

export function useColors(): Colors {
  return useTheme().colors;
}

export function themed<Styles>(make: (colors: Colors) => Styles): () => Styles {
  const made = new Map<Theme, Styles>();

  return function useStyles() {
    const theme = useTheme();
    const known = made.get(theme);

    if (known) return known;
    const styles = make(theme.colors);
    made.set(theme, styles);

    return styles;
  };
}
