import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ItemTopBarView,
  PositionView,
} from "../../../../src/renderer/pages/contributions/ui/ItemTopBarView";

const meta = {
  title: "Contributions/Item top bar",
  component: ItemTopBarView,
  args: {
    kind: "pull-request",
    provider: "github",
    repository: "tomnouchet/chef",
    reference: "#42",
    forgeName: "GitHub",
    url: "https://github.com",
    loading: false,
    position: <PositionView position={2} total={12} previous="first" next="third" pageTab={null} />,
    onRefresh: fn(),
    onEdit: fn(),
  },
} satisfies Meta<typeof ItemTopBarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("group", { name: "Position in the list" })).toHaveTextContent(
      "2 of 12",
    );

    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Edit title and description" }),
    );

    await expect(args.onEdit).toHaveBeenCalledOnce();
  },
};

export const Refreshing: Story = {
  args: { loading: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByLabelText("Refreshing")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await expect(await screen.findByRole("menuitem", { name: "Refresh" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};

export const FirstInList: Story = {
  args: {
    position: (
      <PositionView position={1} total={12} previous={undefined} next="second" pageTab={null} />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Previous item" })).toBeDisabled();
  },
};

export const ReadOnlyIssue: Story = {
  args: {
    kind: "issue",
    provider: "gitlab",
    reference: "#38",
    forgeName: "GitLab",
    position: undefined,
    onEdit: undefined,
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Refresh" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
  },
};

export const NotLoadedYet: Story = {
  args: { url: undefined, loading: true, position: undefined, onEdit: undefined },
};
