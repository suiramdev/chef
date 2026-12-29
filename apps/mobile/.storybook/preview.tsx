import type { Preview } from "@storybook/react-native-web-vite";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { configure } from "storybook/test";

import { StorySurface } from "./story-surface";

import "./fonts.css";

configure({ asyncUtilTimeout: 5000 });

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "Theme",
      toolbar: { dynamicTitle: true, icon: "mirror", items: ["light", "dark"] },
    },
  },
  initialGlobals: { theme: "light" },
  decorators: [
    (Story, { globals }) => (
      <GestureHandlerRootView>
        <SafeAreaProvider>
          <KeyboardProvider>
            <StorySurface appearance={globals.theme === "dark" ? "dark" : "light"}>
              <Story />
            </StorySurface>
          </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    ),
  ],
  parameters: {
    layout: "centered",
    controls: { expanded: true },
  },
  tags: ["autodocs"],
};

export default preview;
