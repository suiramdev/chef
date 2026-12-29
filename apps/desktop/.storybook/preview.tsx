import { Toaster } from "@chef/ui/components/sonner";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import { FluidProvider } from "@chef/ui/fluid/provider";
import { withThemeByClassName } from "@storybook/addon-themes";
import type { Preview } from "@storybook/react-vite";
import { configure } from "storybook/test";

import { StoryRouter } from "./story-router";

import "../src/renderer/app/styles.css";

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
    (Story) => (
      <FluidProvider>
        <TooltipProvider delay={400}>
          <StoryRouter>
            <Story />
          </StoryRouter>
          <Toaster position="bottom-left" />
        </TooltipProvider>
      </FluidProvider>
    ),
    withThemeByClassName({
      themes: { light: "", dark: "dark" },
      defaultTheme: "light",
    }),
  ],
  parameters: {
    layout: "centered",
    controls: { expanded: true },
    backgrounds: { disable: true },
  },
  tags: ["autodocs"],
};

export default preview;
