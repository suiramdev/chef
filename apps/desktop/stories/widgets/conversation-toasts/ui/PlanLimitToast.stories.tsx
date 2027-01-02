import { Button } from "@chef/ui/components/button";
import { ComposerToasts } from "@chef/ui/components/composer";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { PlanLimitToast } from "../../../../src/renderer/widgets/conversation-toasts/ui/PlanLimitToast";

const chooseModel = fn();

const meta = {
  title: "Conversation/Plan limit toast",
  component: PlanLimitToast,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <ComposerToasts>
          <Story />
        </ComposerToasts>
      </div>
    ),
  ],
  args: {
    text: "Claude is close to its weekly limit. Resets Mon 18:00.",
    action: (
      <Button type="button" variant="ghost" size="sm" onClick={chooseModel}>
        Choose another model
      </Button>
    ),
  },
} satisfies Meta<typeof PlanLimitToast>;

export default meta;

type Story = StoryObj<typeof meta>;

export const CloseToALimit: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Choose another model" }));
    await expect(chooseModel).toHaveBeenCalledOnce();
  },
};
