import { syncSpinners } from "@chef/ui/components/spinner";
import { withThemeByClassName } from "@storybook/addon-themes";

import "@chef/ui/styles.css";
import type { Preview } from "@storybook/react-vite";

syncSpinners(document);

const preview: Preview = {
  decorators: [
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
