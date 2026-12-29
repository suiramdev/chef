import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { PersonAvatar } from "../../../../src/renderer/pages/contributions/ui/item-parts";
import {
  AgentOptionView,
  HandOffView,
  NoAgentView,
  StartMissionView,
} from "../../../../src/renderer/pages/contributions/ui/StartMissionView";

const handOffToReviewer = fn();

const meta = {
  title: "Contributions/Start mission",
  component: StartMissionView,
  args: {
    primary: true,
    onStart: fn(),
    handOff: (
      <HandOffView noun="pull request">
        <AgentOptionView
          name="Reviewer"
          title="Reads pull requests"
          icon={<PersonAvatar name="Reviewer" />}
          onSelect={handOffToReviewer}
        />
        <AgentOptionView
          name="Designer"
          title="Polishes the interface"
          icon={<PersonAvatar name="Designer" />}
          onSelect={fn()}
        />
      </HandOffView>
    ),
  },
} satisfies Meta<typeof StartMissionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoMission: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Start mission" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
  },
};

export const Secondary: Story = { args: { primary: false } };

export const HandsOff: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More ways to start work" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Hand off" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Reviewer/ }));
    await expect(handOffToReviewer).toHaveBeenCalledOnce();
  },
};

export const NoAgent: Story = {
  args: {
    handOff: (
      <HandOffView noun="issue">
        <NoAgentView />
      </HandOffView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More ways to start work" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Hand off" }));
    await expect(
      await screen.findByRole("menuitem", { name: "No agent to hand off to" }),
    ).toHaveAttribute("aria-disabled", "true");
  },
};

export const HasMission: Story = {
  args: { missionId: "tidy-settings" },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("Open mission").closest("a")).toHaveAttribute(
      "href",
      expect.stringContaining("/missions/tidy-settings"),
    );

    await userEvent.click(canvas.getByRole("button", { name: "More ways to start work" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Start another mission" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
  },
};

export const OnlyOpensMission: Story = {
  args: { missionId: "tidy-settings", onStart: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("group", { name: "Mission" })).not.toBeInTheDocument();
  },
};
