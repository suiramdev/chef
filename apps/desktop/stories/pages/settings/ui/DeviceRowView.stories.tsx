import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { DeviceRowView } from "../../../../src/renderer/pages/settings/ui/DeviceRowView";
import { SettingsCard } from "../../../../src/renderer/pages/settings/ui/SettingsLayout";

const meta = {
  title: "Settings/Device row",
  component: DeviceRowView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <SettingsCard render={<ul aria-label="Rows" />}>
          <Story />
        </SettingsCard>
      </div>
    ),
  ],
  args: {
    name: "Phone",
    kind: "phone",
    online: true,
    status: "Connected",
    access: "Full access",
    here: "this Mac",
    rename: async () => {},
    remove: async () => {},
    onChangeAccess: fn(),
  },
} satisfies Meta<typeof DeviceRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Phone" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Change access…" }));
    await waitFor(() => expect(args.onChangeAccess).toHaveBeenCalledOnce());
  },
};

export const Offline: Story = {
  args: { name: "Tablet", kind: "tablet", online: false, status: "Last seen yesterday" },
};

export const Renaming: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Phone" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    await waitFor(() =>
      expect(canvas.getByRole("textbox", { name: "Name for Phone" })).toHaveFocus(),
    );
  },
};

export const RenameCancelled: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Phone" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const input = await canvas.findByRole("textbox", { name: "Name for Phone" });

    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Actions for Phone" })).toHaveFocus(),
    );
  },
};

export const Removing: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Phone" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove device…" }));
    await waitFor(() =>
      expect(screen.getByRole("alertdialog", { name: "Remove Phone?" })).toBeVisible(),
    );
  },
};
