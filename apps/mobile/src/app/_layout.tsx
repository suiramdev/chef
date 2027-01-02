import "../lib/polyfills";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { useTheme } from "../lib/theme";
import { environments } from "../model/environments";
import { useNotifications } from "../model/notifications";
import { loadPreferences } from "../model/preferences";
import { AvatarStudio } from "../ui/avatar-studio";
import { Toaster } from "../ui/toast";

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { dark, colors } = useTheme();
  const [loaded, setLoaded] = useState(false);
  const [fonts, fontError] = useFonts({
    "Allo-Regular": require("../../assets/fonts/Allo-Regular.ttf"),
    "Allo-Medium": require("../../assets/fonts/Allo-Medium.ttf"),
    "Allo-SemiBold": require("../../assets/fonts/Allo-SemiBold.ttf"),
    "Allo-Bold": require("../../assets/fonts/Allo-Bold.ttf"),
  });

  const ready = loaded && (fonts || fontError !== null);

  useNotifications(ready);

  useEffect(() => {
    void Promise.all([loadPreferences(), environments.load()]).finally(() => setLoaded(true));

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") environments.retryAll();
    });

    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardProvider>
        <StatusBar style={dark ? "light" : "dark"} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          <Stack.Screen name="pair" options={{ presentation: "fullScreenModal" }} />
          <Stack.Screen name="new" options={{ presentation: "modal" }} />
        </Stack>
        <Toaster />
        <AvatarStudio />
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
