import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { ModelExtrasView } from "../../../../src/renderer/pages/settings/ui/ModelExtrasView";

const meta = {
  title: "Settings/Model extras",
  component: ModelExtrasView,
  args: {
    titleId: "title-model",
    titleModel: (
      <Button type="button" variant="outline" aria-labelledby="title-model">
        Same as first model
      </Button>
    ),
    explorationId: "exploration-model",
    explorationModel: (
      <Button type="button" variant="outline" aria-labelledby="exploration-model">
        Same as the agent
      </Button>
    ),
    ceilings: ["low", "medium", "high"],
    ceiling: "medium",
    loading: false,
    models: 12,
    shown: 8,
    favorites: 1,
    onCeilingChange: fn(),
  },
} satisfies Meta<typeof ModelExtrasView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("8 of 12 models shown, 1 favorite")).toBeVisible();
    await userEvent.click(canvas.getByRole("combobox", { name: "Auto effort limit" }));
    await userEvent.click(await screen.findByRole("option", { name: "High" }));
    await expect(args.onCeilingChange).toHaveBeenCalledWith("high");
  },
};

export const WithoutAutoEffort: Story = { args: { ceiling: null } };

export const Loading: Story = { args: { ceiling: null, loading: true } };
