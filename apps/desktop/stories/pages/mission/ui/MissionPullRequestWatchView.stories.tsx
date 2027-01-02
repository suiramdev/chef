import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  MissionPullRequestWatchView,
  WatchStatusView,
} from "../../../../src/renderer/pages/mission/ui/MissionPullRequestWatchView";

const meta = {
  title: "Mission/Watch pull requests",
  component: MissionPullRequestWatchView,
  decorators: [
    (Story) => (
      <div className="w-md">
        <Story />
      </div>
    ),
  ],
  args: {
    choice: "default",
    defaultOn: true,
    watching: true,
    archived: false,
    answerer: "Dev",
    announcement: "",
    onChoose: fn(),
    children: <WatchStatusView unavailable={false}>Watching #42.</WatchStatusView>,
  },
} satisfies Meta<typeof MissionPullRequestWatchView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Watching: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Watch pull requests/ }));
    await waitFor(() =>
      expect(canvas.getByRole("list", { name: "Pull request watch status" })).toBeVisible(),
    );

    const picker = canvas.getByRole("combobox", { name: "Watch pull requests" });

    await expect(picker).toHaveTextContent("Default (On)");
    await userEvent.click(picker);
    await userEvent.click(await screen.findByRole("option", { name: "Off" }));
    await expect(args.onChoose).toHaveBeenCalledWith("off");
  },
};

export const NoAgent: Story = {
  args: { answerer: null },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Watch pull requests/ }));
    await waitFor(() =>
      expect(canvas.getByText(/and continues the work when a check fails/)).toBeVisible(),
    );
  },
};

export const SeveralRepositories: Story = {
  args: {
    children: (
      <>
        <WatchStatusView unavailable={false}>
          app: Watching #42: 1 of 5 wake-ups used.
        </WatchStatusView>
        <WatchStatusView unavailable>docs: Chef can't watch this repository.</WatchStatusView>
      </>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Watch pull requests/ }));
    await expect(await canvas.findAllByRole("listitem")).toHaveLength(2);
  },
};

export const Off: Story = {
  args: { choice: "off", watching: false },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Watch pull requests/ }));
    await waitFor(() =>
      expect(canvas.getByText("Chef doesn't check this mission's pull requests.")).toBeVisible(),
    );

    await expect(canvas.queryByRole("list")).toBeNull();
  },
};

export const Archived: Story = {
  args: { watching: false, archived: true },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Watch pull requests/ }));
    await expect(
      await canvas.findByRole("combobox", { name: "Watch pull requests" }),
    ).toHaveAttribute("data-disabled");
  },
};

export const Failed: Story = {
  args: { error: "Chef couldn't save this choice." },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Watch pull requests/ }));
    await waitFor(() => expect(canvas.getByRole("alert")).toBeVisible());
  },
};
