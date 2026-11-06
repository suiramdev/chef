import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";

import { colors } from "../lib/theme";
import { environments } from "../model/environments";

export default function RootLayout() {
  useEffect(() => {
    void environments.load();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") environments.retryAll();
    });

    return () => subscription.remove();
  }, []);

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ title: "Missions" }} />
        <Stack.Screen name="environments" options={{ title: "Environments" }} />
        <Stack.Screen
          name="pair"
          options={{
            title: "Add environment",
            headerShown: false,
            presentation: "fullScreenModal",
          }}
        />
        <Stack.Screen
          name="env/[environmentId]/mission/[missionId]"
          options={{ title: "Mission" }}
        />
      </Stack>
    </>
  );
}
