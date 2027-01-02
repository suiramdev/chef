import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ReleaseToastsView } from "../../src/renderer/app/ReleaseToastsView";

const meta = {
  title: "App/Release toast",
  component: ReleaseToastsView,
  decorators: [
    (Story) => (
      <div className="w-80 text-body weight-semibold">
        <Story />
      </div>
    ),
  ],
  args: {
    version: "0.4.0",
    thumbnail:
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 9'%3E%3Crect width='16' height='9' fill='%23ff8a00'/%3E%3C/svg%3E",
    alt: "Chef 0.4.0",
    onRead: fn(),
  },
} satisfies Meta<typeof ReleaseToastsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Updated: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("img", { name: "Chef 0.4.0" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Read the changelog" }));
    await expect(args.onRead).toHaveBeenCalledOnce();
  },
};
