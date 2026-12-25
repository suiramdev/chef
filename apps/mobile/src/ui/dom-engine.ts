import { Platform } from "react-native";

export const domEngine = { useExpoDOMWebView: Platform.OS === "android" } as const;
