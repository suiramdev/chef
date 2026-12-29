import { withThemeByClassName } from "@storybook/addon-themes";
import type { Preview } from "@storybook/react-vite";
import { FrameworkProvider } from "fumadocs-core/framework";
import { RootProvider } from "fumadocs-ui/provider/base";
import { configure } from "storybook/test";

import "../src/app/global.css";

const router = {
  push: (href: string) => history.pushState(null, "", href),
  refresh: () => location.reload(),
};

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
      <FrameworkProvider
        usePathname={() => location.pathname}
        useParams={() => ({})}
        useRouter={() => router}
      >
        <RootProvider search={{ enabled: false }} theme={{ enabled: false }}>
          <Story />
        </RootProvider>
      </FrameworkProvider>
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
