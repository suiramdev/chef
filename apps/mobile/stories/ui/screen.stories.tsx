import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { Button, IconButton } from "../../src/ui/controls";
import { Row } from "../../src/ui/list";
import { LargeTitle, NavBar, Screen } from "../../src/ui/screen";

const goBack = fn();

const meta = {
  title: "UI/Screen",
  component: Screen,
  args: {
    header: <NavBar title="Settings" onBack={goBack} />,
    children: <Row title="Appearance" value="Dark" />,
  },
} satisfies Meta<typeof Screen>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await expect(goBack).toHaveBeenCalled();
  },
};

export const WithSubtitle: Story = {
  args: {
    header: (
      <NavBar
        title="Fix the scaling test"
        subtitle="Recipes"
        close
        onBack={fn()}
        onTitlePress={fn()}
        actions={<IconButton icon="search" label="Search" onPress={fn()} />}
      />
    ),
  },
};

export const FirstScreen: Story = {
  args: {
    header: (
      <LargeTitle
        title="Missions"
        actions={<IconButton icon="search" label="Search" onPress={fn()} />}
      />
    ),
    tabs: true,
  },
};

export const WithFooter: Story = {
  args: { footer: <Button label="Save" onPress={fn()} />, scroll: false },
};
