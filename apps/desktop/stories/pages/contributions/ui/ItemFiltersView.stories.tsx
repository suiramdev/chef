import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ItemFiltersView,
  LabelOptionView,
  RepositoryOptionView,
} from "../../../../src/renderer/pages/contributions/ui/ItemFiltersView";

const checkBug = fn();

const meta = {
  title: "Contributions/Item filters",
  component: ItemFiltersView,
  args: {
    involving: true,
    state: "open",
    repository: null,
    repositoryOptions: (
      <>
        <RepositoryOptionView value="kitchen-api" name="kitchen-dev/api" provider="github" />
        <RepositoryOptionView value="kitchen-app" name="kitchen/app" provider="gitlab" />
      </>
    ),
    chosenLabels: [],
    labelOptions: (
      <>
        <LabelOptionView name="bug" color="d73a4a" checked={false} onCheckedChange={checkBug} />
        <LabelOptionView name="design" color="0e8a16" checked={false} onCheckedChange={fn()} />
      </>
    ),
    onInvolvingChange: fn(),
    onStateChange: fn(),
    onRepositoryChange: fn(),
    onLabelsClear: fn(),
  },
} satisfies Meta<typeof ItemFiltersView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Who: Involving me" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Everyone" }));
    await expect(args.onInvolvingChange).toHaveBeenCalledWith(false);
  },
};

export const ChoosingRepository: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Repository: All repositories" }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "kitchen/app" }));
    await expect(args.onRepositoryChange).toHaveBeenCalled();
  },
};

export const ChoosingLabels: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Labels: Labels" }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: "bug" }));
    await expect(checkBug).toHaveBeenCalled();
  },
};

export const Narrowed: Story = {
  args: {
    involving: false,
    state: "closed",
    repository: "kitchen-api",
    repositoryName: "kitchen-dev/api",
    chosenLabels: ["bug"],
    labelOptions: <LabelOptionView name="bug" color="d73a4a" checked onCheckedChange={fn()} />,
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Labels: bug" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Clear labels" }));
    await expect(args.onLabelsClear).toHaveBeenCalledOnce();
  },
};

export const SeveralLabels: Story = { args: { chosenLabels: ["bug", "design"] } };

export const NoLabels: Story = {
  args: { labelOptions: undefined },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Labels: Labels" }));
    await expect(await screen.findByText("No labels here")).toBeInTheDocument();
  },
};
