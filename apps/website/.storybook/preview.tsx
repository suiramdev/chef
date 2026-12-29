import type { Preview } from "@storybook/react-vite";
import { configure } from "storybook/test";

import "../src/styles/global.css";

configure({ asyncUtilTimeout: 5000 });

const preview: Preview = {
  parameters: {
    layout: "fullscreen",
    controls: { expanded: true },
    backgrounds: { disable: true },
  },
  tags: ["autodocs"],
};

export default preview;
