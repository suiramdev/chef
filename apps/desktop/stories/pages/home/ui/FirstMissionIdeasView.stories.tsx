import { IconBolt } from "@pixilui/icons/react/bolt";
import { IconSearch } from "@pixilui/icons/react/search";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  FirstMissionIdeasView,
  IdeaView,
} from "../../../../src/renderer/pages/home/ui/FirstMissionIdeasView";

const explain = fn();

const meta = {
  title: "Home/First mission ideas",
  component: FirstMissionIdeasView,
  subcomponents: { IdeaView },
  args: {
    children: (
      <>
        <IdeaView
          icon={<IconSearch aria-hidden="true" />}
          title="Explain this project"
          description="How it’s built and where to look first"
          onChoose={explain}
        />
        <IdeaView
          icon={<IconBolt aria-hidden="true" />}
          title="Fix something small"
          description="Find one bug, fix it and test it"
          onChoose={fn()}
        />
      </>
    ),
  },
} satisfies Meta<typeof FirstMissionIdeasView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ideas: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Explain this project/ }));
    await expect(explain).toHaveBeenCalled();
  },
};
