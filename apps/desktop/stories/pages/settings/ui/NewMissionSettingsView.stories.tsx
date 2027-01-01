import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { NewMissionSettingsView } from "../../../../src/renderer/pages/settings/ui/NewMissionSettingsView";

const meta = {
  title: "Settings/New mission defaults",
  component: NewMissionSettingsView,
  args: {
    modelId: "project-model",
    model: (
      <Button type="button" variant="outline" aria-labelledby="project-model">
        Use default
      </Button>
    ),
    modelProblem: undefined,
    effort: null,
    efforts: [],
    effortHint: "Choose a model first.",
    approvalMode: null,
    generalApprovalMode: "auto",
    place: null,
    disabled: false,
    onEffortChange: fn(),
    onApprovalModeChange: fn(),
    onPlaceChange: fn(),
  },
} satisfies Meta<typeof NewMissionSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NothingSet: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Effort" })).toBeDisabled();

    const approvals = canvas.getByRole("combobox", { name: "Approve agent actions" });

    await expect(approvals).toHaveTextContent("Use default (Auto)");
    await userEvent.click(approvals);
    await userEvent.click(await screen.findByRole("option", { name: "YOLO" }));
    await expect(args.onApprovalModeChange).toHaveBeenCalledWith("yolo");
  },
};

const chosen = (
  <Button type="button" variant="outline" aria-labelledby="project-model">
    Opus
  </Button>
);

export const EverythingSet: Story = {
  args: {
    model: chosen,
    effort: "high",
    efforts: ["auto", "low", "medium", "high"],
    effortHint: "Lower effort answers faster.",
    approvalMode: "ask",
    place: "checkout",
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Workspace" }));
    await userEvent.click(
      await screen.findByRole("option", { name: "Use default (New worktree)" }),
    );

    await expect(args.onPlaceChange).toHaveBeenCalledWith(null);
  },
};

export const ModelUnavailable: Story = {
  args: {
    model: chosen,
    modelProblem:
      "Opus isn't available, so new missions use the default. Connect its provider or choose another model.",
    effort: "high",
    effortHint: "Lower effort answers faster.",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Opus isn't available");
    await expect(canvas.getByRole("combobox", { name: "Effort" })).toHaveTextContent("High");
  },
};
