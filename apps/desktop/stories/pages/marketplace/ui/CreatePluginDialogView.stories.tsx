import { IconChecklist } from "@pixilui/icons/react/checklist";
import { IconKanban } from "@pixilui/icons/react/kanban";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  CreatePluginDialogView,
  PluginIdeaView,
  PluginSkillOff,
  PluginToolsMissing,
} from "../../../../src/renderer/pages/marketplace/ui/CreatePluginDialogView";

const startBoard = fn();

const turnOn = fn();

const meta = {
  title: "Marketplace/Create plug-in dialog",
  component: CreatePluginDialogView,
  args: {
    onClose: fn(),
    children: (
      <>
        <PluginIdeaView
          icon={<IconKanban aria-hidden="true" />}
          title="Mission board"
          summary="A page with your missions in columns."
          disabled={false}
          onStart={startBoard}
        />
        <PluginIdeaView
          icon={<IconChecklist aria-hidden="true" />}
          title="Checklist button"
          summary="Add your usual instructions to a message in one click."
          disabled={false}
          onStart={fn()}
        />
      </>
    ),
  },
} satisfies Meta<typeof CreatePluginDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

const blockedIdea = (
  <PluginIdeaView
    icon={<IconKanban aria-hidden="true" />}
    title="Mission board"
    summary="A page with your missions in columns."
    disabled
    onStart={fn()}
  />
);

export const Ideas: Story = {
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: /Mission board/ }));
    await expect(startBoard).toHaveBeenCalledOnce();
  },
};

export const SkillOff: Story = {
  args: {
    notice: <PluginSkillOff skill="build-plugin" onTurnOn={turnOn} />,
    children: blockedIdea,
  },
  play: async () => {
    await expect(await screen.findByRole("button", { name: /Mission board/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Turn on" }));
    await expect(turnOn).toHaveBeenCalledOnce();
  },
};

export const ToolsMissing: Story = {
  args: { notice: <PluginToolsMissing />, children: blockedIdea },
};
